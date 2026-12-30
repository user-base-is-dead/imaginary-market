import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import type { AppEnv } from '../lib/http.js'
import { addAccounts } from '../test/accounts.js'
import { pretendChatServer } from '../test/chat-server.js'

test('store places and badges, and panel-only moderation', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'imaginary-mod-'))
  Object.assign(process.env, { NODE_ENV: 'test', PGLITE_DIR: dir, PAYMENT_MODE: 'test', SMTP_HOST: '' })
  const chats = await pretendChatServer()
  const { db, schema: s, closeDb } = await import('../db/client.js')
  t.after(async () => {
    chats.close()
    await closeDb()
    await rm(dir, { recursive: true, force: true })
  })
  const { hashPassword, loadAdmin, loadUser } = await import('../lib/auth.js')
  const { auth } = await import('./auth.js')
  const { admin } = await import('./admin.js')
  const { internal } = await import('./internal.js')
  const { account } = await import('./account.js')
  const { catalog } = await import('./catalog.js')
  const { orders } = await import('./orders.js')
  const { seller } = await import('./seller.js')

  // Real sign-ins and cookies, so the guards are the ones the site uses.
  const site = new Hono<AppEnv>()
  site.use('/api/*', loadUser)
  site.use('/api/admin/*', loadAdmin)
  site.route('/api/auth', auth).route('/api/admin', admin).route('/api/seller', seller)
  for (const r of [catalog, orders, account]) site.route('/api', r)
  site.route('/internal', internal)

  const passwordHash = await hashPassword('test-only-pass-1')
  const people = await addAccounts(['anna', 'sam', 'mei', 'boss', 'chief'].map((u) => ({ username: u, name: u, email: `${u}@example.test`, passwordHash, emailVerifiedAt: new Date(), role: ['boss', 'chief'].includes(u) ? ('admin' as const) : ('buyer' as const) })))
  const id = Object.fromEntries(people.map((p) => [p.username, p.id]))
  const uid = Object.fromEntries(people.map((p) => [p.username, p.uid]))
  const cookies: Record<string, string> = {}
  const AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
  const call = async (as: string, method: string, path: string, data?: unknown, agent = AGENT) => {
    const res = await site.request('/api' + path, { method, headers: { cookie: cookies[as] ?? '', 'user-agent': agent }, body: data === undefined ? undefined : JSON.stringify(data) })
    return { status: res.status, data: (await res.json()) as any, set: res.headers.getSetCookie() }
  }
  const login = async (as: string, path = '/auth/login') => {
    const r = await call('', 'POST', path, { email: `${as}@example.test`, password: 'test-only-pass-1' })
    if (r.status === 200) cookies[as] = r.set.map((c) => c.split(';')[0]).join('; ')
    return r
  }
  for (const u of ['anna', 'sam', 'mei', 'boss']) assert.equal((await login(u)).status, 200)
  /** What the chat server hears when it asks who is behind these cookies. */
  const seen = async (as: string, key = process.env.IM_INTERNAL_KEY!) => {
    const res = await site.request('/internal/session', { headers: { cookie: cookies[as] ?? '', 'user-agent': AGENT, 'x-internal-key': key } })
    return { status: res.status, data: (await res.json()) as any }
  }
  /** The news the chat server was told since the last time. They are sent without waiting. */
  const news = async () => {
    await new Promise((done) => setTimeout(done, 80))
    return chats.heard.splice(0).map((h) => [h.path, ...Object.values(h.body).flat()].join(' '))
  }

  await t.test('signing in never sends the password hash back', async () => {
    const r = await login('anna')
    assert.deepEqual(Object.keys(r.data.user).sort(), ['avatar', 'cover', 'email', 'emailVerified', 'guest', 'id', 'muted', 'name', 'role', 'username'])
  })

  const apply = { name: 'Sam Games', handle: 'samgames', application: 'Game keys, sold for five years.', country: 'IN', region: 'Maharashtra', city: 'Mumbai' }
  let store = ''
  await t.test('an application says where the seller is, and approval gives no badge', async () => {
    for (const bad of [{ country: '' }, { country: 'ZZ' }, { country: 'in' }, { region: ' ' }, { city: undefined }]) assert.equal((await call('sam', 'POST', '/seller/store', { ...apply, ...bad })).status, 422, JSON.stringify(bad))
    const made = await call('sam', 'POST', '/seller/store', apply)
    assert.equal(made.status, 201)
    store = made.data.store.id
    assert.equal((await login('chief', '/admin/login')).status, 200)
    assert.equal((await call('chief', 'POST', `/admin/mod/stores/${store}/badges`, { verified: true, badges: [] })).status, 404) // still an application
    const row = (await call('chief', 'GET', '/admin/stores')).data.stores[0]
    assert.deepEqual([row.country, row.region, row.city], ['IN', 'Maharashtra', 'Mumbai'])
    assert.equal((await call('chief', 'POST', `/admin/stores/${store}/review`, { decision: 'approve' })).status, 200)
    const seen = (await call('anna', 'GET', '/stores/samgames')).data.store
    assert.deepEqual([seen.verified, seen.badges, seen.country], [false, [], 'IN'])
    assert.equal('region' in seen || 'city' in seen, false) // only for admins
    // an answered country stays; an old store without one adds it once
    const place = { country: 'NP', region: 'Bagmati', city: 'Kathmandu' }
    assert.equal((await call('sam', 'PATCH', '/seller/store', { name: 'Sam Games', place })).status, 409)
    await db.update(s.stores).set({ country: '', region: '', city: '' }).where(eq(s.stores.id, store))
    assert.equal((await call('sam', 'PATCH', '/seller/store', { name: 'Sam Games', place: { ...place, country: 'XX' } })).status, 422)
    assert.equal((await call('sam', 'PATCH', '/seller/store', { name: 'Sam Games', place })).data.store.country, 'NP')
    assert.equal((await call('sam', 'PATCH', '/seller/store', { name: 'Sam Games', about: 'Keys' })).data.store.country, 'NP')
  })

  await db.insert(s.categories).values({ id: 'keys', name: 'Keys', short: 'Keys', blurb: '', icon: 'box', tint: '#aa7755', position: 0 })
  const [product] = await db.insert(s.products).values({ storeId: store, slug: 'key', title: 'Game key', brand: 'Acme', category: 'keys', region: 'India', delivery: 'manual', eta: '1 hour', variantLabel: 'Value', status: 'active' }).returning()
  const [variant] = await db.insert(s.variants).values({ productId: product.id, label: 'One', price: 100, mrp: 100, stock: 9, position: 0 }).returning()
  const buy = () => call('anna', 'POST', '/orders', { lines: [{ variantId: variant.id, qty: 1 }], mode: 'escrow', checkNote: '' })
  const { order } = (await buy()).data
  await call('anna', 'POST', `/orders/${order.code}/pay-test`)

  await t.test('only a separate admin panel session can moderate', async () => {
    const paths: [string, string, unknown?][] = [
      ['POST', `/admin/mod/products/${product.id}/hide`, { hidden: true }],
      ['POST', `/admin/mod/stores/${store}/badges`, { verified: true, badges: [] }],
      ['POST', `/admin/mod/stores/${store}/suspend`, { suspended: true, reason: 'because' }],
      ['GET', '/admin/mod/users/anna'],
      ['POST', '/admin/mod/users/anna/mute', { muted: true }],
      ['POST', '/admin/mod/users/anna/suspend', { suspended: true, reason: 'because' }],
      ['DELETE', '/admin/mod/messages/1'],
      ['GET', '/admin/mod/groups'],
      ['POST', `/admin/mod/groups/${store}/close`, { closed: true }],
      ['DELETE', `/admin/mod/groups/${store}/messages/1`],
    ]
    for (const [method, path, data] of paths) {
      assert.equal((await call('sam', method, path, data)).status, 401, path)
      assert.equal((await call('boss', method, path, data)).status, 401, path)
      const oldPath = path.replace('/admin/mod/', '/mod/')
      const old = await site.request('/api' + oldPath, { method, headers: { cookie: cookies.boss, 'user-agent': AGENT } })
      assert.equal(old.status, 404, oldPath)
      assert.equal((await call('nobody', method, path, data)).status, 401, path)
    }
    assert.equal((await call('boss', 'GET', '/admin/users')).status, 401)
    assert.equal((await call('chief', 'GET', '/admin/mod/users/anna')).status, 200)
    // A copied panel cookie in another browser ends that session.
    const kept = cookies.chief
    assert.equal((await call('chief', 'GET', '/admin/mod/users/anna', undefined, 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0')).status, 401)
    cookies.chief = kept
    assert.equal((await call('chief', 'GET', '/admin/mod/users/anna')).status, 401)
    await login('chief', '/admin/login')
    await db.update(s.users).set({ role: 'buyer' }).where(eq(s.users.id, id.chief))
    assert.equal((await call('chief', 'GET', '/admin/mod/users/anna')).status, 401)
    await db.update(s.users).set({ role: 'admin' }).where(eq(s.users.id, id.chief))
    await login('chief', '/admin/login')
  })

  await t.test('badges are given one by one and show wherever the store does', async () => {
    assert.equal((await call('chief', 'POST', `/admin/mod/stores/${store}/badges`, { verified: false, badges: ['gold'] })).status, 422)
    assert.deepEqual((await call('chief', 'POST', `/admin/mod/stores/${store}/badges`, { verified: true, badges: ['best', 'official', 'best'] })).data, { verified: true, badges: ['official', 'best'] })
    assert.deepEqual((await call('anna', 'GET', '/stores/samgames')).data.store.badges, ['official', 'best'])
    assert.deepEqual((await call('anna', 'GET', '/products/key')).data.product.store.badges, ['official', 'best'])
    assert.deepEqual((await call('anna', 'GET', '/search/stores?q=sam')).data.items[0].badges, ['official', 'best'])
    assert.deepEqual((await call('sam', 'GET', '/auth/me')).data.store.badges, ['official', 'best'])
  })

  await t.test('a product taken down is gone for buyers, and an admin can give it back', async () => {
    await call('chief', 'POST', `/admin/mod/products/${product.id}/hide`, { hidden: true })
    assert.equal((await call('anna', 'GET', '/products/key')).status, 404)
    assert.equal((await call('boss', 'GET', '/products/key')).status, 404)
    await call('chief', 'POST', `/admin/mod/products/${product.id}/hide`, { hidden: false })
    assert.equal((await call('boss', 'GET', '/products/key')).status, 404)
    await db.update(s.products).set({ status: 'active' }).where(eq(s.products.id, product.id))
  })

  await t.test('a suspended store sells nothing but still delivers what was bought', async () => {
    assert.equal((await call('chief', 'POST', `/admin/mod/stores/${store}/suspend`, { suspended: true, reason: '' })).status, 422)
    assert.equal((await call('chief', 'POST', `/admin/mod/stores/${store}/suspend`, { suspended: true, reason: 'Fake keys' })).status, 200)
    assert.equal((await call('chief', 'POST', `/admin/mod/stores/${store}/suspend`, { suspended: true, reason: 'Fake keys' })).status, 409)
    assert.equal((await call('anna', 'GET', '/stores/samgames')).status, 404)
    assert.equal((await call('anna', 'GET', '/products/key')).status, 404)
    assert.equal((await buy()).status, 409)
    assert.equal((await call('boss', 'GET', '/stores/samgames')).status, 404)
    const mine = (await call('sam', 'GET', '/auth/me')).data.store
    assert.deepEqual([mine.status, mine.reviewNote], ['suspended', 'Fake keys'])
    assert.match((await call('sam', 'GET', '/seller/products')).data.error, /Fake keys/)
    assert.equal((await call('sam', 'DELETE', '/seller/store/' + store, { confirm: 'samgames' })).status, 409)
    assert.equal((await call('sam', 'GET', '/seller/orders')).data.items.length, 1)
    assert.equal((await call('sam', 'POST', `/seller/orders/items/${order.items[0].id}/deliver`, { note: 'ABCD-1234' })).status, 200)
    assert.equal((await call('chief', 'POST', `/admin/mod/stores/${store}/suspend`, { suspended: false })).status, 200)
    assert.equal((await call('anna', 'GET', '/stores/samgames')).status, 200)
  })

  await t.test('a store keeps one chat with the admins, from its application to an appeal', async () => {
    const row = async () => (await call('chief', 'GET', '/admin/stores')).data.stores.find((x: any) => x.id === store)
    const kinds = async () => (await row()).applicationMessages.map((m: any) => m.kind ?? m.by)
    const live = async () => {
      const { store_chats, store_appeals } = (await call('chief', 'GET', '/admin/live')).data
      return [store_chats, store_appeals]
    }
    const seller = (message: string, as = 'sam') => call(as, 'POST', `/seller/store/${store}/answer`, { message })
    const admin = (message: string, keep = false) => call('chief', 'POST', `/admin/stores/${store}/question`, { message, keep })
    const suspend = (suspended: boolean) => call('chief', 'POST', `/admin/mod/stores/${store}/suspend`, { suspended, reason: suspended ? 'Late again' : '' })
    // the decisions made so far are in the history, and none of them waits for an answer
    assert.deepEqual(await kinds(), ['approved', 'suspended', 'reopened'])
    assert.deepEqual(await live(), [0, 0])

    // an open store can write any time; nobody else can
    assert.equal((await seller('Not mine', 'mei')).status, 404)
    assert.equal((await call('mei', 'POST', `/admin/stores/${store}/question`, { message: 'Hi' })).status, 401)
    assert.equal((await seller('Can I sell gift cards?')).status, 200)
    assert.deepEqual([(await row()).waiting, await live()], [true, [1, 0]])
    assert.equal((await admin('Yes.')).status, 200)
    assert.deepEqual([(await row()).waiting, await live()], [false, [0, 0]])
    assert.equal((await seller('Thanks')).status, 200)
    assert.equal((await call('chief', 'POST', `/admin/stores/${store}/answered`)).status, 200)
    assert.equal((await call('chief', 'POST', `/admin/stores/${store}/answered`)).status, 409)
    assert.equal((await row()).waiting, false)
    for (let i = 0; i < 5; i++) assert.equal((await seller('Hello ' + i)).status, 200)
    assert.equal((await seller('Hello again')).status, 409)

    // suspended: the first message is the appeal, the next ones belong to it
    assert.equal((await admin('Nothing to keep', true)).status, 409)
    assert.equal((await suspend(true)).status, 200)
    assert.deepEqual(await live(), [0, 0])
    assert.equal((await seller('Please look again')).status, 200)
    assert.equal((await seller('Here is the receipt')).status, 200)
    assert.deepEqual((await kinds()).slice(-3), ['suspended', 'appeal', 'seller'])
    assert.deepEqual(await live(), [1, 1])
    assert.equal((await call('chief', 'POST', `/admin/stores/${store}/answered`)).status, 409)
    // a question leaves the appeal open, a decision closes it, and the seller can appeal once more
    assert.equal((await admin('Which receipt?')).status, 200)
    assert.deepEqual(await live(), [0, 1])
    assert.equal((await admin('The keys were fake.', true)).status, 200)
    assert.deepEqual(await live(), [0, 0])
    assert.equal((await admin('Again', true)).status, 409)
    assert.equal((await seller('New proof')).status, 200)
    assert.deepEqual([(await kinds()).at(-1), await live()], ['appeal', [1, 1]])
    assert.equal((await suspend(false)).status, 200)
    assert.deepEqual([(await kinds()).at(-1), await live()], ['reopened', [0, 0]])
    // the seller sees the same history
    assert.deepEqual((await call('sam', 'GET', '/auth/me')).data.store.applicationMessages, (await row()).applicationMessages)
  })

  await t.test('while an application is open, both sides answer what they have seen', async () => {
    const made = await call('mei', 'POST', '/seller/store', { ...apply, handle: 'meishop', name: 'Mei Shop' })
    const mine = made.data.store.id
    const answer = (message: string, version: number) => call('mei', 'POST', `/seller/store/${mine}/answer`, { message, version })
    const ask = (message: string, version: number) => call('chief', 'POST', `/admin/stores/${mine}/question`, { message, version })
    assert.equal((await answer('Hello?', 0)).status, 409) // nobody asked yet
    assert.equal((await ask('What do you sell?', 1)).status, 409)
    assert.equal((await ask('What do you sell?', 0)).status, 200)
    assert.equal((await answer('Keys', 0)).status, 409)
    assert.equal((await answer('Keys', 1)).status, 200)
    assert.equal((await call('chief', 'POST', `/admin/stores/${mine}/review`, { decision: 'reject', version: 2 })).status, 200)
    // Turned down without a reason, opened again, and turned down with one.
    assert.equal((await call('chief', 'POST', `/admin/stores/${mine}/review`, { decision: 'reopen', version: 3 })).status, 200)
    assert.equal((await call('chief', 'POST', `/admin/stores/${mine}/review`, { decision: 'reject', note: 'Too little', version: 4 })).status, 200)
    assert.equal((await answer('Why?', 3)).status, 409)
    assert.equal((await ask('Hm', 3)).status, 409)
    assert.equal((await call('mei', 'POST', '/seller/store', { ...apply, handle: 'meishop', name: 'Mei Shop', retryId: mine })).status, 201)
    const log = (await call('mei', 'GET', '/auth/me')).data.store.applicationMessages
    assert.deepEqual(log.map((m: any) => m.kind ?? m.by), ['admin', 'seller', 'rejected', 'again', 'rejected', 'seller'])
    await db.delete(s.stores).where(eq(s.stores.id, mine))
  })

  await t.test('the chat server learns who someone is, and that a person is muted', async () => {
    const anna = await seen('anna')
    assert.deepEqual([anna.status, anna.data.userId, anna.data.muted], [200, String(uid.anna), false])
    assert.match(anna.data.deviceId, /^\d+$/)
    assert.equal((await seen('nobody')).status, 401)
    assert.equal((await seen('anna', 'x'.repeat(35))).status, 404)
    assert.equal((await seen('anna', '')).status, 404)
    await news()
    assert.equal((await call('chief', 'POST', '/admin/mod/users/chief/mute', { muted: true })).status, 409)
    assert.equal((await call('chief', 'POST', '/admin/mod/users/ghost/mute', { muted: true })).status, 404)
    await call('chief', 'POST', '/admin/mod/users/anna/mute', { muted: true })
    assert.equal((await call('anna', 'GET', '/auth/me')).data.user.muted, true)
    assert.equal((await seen('anna')).data.muted, true)
    assert.deepEqual(await news(), ['/users/changed ' + uid.anna])
    await call('chief', 'POST', '/admin/mod/users/anna/mute', { muted: false })
    assert.equal((await seen('anna')).data.muted, false)
  })

  await t.test('people, stores and public groups share one set of names', async () => {
    await chats.room('Key talk', [uid.anna], { username: 'keytalk' })
    const free = async (name: string) => ((await (await site.request('/internal/username?name=' + name, { headers: { 'x-internal-key': process.env.IM_INTERNAL_KEY! } })).json()) as any).free
    assert.deepEqual(await Promise.all(['fresh_name', 'Anna', 'samgames', 'KeyTalk', 'support', ''].map(free)), [true, false, false, false, false, false])
    assert.equal((await call('mei', 'PATCH', '/profile', { username: 'keytalk' })).status, 409)
    await news()
    assert.equal((await call('mei', 'PATCH', '/profile', { username: 'mei_two' })).status, 200)
    assert.deepEqual(await news(), ['/users/changed ' + uid.mei])
    await db.update(s.users).set({ username: 'mei' }).where(eq(s.users.id, id.mei))
  })

  await t.test('groups: an admin sees how busy they are and closes them, but never what is said inside', async () => {
    const group = await chats.room('Trade', [uid.anna, uid.sam, uid.mei])
    await chats.write(group, 'a secret offer', uid.sam)
    const own = await chats.dm(uid.anna, uid.mei)
    const res = await call('chief', 'GET', '/admin/mod/groups')
    const row = res.data.groups.find((g: any) => g.id === group)
    assert.deepEqual([row.kind, row.name, row.owner, row.people, row.messages, row.closed], ['group', 'Trade', 'anna', 3, 1, false])
    assert.equal(JSON.stringify(res.data).includes('secret'), false)
    assert.equal(res.data.groups.some((g: any) => g.id === own), false)
    assert.equal((await call('anna', 'GET', '/admin/mod/groups')).status, 401)
    await news()
    assert.equal((await call('chief', 'POST', `/admin/mod/groups/${group}/close`, { closed: true })).status, 200)
    assert.deepEqual(await news(), [`/rooms/${group}/changed`])
    const now = async () => (await call('chief', 'GET', '/admin/mod/groups')).data.groups.find((g: any) => g.id === group).closed
    assert.equal(await now(), true)
    await call('chief', 'POST', `/admin/mod/groups/${group}/close`, { closed: false })
    assert.equal(await now(), false)
    // private chats are out of reach, and so is nonsense
    for (const bad of [own, '0', 'abc', '99999999999999999999']) assert.equal((await call('chief', 'POST', `/admin/mod/groups/${bad}/close`, { closed: true })).status, 404, bad)
  })

  await t.test('a suspended account is out everywhere, with its stores, until it is let back in', async () => {
    const [second] = await db.insert(s.stores).values({ ownerId: id.sam, name: 'Second', slug: 'second' }).returning()
    await call('chief', 'POST', `/admin/mod/stores/${second.id}/suspend`, { suspended: true, reason: 'On its own' })
    assert.equal((await call('chief', 'GET', '/admin/mod/users/sam')).data.openOrders, 1)
    assert.equal((await call('chief', 'POST', '/admin/mod/users/boss/suspend', { suspended: true, reason: 'oops' })).status, 409)
    const device = (await seen('sam')).data.deviceId
    await news()
    assert.equal((await call('chief', 'POST', '/admin/mod/users/sam/suspend', { suspended: true, reason: 'Scam' })).status, 200)
    const told = await news()
    assert.ok(told.some((n) => n.startsWith('/sessions/ended ') && n.includes(device)) && told.includes('/users/changed ' + uid.sam), told.join())
    assert.equal((await seen('sam')).status, 401)
    assert.equal((await call('sam', 'GET', '/seller/orders')).status, 401)
    const no = await login('sam')
    assert.equal(no.status, 403)
    assert.match(no.data.error, /suspended: Scam/)
    assert.equal((await call('', 'POST', '/auth/login', { email: 'sam@example.test', password: 'wrong-password' })).status, 401)
    assert.equal((await call('anna', 'GET', '/products/key')).status, 404)
    assert.equal((await call('chief', 'POST', `/admin/mod/stores/${store}/suspend`, { suspended: false })).status, 409)
    assert.equal((await call('chief', 'POST', '/admin/mod/users/sam/suspend', { suspended: false })).status, 200)
    assert.equal((await login('sam')).status, 200)
    assert.equal((await call('anna', 'GET', '/products/key')).status, 200)
    const stores = await db.select({ slug: s.stores.slug, status: s.stores.status }).from(s.stores)
    assert.deepEqual(Object.fromEntries(stores.map((x) => [x.slug, x.status])), { samgames: 'approved', second: 'suspended' })
  })
})
