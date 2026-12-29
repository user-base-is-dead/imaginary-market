import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import type { AppEnv } from '../lib/http.js'
import { addAccounts } from '../test/accounts.js'

// Likes and dislikes between buyers and sellers, and the numbers on their profiles.
test('feedback', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'imaginary-market-'))
  Object.assign(process.env, { NODE_ENV: 'test', PGLITE_DIR: dir, PAYMENT_MODE: 'test', SMTP_HOST: '' })
  const { db, schema: s, closeDb } = await import('../db/client.js')
  t.after(async () => {
    await closeDb()
    await rm(dir, { recursive: true, force: true })
  })
  const { toUser, hashPassword } = await import('../lib/auth.js')
  const { orders } = await import('./orders.js')
  const { seller } = await import('./seller.js')
  const { account } = await import('./account.js')
  const { admin } = await import('./admin.js')
  const { catalog } = await import('./catalog.js')

  const passwordHash = await hashPassword('test-only-pass')
  const people = await addAccounts(['anna', 'sam', 'boss', 'eve'].map((n) => ({ username: n, name: n, email: `${n}@example.test`, passwordHash, emailVerifiedAt: new Date(), role: n === 'boss' ? ('admin' as const) : ('buyer' as const) })))
  const user = Object.fromEntries(people.map((p) => [p.username, p]))
  const site = new Hono<AppEnv>()
  site.use('*', async (c, next) => {
    const as = c.req.header('as') ?? 'anna'
    c.set('user', toUser(user[as]))
    c.set('admin', as === 'boss' ? toUser(user.boss) : null)
    await next()
  })
  site.route('/', account).route('/', orders).route('/', catalog).route('/seller', seller).route('/admin', admin)
  const call = async (as: string, method: string, path: string, data?: unknown) => {
    const res = await site.request(path, { method, headers: { as, 'content-type': 'application/json' }, body: data ? JSON.stringify(data) : undefined })
    return { status: res.status, data: (await res.json()) as any }
  }

  await db.insert(s.categories).values({ id: 'keys', name: 'Keys', short: 'Keys', blurb: '', icon: 'box', tint: '#aa7755', position: 0 })
  await db.insert(s.stores).values({ ownerId: user.sam.id, name: 'Sam', slug: 'samstore', status: 'approved' })
  await call('boss', 'PUT', '/admin/fees', { marketPct: 2, escrowPct: 5, releaseHours: 72 })
  const listing = { title: 'Game key', brand: 'Acme', category: 'keys', description: 'Game key for PC', delivery: 'manual', eta: '10 min', variants: [{ label: 'One', price: 1000, mrp: 1000, stock: 10 }] }
  const product = (await call('sam', 'POST', '/seller/products', listing)).data.product
  await call('sam', 'POST', `/seller/products/${product.id}/status`, { status: 'active' })
  assert.equal((await call('boss','POST',`/admin/listing-review/${product.id}`,{approve:true,version:1,message:''})).status,200)
  const line = { variantId: product.variants[0].id, qty: 1, playerId: '' }
  const buy = async (mode: string) => {
    const o = await call('anna', 'POST', '/orders', { lines: [line], mode })
    await call('anna', 'POST', `/orders/${o.data.order.code}/pay-test`)
    return (await call('anna', 'GET', `/orders/${o.data.order.code}`)).data.order
  }
  const deliver = (id: string) => call('sam', 'POST', `/seller/orders/items/${id}/deliver`, { note: 'CODE-1' })
  const rate = (as: string, id: string, positive = true, body = '') => call(as, 'PUT', `/orders/items/${id}/feedback`, { positive, body })
  const mine = async (code: string) => (await call('anna', 'GET', `/orders/${code}`)).data.order.items[0]
  const sales = async (id: string) => (await call('sam', 'GET', '/seller/orders')).data.items.find((i: any) => i.id === id)
  const summary = async (as: string) => (await call(as, 'GET', '/profile/summary')).data.summary

  let direct: any
  let held: any
  await t.test('only after delivery, both ways, and only the two people in the deal', async () => {
    direct = await buy('direct')
    const id = direct.items[0].id
    assert.deepEqual([direct.items[0].seller, direct.items[0].feedback], ['sam', { canRate: false, mine: null }])
    assert.equal((await rate('anna', id)).status, 409)
    assert.equal((await rate('sam', id)).status, 409)
    assert.deepEqual([(await summary('anna')).bought.open, (await summary('sam')).sold.open], [1, 1])
    await deliver(id)
    assert.equal((await mine(direct.code)).feedback.canRate, true)
    assert.equal((await rate('eve', id)).status, 404)
    assert.equal((await rate('anna', 'nope')).status, 404)
    assert.equal((await rate('anna', id, true, 'x'.repeat(501))).status, 422)
    assert.deepEqual((await rate('anna', id, false, 'Slow')).data.feedback, { canRate: true, mine: { positive: false, body: 'Slow' } })
    assert.equal((await rate('anna', id, true, '  Quick after all  ')).status, 200)
    assert.equal((await rate('sam', id, true, 'Good buyer')).status, 200)
    assert.deepEqual((await mine(direct.code)).feedback.mine, { positive: true, body: 'Quick after all' })
    const row = await sales(id)
    assert.deepEqual([row.buyerUsername, row.feedback], ['anna', { canRate: true, mine: { positive: true, body: 'Good buyer' } }])
    assert.equal((await db.select().from(s.feedback)).length, 2)
  })

  await t.test('escrow: not while held or disputed, yes once released', async () => {
    held = await buy('escrow')
    const id = held.items[0].id
    assert.equal((await rate('anna', id)).status, 409)
    await deliver(id)
    assert.equal((await rate('anna', id)).status, 409)
    assert.equal((await rate('sam', id)).status, 409)
    await call('anna', 'POST', `/orders/items/${id}/dispute`, { reason: 'The key does not work for me.' })
    assert.equal((await rate('anna', id, false)).status, 409)
    assert.equal((await rate('sam', id, false)).status, 409)
    assert.equal((await mine(held.code)).feedback.canRate, false)
    const bought = (await summary('anna')).bought
    assert.deepEqual([bought.open, bought.disputed], [0, 1])
    await call('boss', 'POST', `/admin/escrow/${id}/settle`, { decision: 'release', note: 'The key works.' })
    assert.equal((await rate('anna', id, false, 'Had trouble')).status, 200)
  })

  await t.test('after a refund both can still rate', async () => {
    const o = await buy('escrow')
    const id = o.items[0].id
    await call('anna', 'POST', `/orders/items/${id}/dispute`, { reason: 'Nothing was ever delivered to me.' })
    await call('boss', 'POST', `/admin/escrow/${id}/settle`, { decision: 'refund', note: 'Never delivered.' })
    assert.equal((await rate('anna', id, false)).status, 200)
    assert.equal((await rate('sam', id, false)).status, 200)
  })

  await t.test('totals, lists, summary and public numbers', async () => {
    // refunded and unpaid items count nowhere
    await call('anna', 'POST', '/orders', { lines: [line], mode: 'direct' })
    const a = await summary('anna')
    assert.deepEqual(a.bought, { count: 2, amount: 1010 + 1035, open: 0, disputed: 0 })
    const sam = await summary('sam')
    assert.deepEqual(sam.sold, { count: 2, amount: 990 + 965, open: 0, disputed: 0 })
    assert.deepEqual(sam.feedback, { seller: { up: 1, down: 2 }, buyer: { up: 0, down: 0 } })
    assert.deepEqual(a.feedback, { seller: { up: 0, down: 0 }, buyer: { up: 1, down: 1 } })

    const pub = (await call('eve', 'GET', '/users/sam')).data.user
    assert.deepEqual([pub.stats.bought, pub.stats.sold, pub.feedback], [0, 2, sam.feedback])
    assert.equal((await call('eve', 'GET', '/users/anna')).data.user.stats.bought, 2)

    const asSeller = (await call('eve', 'GET', '/users/sam/feedback?side=seller')).data
    assert.equal(asSeller.more, false)
    assert.equal(asSeller.feedback.length, 3)
    assert.ok(asSeller.feedback.every((f: any) => f.by === 'anna' && f.title === 'Game key' && !('about' in f)))
    const asBuyer = (await call('eve', 'GET', '/users/anna/feedback?side=buyer&page=1')).data.feedback
    assert.equal(asBuyer.length, 2)
    assert.ok(asBuyer.every((f: any) => f.by === 'sam' && f.title === null))
    assert.equal((await call('eve', 'GET', '/users/anna/feedback?side=both')).status, 400)
    assert.equal((await call('eve', 'GET', '/users/nobody/feedback?side=buyer')).status, 404)
    assert.deepEqual((await call('eve', 'GET', '/users/sam/feedback?side=seller&page=2')).data, { feedback: [], more: false })
  })

  await t.test('an admin can remove feedback', async () => {
    assert.equal((await call('eve', 'GET', '/admin/feedback')).status, 401)
    const all = (await call('boss', 'GET', '/admin/feedback?offset=0')).data
    assert.equal(all.feedback.length, 5)
    const bad = all.feedback.find((f: any) => f.side === 'buyer' && !f.positive)
    assert.deepEqual([bad.by, bad.about, bad.title], ['sam', 'anna', null])
    assert.equal((await call('eve', 'DELETE', `/admin/feedback/${bad.id}`)).status, 401)
    assert.equal((await call('boss', 'DELETE', `/admin/feedback/${bad.id}`)).status, 200)
    assert.equal((await call('boss', 'DELETE', `/admin/feedback/${bad.id}`)).status, 404)
    assert.equal((await call('boss', 'GET', '/admin/feedback')).data.feedback.length, 4)
  })

  await t.test('a deleted account loses what it received and the words it wrote', async () => {
    assert.equal((await call('anna', 'DELETE', '/profile', { password: 'test-only-pass' })).status, 200)
    const rows = await db.select().from(s.feedback)
    assert.equal(rows.filter((r) => r.targetId === user.anna.id).length, 0)
    const wrote = await db.select().from(s.feedback).where(eq(s.feedback.authorId, user.anna.id))
    assert.equal(wrote.length, 3)
    assert.ok(wrote.every((r) => r.body === ''))
    const left = (await call('eve', 'GET', '/users/sam/feedback?side=seller')).data.feedback
    assert.ok(left.every((f: any) => f.by === null && f.body === ''))
    const row = await sales(direct.items[0].id)
    assert.deepEqual([row.buyerUsername, row.feedback.canRate], [null, false])
    assert.equal((await rate('sam', direct.items[0].id)).status, 409)
  })
})
