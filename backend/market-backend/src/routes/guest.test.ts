import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import type { AppEnv } from '../lib/http.js'
import { addAccounts } from '../test/accounts.js'

const WALLET = '0x' + '11'.repeat(20)
const OTHER = '0x' + '22'.repeat(20)

test('buying without an account', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'imaginary-guest-'))
  Object.assign(process.env, { NODE_ENV: 'test', PGLITE_DIR: dir, PAYMENT_MODE: 'test', SMTP_HOST: '' })
  const { db, schema: s, closeDb } = await import('../db/client.js')
  t.after(async () => {
    await closeDb()
    await rm(dir, { recursive: true, force: true })
  })
  const { loadUser, hashPassword, toUser } = await import('../lib/auth.js')
  const { emailsOf, countUnverified } = await import('../lib/accounts.js')
  const { auth } = await import('./auth.js')
  const { orders } = await import('./orders.js')
  const { account } = await import('./account.js')
  const { seller } = await import('./seller.js')
  const { guestByKey, mailGuestOrder, pruneGuests } = await import('../lib/guests.js')

  const [sam] = await addAccounts([{ username: 'sam', name: 'Sam', email: 'sam@example.test', passwordHash: await hashPassword('test-only-pass'), emailVerifiedAt: new Date(), role: 'buyer' }])
  await db.insert(s.categories).values({ id: 'keys', name: 'Keys', short: 'Keys' })
  const [store] = await db.insert(s.stores).values({ ownerId: sam.id, name: 'Sam', slug: 'samstore', status: 'approved' }).returning()
  const [product] = await db.insert(s.products).values({ storeId: store.id, slug: 'key', title: 'Key', brand: 'Acme', category: 'keys', delivery: 'manual', eta: '1 hour', status: 'active' }).returning()
  const [variant] = await db.insert(s.variants).values({ productId: product.id, position: 0, label: 'One', price: 100, mrp: 100, stock: 20 }).returning()

  const site = new Hono<AppEnv>()
  site.use('*', loadUser)
  site.route('/auth', auth).route('/', account).route('/', orders)
  const shop = new Hono<AppEnv>()
  shop.use('*', async (c, next) => {
    c.set('user', toUser(sam))
    await next()
  })
  shop.route('/', seller)

  /** One browser with its own cookies. */
  const browser = () => {
    const jar = new Map<string, string>()
    return async (method: string, path: string, data?: unknown) => {
      const res = await site.request(path, { method, headers: { 'content-type': 'application/json', cookie: [...jar].map(([k, v]) => k + '=' + v).join('; ') }, body: data ? JSON.stringify(data) : undefined })
      for (const line of res.headers.getSetCookie()) {
        const [, k, v] = /^([^=]+)=([^;]*)/.exec(line)!
        jar.set(k, v)
      }
      return { status: res.status, data: (await res.json()) as any }
    }
  }
  const me = { email: 'Guest@Example.test', phone: '+919876543210', address: WALLET }
  const buy = { lines: [{ variantId: variant.id, qty: 1, playerId: '' }], mode: 'escrow' }
  const guest = browser()

  await t.test('contact and refund wallet come first', async () => {
    assert.equal((await guest('POST', '/orders', buy)).status, 401)
    assert.equal((await guest('POST', '/auth/guest', { ...me, email: 'nobody' })).status, 422)
    assert.equal((await guest('POST', '/auth/guest', { ...me, phone: '9876543210' })).status, 422)
    assert.equal((await guest('POST', '/auth/guest', { ...me, address: '0x12' })).status, 422)
    assert.deepEqual((await guest('GET', '/auth/guest')).data, { guest: null })
    const made = await guest('POST', '/auth/guest', me)
    assert.equal(made.status, 201)
    assert.deepEqual([made.data.user.guest, made.data.user.email, made.data.user.emailVerified], [true, 'guest@example.test', false])
    assert.deepEqual((await guest('GET', '/auth/guest')).data.guest, { email: 'guest@example.test', phone: me.phone, address: WALLET, locked: false })
    assert.equal(await countUnverified(), 0)
  })

  let code = ''
  await t.test('a guest orders, pays and has the order to themselves', async () => {
    const placed = await guest('POST', '/orders', buy)
    assert.equal(placed.status, 201)
    code = placed.data.order.code
    assert.equal((await browser()('GET', `/orders/${code}`)).status, 401)
    const stranger = browser()
    await stranger('POST', '/auth/guest', me) // the same email and wallet is still someone else
    assert.equal((await stranger('GET', `/orders/${code}`)).status, 404)
    // until money comes in, the wallet can be corrected
    assert.equal((await guest('POST', '/auth/guest', { ...me, address: OTHER })).status, 200)
    assert.equal((await guest('POST', `/orders/${code}/pay-test`)).data.order.status, 'paid')
    assert.equal((await guest('POST', '/auth/guest', me)).status, 409)
    assert.equal((await guest('POST', '/auth/guest', { ...me, address: OTHER, phone: '+14155550123' })).status, 200)
    assert.equal((await guest('GET', '/auth/guest')).data.guest.locked, true)
  })

  await t.test('two unpaid orders are the most a guest may hold', async () => {
    assert.equal((await guest('POST', '/orders', buy)).status, 201)
    assert.equal((await guest('POST', '/orders', buy)).status, 201)
    assert.equal((await guest('POST', '/orders', buy)).status, 409)
  })

  await t.test('the seller sees the email, an admin the number too', async () => {
    const [o] = await db.select().from(s.orders).where(eq(s.orders.code, code))
    const mail = await emailsOf([o.buyerId, sam.id])
    assert.equal(mail.contact(o.buyerId), 'guest@example.test · +14155550123')
    assert.equal(mail.contact(sam.id), 'sam@example.test')
    const sales = (await (await shop.request('/orders')).json()) as any
    assert.ok(JSON.stringify(sales).includes('guest@example.test'))
    assert.ok(!JSON.stringify(sales).includes('+14155550123'))
  })

  await t.test('the emailed link opens the orders elsewhere, and older links keep working', async () => {
    const said: string[] = []
    t.mock.method(console, 'log', (...a: unknown[]) => void said.push(a.join(' ')))
    const [o] = await db.select().from(s.orders).where(eq(s.orders.code, code))
    await mailGuestOrder(o.buyerId, code)
    await mailGuestOrder(o.buyerId, code)
    t.mock.restoreAll()
    const keys = [...said.join('\n').matchAll(/\/guest\/[\w-]+#([\w-]{43})/g)].map((m) => m[1])
    assert.equal(new Set(keys).size, 2)
    for (const key of keys) {
      const phone = browser()
      assert.equal((await phone('POST', '/auth/guest/open', { key })).status, 200)
      assert.equal((await phone('GET', `/orders/${code}`)).status, 200)
    }
    assert.equal((await browser()('POST', '/auth/guest/open', { key: 'x'.repeat(43) })).status, 404)
    assert.equal(await guestByKey(''), null)
  })

  await t.test('nobody signs in to a guest or signs up as one', async () => {
    const [login] = await (await import('../db/client.js')).logins.select().from((await import('../db/client.js')).loginSchema.accounts).where(eq((await import('../db/client.js')).loginSchema.accounts.passwordHash, ''))
    assert.ok([401, 422].includes((await browser()('POST', '/auth/login', { email: login.email, password: 'anything-at-all' })).status))
    assert.equal((await browser()('POST', '/auth/register', { name: 'x', username: 'someone', email: 'a@guest.invalid', password: 'long-enough-1' })).status, 422)
    assert.equal((await guest('DELETE', '/profile', { password: 'anything' })).status, 403)
  })

  await t.test('guests who never ordered are cleaned away, buyers stay', async () => {
    await db.update(s.guests).set({ createdAt: new Date(Date.now() - 40 * 86_400_000) })
    const before = (await db.select().from(s.guests)).length
    await pruneGuests()
    const after = await db.select().from(s.guests)
    assert.deepEqual([before, after.length], [2, 1])
    assert.equal((await guest('GET', `/orders/${code}`)).status, 200)
  })
})
