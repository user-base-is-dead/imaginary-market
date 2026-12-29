import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { eq, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import type { AppEnv } from '../lib/http.js'
import { addAccounts } from '../test/accounts.js'

/*
 * What can go wrong between "Place order" and "Paid": two buyers at once, money that comes late, twice or with a wrong
 * amount, a chain that doesn't answer, a seller who doesn't have it. The blockchain here is a pretend one.
 *
 * It runs on the built-in databases. TEST_MAIN_DATABASE_URL and TEST_CREDENTIALS_DATABASE_URL run it on two empty Postgres
 * databases, where buyers really overlap.
 */
const OURS = '0x8700E002903B14024a4B91C87CDE11f5dd924518'
const PAYER = '0x' + '22'.repeat(20)
const USDT = '0x55d398326f99059fF775485246999027B3197955'
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const word = (a: string) => '0x' + a.slice(2).toLowerCase().padStart(64, '0')
const units = (amount: string) => Math.round(Number(amount) * 1e6)

interface Tx { hash: string; block: number; log: number; wei: bigint }
const chain = { head: 100_000, down: false, remembers: 1_000_000, txs: [] as Tx[] }
let n = 0
/** Sends USDT to the marketplace. Several amounts are one transaction with several transfers. */
const pay = (...amounts: string[]) => {
  const hash = '0x' + (++n).toString(16).padStart(64, '0')
  chain.head++
  amounts.forEach((a, log) => chain.txs.push({ hash, block: chain.head, log, wei: BigInt(units(a)) * 10n ** 12n }))
  return hash
}
const logOf = (t: Tx) => ({ address: USDT, topics: [TRANSFER, word(PAYER), word(OURS)], data: '0x' + t.wei.toString(16), transactionHash: t.hash, logIndex: '0x' + t.log.toString(16) })
function node(method: string, p: any[]): unknown {
  const hex = (x: number) => '0x' + x.toString(16)
  if (method === 'eth_getBlockByNumber') return { number: hex(chain.head), timestamp: hex(Math.floor(Date.now() / 1000)) }
  if (method === 'eth_getLogs') {
    const [from, to] = [Number(p[0].fromBlock), Number(p[0].toBlock)]
    if (from < chain.head - chain.remembers) throw new Error('history has been pruned')
    return chain.txs.filter((t) => t.block >= from && t.block <= to).map(logOf)
  }
  if (method === 'eth_getTransactionReceipt') {
    const all = chain.txs.filter((t) => t.hash === p[0])
    return all.length ? { status: '0x1', blockNumber: hex(all[0].block), from: PAYER, gasUsed: '0x7530', effectiveGasPrice: '0x1', logs: all.map(logOf) } : null
  }
  throw new Error('unexpected ' + method)
}

test('worst cases of paying', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'imaginary-cases-'))
  Object.assign(process.env, { NODE_ENV: 'test', MAIN_DATABASE_URL: process.env.TEST_MAIN_DATABASE_URL ?? '', CREDENTIALS_DATABASE_URL: process.env.TEST_CREDENTIALS_DATABASE_URL ?? '', PGLITE_DIR: dir, PAYMENT_MODE: 'test', SMTP_HOST: '', BSC_RPC: 'http://chain.test', WALLET_SECRET: 'only-for-tests-0123456789-abcdefghij' })
  t.mock.method(globalThis, 'fetch', async (url: string, init?: { body: string }) => {
    if (url === 'http://chain.test') {
      if (chain.down) throw new Error('down')
      const { method, params } = JSON.parse(init!.body)
      return Response.json({ jsonrpc: '2.0', id: 1, result: node(method, params) })
    }
    if (url.includes('currency=USD')) return Response.json({ data: { currency: 'USD', rates: { INR: '93', USDT: '1' } } })
    if (url.includes('currency=BNB')) return Response.json({ data: { rates: { INR: '42000' } } })
    throw new Error('no network in tests: ' + url)
  })
  const { db, schema: s, closeDb } = await import('../db/client.js')
  t.after(async () => {
    await closeDb()
    await rm(dir, { recursive: true, force: true })
  })
  const { toUser, hashPassword } = await import('../lib/auth.js')
  const { orders } = await import('./orders.js')
  const { seller } = await import('./seller.js')
  const { admin } = await import('./admin.js')
  const { savePay, watchChain } = await import('../lib/usdt.js')
  const { expireUnpaid } = await import('../lib/orders.js')
  const { getCursor, setCursor } = await import('../lib/chain-cursor.js')
  const { owed } = await import('../lib/site-wallet.js')

  const passwordHash = await hashPassword('test-only-pass')
  const buyers = ['b0', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7']
  const people = await addAccounts([...buyers, 'sam', 'boss'].map((u) => ({ username: u, name: u, email: `${u}@example.test`, passwordHash, emailVerifiedAt: new Date(), role: u === 'boss' ? ('admin' as const) : ('buyer' as const) })))
  const user = Object.fromEntries(people.map((p) => [p.username, p]))
  const site = new Hono<AppEnv>()
  site.use('*', async (c, next) => {
    const as = c.req.header('as')!
    c.set('user', toUser(user[as]))
    c.set('admin', as === 'boss' ? toUser(user.boss) : null)
    await next()
  })
  site.route('/', orders).route('/seller', seller).route('/admin', admin)
  const call = async (as: string, method: string, path: string, data?: unknown) => {
    const res = await site.request(path, { method, headers: { as, 'content-type': 'application/json' }, body: data ? JSON.stringify(data) : undefined })
    return { status: res.status, data: (await res.json().catch(() => ({}))) as any }
  }
  await db.insert(s.categories).values({ id: 'keys', name: 'Keys', short: 'Keys', blurb: '', icon: 'box', tint: '#aa7755', position: 0 })
  await db.insert(s.stores).values({ ownerId: user.sam.id, name: 'Sam', slug: 'samstore', status: 'approved' })
  await savePay({ on: true, address: OURS })

  const listing = (stock: number, options = 1) => ({ title: 'Game key', brand: 'Acme', category: 'keys', description: 'Game key for PC', delivery: 'manual', eta: '10 min', variants: Array.from({ length: options }, (_, i) => ({ label: 'Option ' + i, price: 1000, mrp: 1000, stock })) })
  const sell = async (stock: number, options = 1) => {
    const { product } = (await call('sam', 'POST', '/seller/products', listing(stock, options))).data
    await call('sam', 'POST', `/seller/products/${product.id}/status`, { status: 'active' })
    assert.equal((await call('boss','POST',`/admin/listing-review/${product.id}`,{approve:true,version:1,message:''})).status,200)
    return { id: product.id as string, variants: product.variants.map((v: any) => v.id) as string[] }
  }
  const stock = async (variant: string) => (await db.select({ n: s.variants.stock }).from(s.variants).where(eq(s.variants.id, variant)))[0].n
  const line = (variantId: string, qty = 1) => ({ variantId, qty, playerId: '' })
  const buy = (as: string, lines: object[], more: object = {}) => call(as, 'POST', '/orders', { lines, mode: 'direct', ...more })
  const payment = async (as: string, code: string) => (await call(as, 'POST', `/orders/${code}/usdt`)).data.payment
  const order = async (as: string, code: string) => (await call(as, 'GET', `/orders/${code}`)).data.order
  const place = async (as: string, variant: string, qty = 1, mode = 'direct') => {
    const { order: o } = (await buy(as, [line(variant, qty)], { mode })).data
    return { code: o.code as string, total: o.total as number, item: o.items[0].id as string, amount: (await payment(as, o.code)).amount as string }
  }
  /** Half an hour and the extra minutes pass, and the site looks around. */
  const timeRunsOut = async (code: string) => {
    await db.update(s.orders).set({ createdAt: new Date(Date.now() - 40 * 60_000) }).where(eq(s.orders.code, code))
    await expireUnpaid()
  }
  const book = async () => (await call('boss', 'GET', '/admin/payments')).data
  const back = async (code: string) => (await book()).payouts.filter((p: any) => p.code === code)
  /** What the books say must always add up. */
  const balanced = async () => {
    const { money } = await book()
    assert.ok(Math.abs(money.left - money.due - money.held - money.yours) < 1e-5, JSON.stringify(money))
  }
  t.afterEach(async () => {
    chain.down = false
    chain.remembers = 1_000_000
    for (const o of await db.select({ code: s.orders.code, buyer: s.users.username }).from(s.orders).innerJoin(s.users, eq(s.users.id, s.orders.buyerId)).where(eq(s.orders.status, 'pending_payment'))) await call(o.buyer, 'POST', `/orders/${o.code}/cancel`)
  })

  await t.test('three left and two buyers take all three at once: one gets them, the other hears it before paying', async () => {
    const { variants: [v] } = await sell(3)
    const both = await Promise.all([buy('b0', [line(v, 3)]), buy('b1', [line(v, 3)])])
    assert.deepEqual(both.map((r) => r.status).sort(), [201, 409])
    assert.match(both.find((r) => r.status === 409)!.data.error, /just sold out/)
    assert.equal(await stock(v), 0)
  })

  await t.test('eight buyers at once for three units: exactly three orders', async () => {
    const { variants: [v] } = await sell(3)
    const all = await Promise.all(buyers.map((b) => buy(b, [line(v)])))
    assert.equal(all.filter((r) => r.status === 201).length, 3)
    assert.equal(all.filter((r) => r.status === 409).length, 5)
    assert.equal(await stock(v), 0)
  })

  await t.test('one buyer took one of three meanwhile: the other is told that two are left, and takes nothing', async () => {
    const { variants: [v] } = await sell(3)
    await buy('b0', [line(v)])
    const late = await buy('b1', [line(v, 3)])
    assert.equal(late.status, 409)
    assert.match(late.data.error, /Only 2 left/)
    assert.equal(await stock(v), 2)
  })

  await t.test('the same things in opposite order never block each other', async () => {
    const { variants } = await sell(500, 4)
    for (let i = 0; i < 4; i++) {
      const placed = await Promise.all(buyers.map((b, j) => buy(b, (j % 2 ? variants : [...variants].reverse()).map((v) => line(v)))))
      assert.deepEqual(placed.map((r) => r.status), buyers.map(() => 201))
      const cancelled = await Promise.all(placed.map((r, j) => call(buyers[j], 'POST', `/orders/${r.data.order.code}/cancel`)))
      assert.ok(cancelled.every((r) => r.status === 200))
    }
    for (const v of variants) assert.equal(await stock(v), 500)
  })

  await t.test('pressing twice, or again after a lost answer, makes one order', async () => {
    const { variants: [v] } = await sell(3)
    const key = crypto.randomUUID()
    const all = await Promise.all([1, 2, 3].map(() => buy('b0', [line(v, 3)], { key })))
    assert.deepEqual(all.map((r) => r.status), [201, 201, 201])
    assert.equal(new Set(all.map((r) => r.data.order.code)).size, 1)
    assert.equal(await stock(v), 0)
    // someone else's key means nothing to me
    assert.equal((await buy('b1', [line(v)], { key })).status, 409)
  })

  await t.test('nobody can hold all the stock with orders they never pay', async () => {
    const { variants: [v] } = await sell(50)
    const all = await Promise.all(Array.from({ length: 8 }, () => buy('b0', [line(v)])))
    assert.equal(all.filter((r) => r.status === 201).length, 5)
    assert.match(all.find((r) => r.status === 409)!.data.error, /5 unpaid orders/)
  })

  await t.test('a price that changed is shown before the order is made', async () => {
    const { variants: [v] } = await sell(5)
    assert.equal((await buy('b0', [line(v)], { expect: 1020 })).status, 201)
    await db.update(s.variants).set({ price: 5000, mrp: 5000 }).where(eq(s.variants.id, v))
    assert.match((await buy('b0', [line(v)], { expect: 1020 })).data.error, /price changed/)
    assert.equal(await stock(v), 4)
  })

  await t.test('a seller who saves an old form doesn’t put reserved units back on sale', async () => {
    const { id, variants: [v] } = await sell(3)
    const save = (n: number, stockWas: number) => call('sam', 'PUT', `/seller/products/${id}`, { ...listing(0), title: 'New title', variants: [{ id: v, label: 'Option 0', price: 1000, mrp: 1000, stock: n, stockWas }] })
    const o = await place('b0', v, 3)
    assert.equal((await save(3, 3)).status, 200) // only the title changed
    assert.equal(await stock(v), 0)
    assert.equal((await buy('b1', [line(v)])).status, 409)
    await save(5, 3) // two more came in
    assert.equal(await stock(v), 2)
    await save(0, 5) // and then everything is gone
    assert.equal(await stock(v), 0)
    await call('b0', 'POST', `/orders/${o.code}/cancel`)
  })

  await t.test('money a little late: the order stands when the stock is still there', async () => {
    const { variants: [v] } = await sell(3)
    const o = await place('b0', v, 3)
    await watchChain()
    await timeRunsOut(o.code)
    assert.equal((await order('b0', o.code)).status, 'cancelled')
    assert.equal(await stock(v), 3)
    pay(o.amount)
    await place('b1', (await sell(1)).variants[0]) // someone is paying, so the site looks at once
    await watchChain()
    const now = await order('b0', o.code)
    assert.deepEqual([now.status, now.items[0].status], ['paid', 'to_deliver'])
    assert.equal(await stock(v), 0)
    assert.equal((await back(o.code)).length, 0)
    await balanced()
  })

  await t.test('money a little late, and someone else bought one: all of it goes back, nothing is half done', async () => {
    const { variants: [v] } = await sell(3)
    const o = await place('b0', v, 3)
    await watchChain()
    await timeRunsOut(o.code)
    const other = await place('b1', v)
    pay(o.amount)
    pay(other.amount)
    await watchChain()
    assert.equal((await order('b1', other.code)).status, 'paid')
    assert.equal((await order('b0', o.code)).status, 'cancelled')
    assert.equal(await stock(v), 2)
    assert.deepEqual((await back(o.code)).map((p: any) => [p.kind, p.user, p.amount]), [['refund', 'b0', o.amount]])
    await balanced()
  })

  await t.test('an order the buyer cancelled, or one that got dearer, doesn’t come back: the money does', async () => {
    const { variants: [v] } = await sell(5)
    const [a, b] = [await place('b0', v), await place('b1', v)]
    await call('b0', 'POST', `/orders/${a.code}/cancel`)
    await watchChain()
    await timeRunsOut(b.code)
    await db.update(s.variants).set({ price: 2000, mrp: 2000 }).where(eq(s.variants.id, v))
    pay(a.amount)
    pay(b.amount)
    await place('b2', v)
    await watchChain()
    for (const [who, o] of [['b0', a], ['b1', b]] as const) {
      assert.equal((await order(who, o.code)).status, 'cancelled')
      assert.equal((await back(o.code))[0].amount, o.amount)
    }
  })

  await t.test('paid twice: one pays, the other goes back, however often we look', async () => {
    const { variants: [v] } = await sell(5)
    const o = await place('b0', v)
    pay(o.amount)
    pay(o.amount)
    await watchChain()
    pay(o.amount) // and a third one much later, when the order is long done
    await place('b1', v)
    for (let i = 0; i < 3; i++) await watchChain()
    assert.equal((await order('b0', o.code)).status, 'paid')
    assert.deepEqual((await back(o.code)).map((p: any) => [p.kind, p.user, p.amount, p.twice]), [['refund', 'b0', o.amount, true], ['refund', 'b0', o.amount, true]])
    assert.equal((await payment('b0', o.code)).extras.length, 2)
    await balanced()
  })

  await t.test('one transaction that pays two orders pays both', async () => {
    const { variants: [v] } = await sell(5)
    const [a, b] = [await place('b0', v), await place('b0', v)]
    pay(a.amount, b.amount)
    await watchChain()
    assert.deepEqual([(await order('b0', a.code)).status, (await order('b0', b.code)).status], ['paid', 'paid'])
  })

  await t.test('an amount that fits no order is never lost: it is listed, kept aside, and sent back', async () => {
    const { variants: [v] } = await sell(5)
    const o = await place('b0', v)
    const before = (await owed()).unknown
    pay('9.5')
    pay('7.25')
    pay('0.000001') // crumbs are not payments
    await watchChain()
    assert.equal((await owed()).unknown - before, 16_750_000)
    const list = async () => (await book()).strays
    const find = async (amount: string) => (await list()).find((x: any) => x.amount === amount)
    const decide = (id: string, code: string | null) => call('boss', 'POST', `/admin/payments/strays/${id}`, { code })
    const [first, second] = [await find('9.50'), await find('7.25')]
    assert.equal((await list()).some((x: any) => Number(x.amount) < 0.01), false)
    assert.equal((await call('b0', 'POST', `/admin/payments/strays/${first.id}`, { code: o.code })).status, 401)
    assert.equal((await decide(first.id, 'IM-000000-NOBODY')).status, 404)
    assert.equal((await decide(first.id, o.code)).status, 200)
    assert.equal((await decide(first.id, null)).status, 409)
    assert.equal((await decide(second.id, null)).status, 200)
    assert.deepEqual((await back(o.code)).map((p: any) => [p.user, p.amount]), [['b0', '9.50']])
    assert.equal((await owed()).unknown, before)
    await balanced()
  })

  await t.test('a wrong amount and then the right one: the order is paid, and the first money waits for an admin', async () => {
    const { variants: [v] } = await sell(5)
    const o = await place('b0', v)
    const claim = (as: string, code: string, hash: string) => call(as, 'POST', `/orders/${code}/usdt/claim`, { hash })
    const wrong = pay('3.5')
    assert.equal((await claim('b0', o.code, wrong)).data.payment.state, 'review')
    const other = await place('b1', v)
    assert.equal((await claim('b1', other.code, wrong)).status, 409) // one transfer, one order
    pay(o.amount)
    await watchChain()
    assert.equal((await order('b0', o.code)).status, 'paid')
    const left = (await book()).strays.find((x: any) => x.amount === '3.50')
    assert.equal(left.code, o.code)
    assert.equal((await back(o.code)).length, 0) // it may be a stranger's, so it isn't sent to anyone by itself
    await balanced()
  })

  await t.test('two orders name the same transfer at once: it counts for one', async () => {
    const { variants: [v] } = await sell(5)
    const [a, b] = [await place('b0', v), await place('b1', v)]
    const hash = pay('4.5')
    await Promise.all([call('b0', 'POST', `/orders/${a.code}/usdt/claim`, { hash }), call('b1', 'POST', `/orders/${b.code}/usdt/claim`, { hash })])
    await watchChain()
    const states = [(await payment('b0', a.code)).state, (await payment('b1', b.code)).state]
    assert.deepEqual(states.sort(), ['review', 'waiting'])
  })

  await t.test('while the chain doesn’t answer, nobody loses an order they may have paid', async () => {
    const { variants: [v] } = await sell(1)
    const o = await place('b0', v)
    pay(o.amount)
    await setCursor({ ...(await getCursor()), at: Date.now() - 39 * 60_000 }) // the last time it answered
    chain.down = true
    await assert.rejects(watchChain())
    await timeRunsOut(o.code)
    assert.equal((await order('b0', o.code)).status, 'pending_payment')
    assert.equal((await buy('b1', [line(v)])).status, 409)
    chain.down = false
    await watchChain()
    assert.equal((await order('b0', o.code)).status, 'paid')
  })

  await t.test('the site was off for a while: payments made meanwhile are found', async () => {
    const { variants: [v] } = await sell(1)
    const o = await place('b0', v)
    await watchChain()
    pay(o.amount)
    chain.head += 25_000
    await watchChain()
    assert.equal((await order('b0', o.code)).status, 'paid')
    assert.equal((await book()).missed, null)
  })

  await t.test('off for longer than the nodes remember: the admin is told, and the buyer can still name the transaction', async () => {
    const { variants: [v] } = await sell(1)
    const o = await place('b0', v)
    await watchChain()
    const hash = pay(o.amount)
    chain.head += 60_000
    chain.remembers = 10_000
    await watchChain()
    assert.equal((await order('b0', o.code)).status, 'pending_payment')
    assert.ok((await book()).missed)
    await timeRunsOut(o.code)
    assert.equal((await order('b0', o.code)).status, 'cancelled')
    await call('b0', 'POST', `/orders/${o.code}/usdt/claim`, { hash })
    assert.equal((await order('b0', o.code)).status, 'paid')
    await call('boss', 'POST', '/admin/payments/missed/seen')
    assert.equal((await book()).missed, null)
  })

  await t.test('a page that stayed open is told to stop showing the address', async () => {
    const { variants: [v] } = await sell(2)
    const o = await place('b0', v)
    assert.equal((await payment('b0', o.code)).open, true)
    await db.update(s.orders).set({ createdAt: new Date(Date.now() - 31 * 60_000) }).where(eq(s.orders.code, o.code))
    assert.equal((await payment('b0', o.code)).open, false)
    // and an amount is no longer made
    const { order: late } = (await buy('b0', [line(v)])).data
    await db.update(s.orders).set({ createdAt: new Date(Date.now() - 31 * 60_000) }).where(eq(s.orders.code, late.code))
    assert.equal((await call('b0', 'POST', `/orders/${late.code}/usdt`)).status, 409)
  })

  await t.test('pasting transactions again and again can’t hold stock for ever', async () => {
    const { variants: [v] } = await sell(1)
    const o = await place('b0', v)
    await watchChain()
    await call('b0', 'POST', `/orders/${o.code}/usdt/claim`, { hash: '0x' + 'ab'.repeat(32) })
    await timeRunsOut(o.code)
    assert.equal((await order('b0', o.code)).status, 'pending_payment')
    await db.update(s.orders).set({ createdAt: new Date(Date.now() - 121 * 60_000) }).where(eq(s.orders.code, o.code))
    await expireUnpaid()
    assert.equal(await stock(v), 1)
  })

  await t.test('three paid but only two there: two are delivered, one goes back with its fees', async () => {
    for (const mode of ['direct', 'escrow']) {
      const { variants: [v] } = await sell(3)
      const o = await place('b0', v, 3, mode)
      pay(o.amount)
      await watchChain()
      const refund = (qty: number, of: number, as = 'sam') => call(as, 'POST', `/seller/orders/items/${o.item}/refund`, { qty, of, reason: 'Only two keys left' })
      assert.equal((await refund(1, 3, 'b1')).status, 403)
      assert.equal((await refund(4, 3)).status, 409)
      const twice = await Promise.all([refund(1, 3), refund(1, 3)]) // pressed twice
      assert.deepEqual(twice.map((r) => r.status).sort(), [200, 409])
      const items = (await order('b0', o.code)).items
      assert.deepEqual(items.map((i: any) => [i.qty, i.status, i.escrow]).sort(), [[1, 'cancelled', 'refunded'], [2, 'to_deliver', mode === 'escrow' ? 'held' : null]])
      const [r] = await back(o.code)
      assert.ok(r.kind === 'refund' && Math.abs(Number(r.amount) - Number(o.amount) / 3) < 1e-5)
      assert.equal(await stock(v), 0) // it was never there, so it isn't sold again
      await call('sam', 'POST', `/seller/orders/items/${o.item}/deliver`, { note: 'A, B' })
      if (mode === 'escrow') await call('b0', 'POST', `/orders/items/${o.item}/confirm`)
      const all = await back(o.code)
      assert.deepEqual(all.map((p: any) => p.kind).sort(), ['refund', 'seller'])
      assert.ok(all.reduce((n: number, p: any) => n + Number(p.amount), 0) < Number(o.amount))
      assert.equal((await refund(2, 2)).status, 409) // delivered: too late
      await balanced()
    }
  })

  await t.test('delivering and refunding at the same moment: only one of them happens', async () => {
    const { variants: [v] } = await sell(1)
    const o = await place('b0', v)
    pay(o.amount)
    await watchChain()
    const both = await Promise.all([
      call('sam', 'POST', `/seller/orders/items/${o.item}/deliver`, { note: 'KEY' }),
      call('boss', 'POST', `/admin/orders/items/${o.item}/refund`, { qty: 1, of: 1, reason: 'Seller is gone' }),
    ])
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 409])
    assert.equal((await back(o.code)).length, 1)
  })

  await t.test('no unit was sold twice and no transfer counted twice, in all of the above', async () => {
    const found = (await db.execute(sql`select
      (select count(*)::int from variants where stock < 0) as minus,
      (select count(*)::int from (select tx_hash, log_index from usdt_received group by 1, 2 having count(*) > 1) x) as doubled,
      (select count(*)::int from usdt_payments p where p.state in ('paid', 'late') and (select count(*) from usdt_received r where r.payment_id = p.id and r.state = 'counted') <> 1) as loose`)) as any
    assert.deepEqual({ ...(found.rows ?? found)[0] }, { minus: 0, doubled: 0, loose: 0 })
  })
})
