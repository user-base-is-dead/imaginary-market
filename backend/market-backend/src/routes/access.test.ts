import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import type { AppEnv } from '../lib/http.js'
import { pretendChatServer } from '../test/chat-server.js'

// Run via node --import tsx --test src/routes/access.test.ts. The database opens in its own temporary folder.
test('orders, seller tools, chats and price filters answer only the right person, with sane values', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'imaginary-access-'))
  Object.assign(process.env, { NODE_ENV: 'test', DATABASE_URL: '', PGLITE_DIR: dir, PAYMENT_MODE: 'test' })
  const chats = await pretendChatServer()
  const { db, schema, closeDb } = await import('../db/client.js')
  t.after(async () => {
    chats.close()
    await closeDb()
    await rm(dir, { recursive: true, force: true })
  })
  const { toUser } = await import('../lib/auth.js')
  const { catalog } = await import('./catalog.js')
  const { orders } = await import('./orders.js')
  const { seller } = await import('./seller.js')
  const { supportChat } = await import('./live-support.js')
  const { adminOrderChats } = await import('./order-chats.js')
  const { orderChat, readOrderChat, writeAsBuyer } = await import('../lib/order-chats.js')
  const { refreshPriceCache } = await import('../lib/catalog.js')

  const people = await db
    .insert(schema.users)
    .values(
      ['buyer', 'stranger', 'seller', 'rival', 'boss'].map((name) => ({
        username: name,
        name,
        email: name + '@example.test',
        passwordHash: 'test',
        emailVerifiedAt: new Date(),
        role: name === 'boss' ? ('admin' as const) : ('buyer' as const),
      })),
    )
    .returning()
  const site = new Hono<AppEnv>()
  site.use('*', async (c, next) => {
    const as = people.find((p) => p.username === c.req.header('as'))
    c.set('user', as ? toUser(as) : null)
    c.set('admin', as?.role === 'admin' ? toUser(as) : null)
    await next()
  })
  site.route('/seller', seller)
  site.route('/order-chats', adminOrderChats)
  for (const r of [catalog, orders, supportChat]) site.route('/', r)
  const get = (as: string, path: string) => site.request(path, { headers: { as } })
  const post = (as: string, path: string, data: unknown = {}, method = 'POST') =>
    site.request(path, { method, headers: { as }, body: JSON.stringify(data) })
  const id = (name: string) => people.find((p) => p.username === name)!.id

  const [shop, rivalShop] = await db
    .insert(schema.stores)
    .values(['seller', 'rival'].map((o) => ({ ownerId: id(o), name: o + ' shop', slug: o + '-shop', about: '', status: 'approved' as const })))
    .returning()
  const [product] = await db
    .insert(schema.products)
    .values({
      storeId: shop.id, slug: 'card', title: 'Gift card', brand: 'Brand', category: 'cards', region: 'India', delivery: 'manual',
      eta: '1 hour', variantLabel: 'Value', status: 'active', ratingSum: 9, ratingCount: 2,
    })
    .returning()
  const [variant] = await db
    .insert(schema.variants)
    .values({ productId: product.id, label: '300', price: 300, mrp: 400, stock: 5, position: 0 })
    .returning()
  await refreshPriceCache(product.id)

  /* ---- Price and rating filters: never an error, never a wrong match ---- */
  const total = async (q: string) => {
    const r = await get('buyer', '/products?' + q)
    assert.equal(r.status, 200, q)
    return ((await r.json()) as { total: number }).total
  }
  for (const q of ['', 'min=100&max=500', 'min=500&max=100', 'min=-5', 'max=-5', 'min=abc&max=1e', 'min=1.5', 'max=99999999999', 'min=Infinity', 'rating=4.5', 'off=10.5', 'page=1.01', 'page=-3'])
    assert.equal(await total(q), 1, q)
  for (const q of ['min=301', 'max=299', 'min=400&max=500', 'rating=4.6', 'off=26', 'min=99999999999', 'following=1'])
    assert.equal(await total(q), 0, q)

  /* ---- Orders ---- */
  const lines = [{ variantId: variant.id, qty: 1 }]
  assert.equal((await post('nobody', '/orders', { lines, mode: 'direct' })).status, 401)
  const placed = await post('buyer', '/orders', { lines, mode: 'direct' })
  assert.equal(placed.status, 201)
  const { order } = (await placed.json()) as { order: { code: string; items: { id: string }[] } }
  const path = '/orders/' + order.code
  const item = order.items[0].id
  assert.equal((await get('buyer', path)).status, 200)
  for (const who of ['stranger', 'seller', 'rival']) {
    assert.equal((await get(who, path)).status, 404)
    assert.equal((await post(who, path + '/cancel')).status, 404)
    assert.equal((await post(who, path + '/pay-test')).status, 404)
  }
  assert.equal((await post('buyer', path + '/pay-test')).status, 200)

  /* ---- Seller tools ---- */
  const theirs = '?store=' + shop.id
  const mine = '?store=' + rivalShop.id
  assert.equal((await get('stranger', '/seller/orders')).status, 403)
  assert.equal((await get('rival', '/seller/orders' + theirs)).status, 403)
  assert.deepEqual(await (await get('rival', '/seller/orders' + mine)).json(), { items: [] })
  const deliver = `/seller/orders/items/${item}/deliver`
  assert.equal((await post('rival', deliver + theirs, { note: 'x' })).status, 403)
  assert.equal((await post('rival', deliver + mine, { note: 'x' })).status, 409)
  assert.equal((await get('rival', `/seller/products/${product.id}${mine}`)).status, 404)
  assert.equal((await post('rival', `/seller/products/${product.id}/status${mine}`, { status: 'draft' })).status, 404)
  assert.equal((await post('rival', `/seller/products/${product.id}${mine}`, undefined, 'DELETE')).status, 404)
  assert.equal((await post('seller', deliver + theirs, { note: 'CODE-1' })).status, 200)

  /* ---- The chat of a paid item ---- */
  const number = (name: string) => people.find((p) => p.username === name)!.uid
  const chatPath = `/orders/items/${item}/chat`
  const { chat: room } = (await (await post('buyer', chatPath)).json()) as { chat: string }
  assert.match(room, /^\d+$/)
  assert.deepEqual(await (await post('seller', chatPath)).json(), { chat: room })
  for (const [who, status] of [['stranger', 404], ['rival', 404], ['boss', 404], ['nobody', 401]] as const) assert.equal((await post(who, chatPath)).status, status, who)
  assert.equal((await post('buyer', '/orders/items/nonsense/chat')).status, 404)
  // the chat shows each side its own way to the order, and nobody else anything
  const orderShown = async (who: string) => (await get(who, '/orders/items/' + item)).json()
  assert.deepEqual(await orderShown('buyer'), { code: order.code, side: 'buyer', link: path })
  assert.deepEqual(await orderShown('seller'), { code: order.code, side: 'seller', link: '/sell/orders' })
  for (const [who, status] of [['stranger', 404], ['rival', 404], ['boss', 404], ['nobody', 401]] as const) assert.equal((await get(who, '/orders/items/' + item)).status, status, who)
  for (const other of ['nonsense', shop.id]) assert.equal((await get('buyer', '/orders/items/' + other)).status, 404)
  const made = chats.heard.filter((h) => h.path === '/orders')
  assert.equal(made.length, 1)
  assert.deepEqual(made[0].body.members.sort(), [String(number('buyer')), String(number('seller'))].sort())
  await chats.write(room, 'hi', number('seller'))
  await writeAsBuyer(item, id('buyer'), 'Where is it?')
  // only an admin sees them in the panel, and answers as the team
  for (const who of ['buyer', 'seller', 'nobody']) for (const p of ['/order-chats', '/order-chats/' + item]) assert.equal((await get(who, p)).status, 401)
  assert.equal((await post('seller', '/order-chats/' + item, { text: 'x' })).status, 401)
  const listed = ((await (await get('boss', '/order-chats')).json()) as any).chats
  assert.deepEqual(listed.map((c: any) => [c.itemId, c.code, c.buyer, c.last, c.unread]), [[item, order.code, 'buyer', 'Where is it?', 2]])
  assert.equal((await post('boss', '/order-chats/' + item, { text: ' ' })).status, 422)
  assert.equal((await post('boss', '/order-chats/' + item, { text: 'We are on it' })).status, 201)
  const read = async (q = '') => ((await (await get('boss', '/order-chats/' + item + q)).json()) as any).messages as { id: string; role: string; body: string; user: string | null }[]
  const said = await read()
  assert.deepEqual(said.map((m) => [m.role, m.user, m.body]), [['seller', 'seller', 'hi'], ['buyer', 'buyer', 'Where is it?'], ['admin', null, 'We are on it']])
  assert.deepEqual((await read('?after=' + said[1].id)).map((m) => m.body), ['We are on it'])
  assert.deepEqual((await read('?before=' + said[1].id)).map((m) => m.body), ['hi'])
  assert.equal((await read('?after=1;drop')).length, 3)
  assert.equal(((await (await get('boss', '/order-chats')).json()) as any).chats[0].unread, 0)
  assert.equal((await get('boss', '/order-chats/nonsense')).status, 404)
  assert.deepEqual(await readOrderChat(shop.id, id('boss'), {}), [])
  await assert.rejects(orderChat(shop.id, 'staff'), { status: 404 })

  /* ---- Names offered after "@" in a support chat ---- */
  const names = async (q: string) => ((await (await get('nobody', '/support/names?q=' + encodeURIComponent(q))).json()) as { names: { name: string; title: string; kind: string }[] }).names
  assert.deepEqual((await names('SELL')).map((n) => [n.name, n.title, n.kind]), [['seller', '', 'user'], ['seller-shop', 'seller shop', 'store']])
  for (const q of ['', '  ', '%', '_', 'eller', '\\']) assert.deepEqual(await names(q), [], q)

  /* ---- Support chats, open and closed ---- */
  const asked = await post('buyer', '/support/chat/request', {
    subject: 'Order help', reason: 'Where is my order?', contactEmail: 'buyer@example.test', phone: '+10000000000',
  })
  assert.equal(asked.status, 201)
  const { thread } = (await asked.json()) as { thread: { id: string } }
  const peek = async (who: string) => ((await (await get(who, '/support/chat?thread=' + thread.id)).json()) as { thread: unknown }).thread
  const refused = async () => {
    assert.equal(await peek('stranger'), null)
    assert.equal(await peek('nobody'), null)
    assert.deepEqual(await (await get('stranger', '/support/threads')).json(), { threads: [] })
    assert.equal((await post('stranger', '/support/chat', { threadId: thread.id, body: 'hi' })).status, 409)
    assert.equal((await post('stranger', '/support/chat/close', { threadId: thread.id })).status, 409)
  }
  await refused()
  assert.equal((await post('buyer', '/support/chat/close', { threadId: thread.id })).status, 200)
  await refused()
  assert.ok(await peek('buyer'))
  assert.equal((await post('buyer', '/support/chat', { threadId: thread.id, body: 'hi' })).status, 409)

  /* ---- A store that is no longer approved can't sell ---- */
  await db.update(schema.stores).set({ status: 'rejected' }).where(eq(schema.stores.id, shop.id))
  assert.equal((await post('buyer', '/orders', { lines, mode: 'direct' })).status, 409)
})
