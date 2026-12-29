import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { decodeFunctionData, erc20Abi, keccak256, parseTransaction, recoverTransactionAddress, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import type { AppEnv } from '../lib/http.js'
import { addAccounts } from '../test/accounts.js'

// USDT in and out, against a pretend blockchain. Nothing here touches the real one.
const OURS = '0x8700E002903B14024a4B91C87CDE11f5dd924518'
const SAM = '0x' + '11'.repeat(20)
const ANNA = '0x' + '22'.repeat(20)
const USDT = '0x55d398326f99059fF775485246999027B3197955'

interface Tx { hash: string; block: number; ok: boolean; from: string; to: string; wei: bigint; gas: bigint; token: string; payer?: string; log?: number }
const chain = { head: 1000, down: false, lost: false, txs: [] as Tx[], raws: [] as string[], used: 0, broken: '', usdt: 25n, bnb: 10n ** 16n }
/** Puts a signed transfer on the pretend chain, the way a real node would read it. */
async function mine(raw: string, ok = true) {
  const tx = parseTransaction(raw as Hex)
  assert.equal(tx.chainId, 56)
  assert.equal(tx.to?.toLowerCase(), USDT.toLowerCase())
  assert.equal(tx.nonce ?? 0, chain.used++)
  const { args } = decodeFunctionData({ abi: erc20Abi, data: tx.data! })
  const from = await recoverTransactionAddress({ serializedTransaction: raw as never })
  chain.txs.push({ hash: keccak256(raw as Hex), block: ++chain.head, ok, from, to: args![0] as string, wei: args![1] as bigint, gas: tx.gasPrice!, token: USDT })
}
let n = 0
const word = (a: string) => '0x' + a.slice(2).toLowerCase().padStart(64, '0')
const put = (t: Partial<Tx> & Pick<Tx, 'to' | 'wei'>) => {
  const tx: Tx = { hash: '0x' + (++n).toString(16).padStart(64, '0'), block: ++chain.head, ok: true, from: ANNA, gas: 50_000_000n, token: USDT, ...t }
  chain.txs.push(tx)
  return tx.hash
}
const wei = (amount: string) => BigInt(Math.round(Number(amount) * 1e6)) * 10n ** 12n
const log = (t: Tx) => ({ address: t.token, topics: ['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', word(t.from), word(t.to)], data: '0x' + t.wei.toString(16), transactionHash: t.hash, logIndex: '0x' + (t.log ?? 0).toString(16) })
function node(method: string, p: any[]): unknown {
  if (method === 'eth_blockNumber') return '0x' + chain.head.toString(16)
  if (method === 'eth_getBlockByNumber') return { number: '0x' + chain.head.toString(16), timestamp: '0x' + Math.floor(Date.now() / 1000).toString(16) }
  if (method === 'eth_getLogs') {
    const [, from, to] = p[0].topics
    return chain.txs.filter((t) => t.ok && t.token === USDT && t.block >= Number(p[0].fromBlock) && t.block <= Number(p[0].toBlock) && (!from || from.includes(word(t.from))) && (!to || to.includes(word(t.to)))).map(log)
  }
  if (method === 'eth_getTransactionReceipt') {
    if (p[0] === chain.broken) throw new Error('no answer about this one')
    const t = chain.txs.find((x) => x.hash === p[0])
    const all = chain.txs.filter((x) => x.hash === p[0])
    return t ? { status: t.ok ? '0x1' : '0x0', blockNumber: '0x' + t.block.toString(16), from: t.payer ?? t.from, gasUsed: '0x7530', effectiveGasPrice: '0x' + t.gas.toString(16), logs: t.ok ? all.map(log) : [] } : null
  }
  if (method === 'eth_getTransactionCount') return '0x' + chain.used.toString(16)
  if (method === 'eth_sendRawTransaction') {
    chain.raws.push(p[0])
    if (chain.lost) throw new Error('nobody took it')
    return '0x0'
  }
  if (method === 'eth_gasPrice') return '0x2faf080'
  if (method === 'eth_estimateGas') return '0x7530'
  if (method === 'eth_getBalance') return '0x' + chain.bnb.toString(16)
  if (method === 'eth_call') return '0x' + (chain.usdt * 10n ** 18n).toString(16)
  throw new Error('unexpected ' + method)
}

test('USDT payments', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'imaginary-usdt-'))
  Object.assign(process.env, { NODE_ENV: 'test', PGLITE_DIR: dir, PAYMENT_MODE: 'test', SMTP_HOST: '', BSC_RPC: 'http://chain.test', WALLET_SECRET: 'only-for-tests-0123456789-abcdefghij' })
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
  const { account } = await import('./account.js')
  const { admin } = await import('./admin.js')
  const { watchChain } = await import('../lib/usdt.js')
  const { expireUnpaid } = await import('../lib/orders.js')
  const { parseAddress } = await import('../lib/bsc.js')

  const passwordHash = await hashPassword('test-only-pass')
  const people = await addAccounts(['anna', 'sam', 'boss'].map((u) => ({ username: u, name: u, email: `${u}@example.test`, passwordHash, emailVerifiedAt: new Date(), role: u === 'boss' ? ('admin' as const) : ('buyer' as const) })))
  const user = Object.fromEntries(people.map((p) => [p.username, p]))
  const site = new Hono<AppEnv>()
  site.use('*', async (c, next) => {
    const as = c.req.header('as')!
    c.set('user', toUser(user[as]))
    c.set('admin', as === 'boss' ? toUser(user.boss) : null)
    await next()
  })
  site.route('/', account).route('/', orders).route('/seller', seller).route('/admin', admin)
  const call = async (as: string, method: string, path: string, data?: unknown) => {
    const res = await site.request(path, { method, headers: { as, 'content-type': 'application/json' }, body: data ? JSON.stringify(data) : undefined })
    return { status: res.status, data: (await res.json()) as any }
  }
  await db.insert(s.categories).values({ id: 'keys', name: 'Keys', short: 'Keys', blurb: '', icon: 'box', tint: '#aa7755', position: 0 })
  await db.insert(s.stores).values({ ownerId: user.sam.id, name: 'Sam', slug: 'samstore', status: 'approved' })
  const made = await call('sam', 'POST', '/seller/products', { title: 'Game key', brand: 'Acme', category: 'keys', description: 'Game key for PC', delivery: 'manual', eta: '10 min', variants: [{ label: 'One', price: 1000, mrp: 1000, stock: 50 }] })
  const product = made.data.product
  await call('sam', 'POST', `/seller/products/${product.id}/status`, { status: 'active' })
  assert.equal((await call('boss','POST',`/admin/listing-review/${product.id}`,{approve:true,version:1,message:''})).status,200)
  const place = async (mode = 'direct') => {
    // one person may have five unpaid orders: the oldest that nobody is paying makes room
    const unpaid = (await call('anna', 'GET', '/orders')).data.orders.filter((o: any) => o.status === 'pending_payment')
    if (unpaid.length >= 5) for (const o of unpaid.reverse()) if ((await call('anna', 'POST', `/orders/${o.code}/cancel`)).status === 200) break
    const o = (await call('anna', 'POST', '/orders', { lines: [{ variantId: product.variants[0].id, qty: 1, playerId: '' }], mode, checkNote: '' })).data.order
    const pay = (await call('anna', 'POST', `/orders/${o.code}/usdt`)).data.payment
    return { ...o, pay, item: o.items[0].id }
  }
  const order = async (code: string) => (await call('anna', 'GET', `/orders/${code}`)).data.order
  const payment = async (code: string) => (await call('anna', 'POST', `/orders/${code}/usdt`)).data.payment
  const book = async () => (await call('boss', 'GET', '/admin/payments')).data
  const deliver = (id: string) => call('sam', 'POST', `/seller/orders/items/${id}/deliver`, { note: 'CODE-1' })

  await t.test('addresses are checked for typing mistakes', () => {
    assert.equal(parseAddress(OURS), OURS)
    assert.equal(parseAddress(OURS.toLowerCase()), OURS)
    assert.equal(parseAddress(OURS.replace('E002', 'e002')), null)
    assert.equal(parseAddress(USDT), null)
    assert.equal(parseAddress('0x123'), null)
  })

  const steps = async () => (await call('boss', 'GET', '/admin/overview')).data.setup
  const has = async (id: string) => (await steps()).find((x: any) => x.id === id)?.must

  await t.test('no wallet is set by itself: the admin is told to, and only a real address turns payments on', async () => {
    const start = await book()
    assert.deepEqual([start.settings, start.site], [{ on: false, address: '' }, null])
    assert.deepEqual([await has('pay-wallet'), await has('site-wallet'), await has('fees'), await has('categories')], [true, false, false, undefined])
    const save = (on: boolean, address: string) => call('boss', 'PUT', '/admin/payments/settings', { on, address, password: 'test-only-pass' })
    assert.equal((await save(true, '')).status, 422)
    const { env } = await import('../env.js')
    const lines = [{ variantId: product.variants[0].id, qty: 1, playerId: '' }]
    env.paymentMode = 'off'
    assert.equal((await call('anna', 'POST', '/orders', { lines, mode: 'escrow', checkNote: '' })).status, 503)
    env.paymentMode = 'test'
    await save(false, OURS)
    assert.deepEqual([await has('pay-wallet'), await has('pay-off')], [undefined, true])
    await save(true, OURS)
    assert.equal(await has('pay-off'), undefined)
    assert.equal((await call('sam', 'GET', '/admin/overview')).status, 401)
  })

  await t.test('a free test payment is refused once real payments are on', async () => {
    assert.equal((await call('anna', 'GET', '/config')).data.paymentMode, 'usdt')
    const o = await place()
    assert.equal((await call('anna', 'POST', `/orders/${o.code}/pay-test`)).status, 403)
  })

  await t.test('every order has its own amount, and that amount pays it', async () => {
    const [a, b] = [await place(), await place()]
    assert.notEqual(a.pay.amount, b.pay.amount)
    assert.equal(a.pay.address, OURS)
    assert.ok(Number(a.pay.amount) >= a.total / 93 && Number(a.pay.amount) < a.total / 93 + 0.003)
    assert.deepEqual(await payment(a.code), a.pay)
    put({ to: OURS, wei: wei(b.pay.amount) })
    await watchChain()
    assert.equal((await order(b.code)).status, 'paid')
    assert.equal((await order(a.code)).status, 'pending_payment')
  })

  await t.test('a fake token, a failed or someone else’s transfer pays nothing', async () => {
    const [a, b] = [await place(), await place()]
    const fake = put({ to: OURS, wei: wei(a.pay.amount), token: '0x' + '99'.repeat(20) })
    const failed = put({ to: OURS, wei: wei(a.pay.amount), ok: false })
    await watchChain()
    for (const hash of [fake, failed]) assert.equal((await call('anna', 'POST', `/orders/${a.code}/usdt/claim`, { hash })).data.payment.note, 'wrong')
    // b's money, claimed for a: it pays b
    const theirs = put({ to: OURS, wei: wei(b.pay.amount) })
    assert.equal((await call('anna', 'POST', `/orders/${a.code}/usdt/claim`, { hash: theirs })).data.payment.note, 'other')
    assert.equal((await order(b.code)).status, 'paid')
    assert.equal((await order(a.code)).status, 'pending_payment')
    assert.equal((await call('anna', 'POST', `/orders/${a.code}/usdt/claim`, { hash: theirs })).status, 409)
  })

  await t.test('a claim that can’t be checked doesn’t hold up other people’s money', async () => {
    const [a, b] = [await place(), await place()]
    chain.broken = '0x' + 'ab'.repeat(32)
    assert.equal((await call('anna', 'POST', `/orders/${a.code}/usdt/claim`, { hash: chain.broken })).status, 200)
    put({ to: OURS, wei: wei(b.pay.amount) })
    await assert.rejects(watchChain()) // still reported
    assert.equal((await order(b.code)).status, 'paid')
    assert.equal((await order(a.code)).status, 'pending_payment')
    chain.broken = ''
    await call('anna', 'POST', `/orders/${a.code}/cancel`)
  })

  await t.test('a wrong amount waits for the admin and keeps the order open', async () => {
    const [a, b, c] = [await place(), await place(), await place()]
    const claim = async (o: typeof a) => (await call('anna', 'POST', `/orders/${o.code}/usdt/claim`, { hash: put({ to: OURS, wei: wei('10.5') }) })).data.payment
    for (const o of [a, b, c]) assert.equal((await claim(o)).state, 'review')
    await db.update(s.orders).set({ createdAt: new Date(Date.now() - 3 * 3_600_000) }).where(eq(s.orders.code, a.code))
    await expireUnpaid()
    assert.equal((await order(a.code)).status, 'pending_payment')
    assert.equal((await call('anna', 'POST', `/orders/${a.code}/cancel`)).status, 409)
    const decide = async (o: typeof a, decision: string) => {
      const row = (await book()).payments.find((p: any) => p.code === o.code)
      return call('boss', 'POST', `/admin/payments/review/${row.id}`, { decision })
    }
    assert.equal((await decide(a, 'accept')).status, 200)
    await decide(b, 'refund')
    await decide(c, 'dismiss')
    assert.equal((await order(a.code)).status, 'paid')
    assert.equal((await order(b.code)).status, 'cancelled')
    assert.deepEqual([(await payment(c.code)).state, (await payment(c.code)).note], ['waiting', 'dismissed'])
    const back = (await book()).payouts.find((p: any) => p.code === b.code)
    assert.deepEqual([back.kind, back.amount, back.user], ['refund', '10.50', 'anna'])
  })

  await t.test('money after a cancellation goes back in full', async () => {
    const o = await place()
    await call('anna', 'POST', `/orders/${o.code}/cancel`)
    put({ to: OURS, wei: wei(o.pay.amount) })
    await db.update(s.payments).set({ createdAt: new Date() }) // still inside the day we watch
    const later = await place() // a live order makes the watcher look now
    await watchChain()
    assert.equal((await payment(o.code)).state, 'late')
    assert.equal((await order(o.code)).status, 'cancelled')
    assert.equal((await book()).payouts.find((p: any) => p.code === o.code).amount, o.pay.amount)
    await call('anna', 'POST', `/orders/${later.code}/cancel`)
  })

  await t.test('wallets: the password is needed, and ours is refused', async () => {
    assert.equal((await call('sam', 'PUT', '/wallet', { address: SAM, password: 'nope' })).status, 403)
    assert.equal((await call('sam', 'PUT', '/wallet', { address: OURS, password: 'test-only-pass' })).status, 422)
    assert.equal((await call('sam', 'PUT', '/wallet', { address: SAM, password: 'test-only-pass' })).status, 200)
    assert.equal((await call('sam', 'GET', '/wallet')).data.address, SAM)
  })

  const paid = async (mode: string) => {
    const o = await place(mode)
    put({ to: OURS, wei: wei(o.pay.amount) })
    await watchChain()
    return o
  }
  const due = async (code: string) => (await book()).payouts.find((p: any) => p.code === code)
  const start = (id: string) => call('boss', 'POST', `/admin/payments/payouts/${id}/start`)
  // 30,000 gas at 0.05 gwei, 42,000 rupees a BNB, 93 rupees a USDT, and a fifth on top
  const GAS = Math.ceil(((0.0000015 * 42000) / 93) * 1.2 * 1e6)
  const less = (amount: string) => ((Math.round(Number(amount) * 1e6) - GAS) / 1e6).toFixed(6).replace(/0{1,4}$/, '')

  await t.test('a direct sale is owed after delivery; our fee and the network fee come off the seller’s money', async () => {
    const o = await paid('direct')
    assert.equal(await due(o.code), undefined)
    await deliver(o.item)
    const p = await due(o.code)
    // 980 of the 1020 rupees the buyer paid
    assert.ok(Math.abs(Number(p.amount) - (Number(o.pay.amount) * 980) / 1020) < 0.00001)
    const quote = (await call('boss', 'GET', `/admin/payments/payouts/${p.id}/fee`)).data
    assert.deepEqual([quote.bnb, quote.gas, quote.net], [0.0000015, '0.000813', less(p.amount)])
    const go = await start(p.id)
    assert.deepEqual([go.data.to, go.data.amount], [SAM, less(p.amount)])
    assert.equal(go.data.data, '0xa9059cbb' + word(SAM).slice(2) + wei(go.data.amount).toString(16).padStart(64, '0'))
    assert.equal((await start(p.id)).status, 409)
    // the wallet reports a transaction that went elsewhere: not counted
    await call('boss', 'POST', `/admin/payments/payouts/${p.id}/sent`, { hash: put({ from: OURS, to: ANNA, wei: wei(go.data.amount) }) })
    assert.equal((await due(o.code)).state, 'sending')
    const hash = put({ from: OURS, to: SAM, wei: wei(go.data.amount) })
    await call('boss', 'POST', `/admin/payments/payouts/${p.id}/sent`, { hash })
    const done = await due(o.code)
    assert.deepEqual([done.state, done.txHash, done.sponsored, done.feeBnb], ['sent', hash, false, 0.0000015])
    const sale = (await call('sam', 'GET', '/seller/orders')).data.items.find((i: any) => i.code === o.code)
    assert.deepEqual(sale.transfer, { kind: 'seller', state: 'sent', amount: go.data.amount, gas: '0.000813', txHash: hash })
  })

  await t.test('escrow is owed after the buyer confirms; a payment from the phone is found by itself', async () => {
    const o = await paid('escrow')
    await deliver(o.item)
    assert.equal(await due(o.code), undefined)
    await call('anna', 'POST', `/orders/items/${o.item}/confirm`)
    const p = await due(o.code)
    await start(p.id)
    put({ from: OURS, to: SAM, wei: wei(less(p.amount)), gas: 0n, payer: ANNA })
    await watchChain()
    const done = await due(o.code)
    assert.deepEqual([done.state, done.sponsored], ['sent', true])
  })

  await t.test('cancelling in the wallet puts it back, but never after it was sent', async () => {
    const o = await paid('direct')
    await deliver(o.item)
    const p = await due(o.code)
    const undo = () => call('boss', 'POST', `/admin/payments/payouts/${p.id}/undo`, {})
    await start(p.id)
    assert.equal((await undo()).status, 200)
    assert.deepEqual([(await due(o.code)).state, (await due(o.code)).amount, (await due(o.code)).gas], ['due', p.amount, null])
    await start(p.id)
    chain.down = true
    assert.equal((await undo()).status, 503)
    chain.down = false
    // a transfer that failed on the chain is owed again
    await call('boss', 'POST', `/admin/payments/payouts/${p.id}/sent`, { hash: put({ from: OURS, to: SAM, wei: wei(less(p.amount)), ok: false }) })
    assert.deepEqual([(await due(o.code)).state, (await due(o.code)).failed], ['due', true])
    await start(p.id)
    put({ from: OURS, to: SAM, wei: wei(less(p.amount)) })
    assert.equal((await undo()).status, 409)
    assert.equal((await due(o.code)).state, 'sent')
  })

  await t.test('a refund returns price and fees, and waits for the buyer’s wallet', async () => {
    const o = await paid('escrow')
    await call('anna', 'POST', `/orders/items/${o.item}/dispute`, { reason: 'The key was already used by someone' })
    await call('boss', 'POST', `/admin/escrow/${o.item}/settle`, { decision: 'refund', note: 'Checked the key' })
    const p = await due(o.code)
    assert.deepEqual([p.kind, p.user, p.amount, p.to], ['refund', 'anna', o.pay.amount, null])
    assert.equal((await start(p.id)).status, 409)
    assert.equal((await order(o.code)).items[0].payout.state, 'due')
    assert.equal((await call('anna', 'DELETE', '/profile', { password: 'test-only-pass' })).status, 409)
    await call('anna', 'PUT', '/wallet', { address: ANNA, password: 'test-only-pass' })
    const go = (await start(p.id)).data
    assert.deepEqual([go.to, go.amount], [ANNA, less(p.amount)]) // the buyer receives, so the buyer pays the network fee
  })

  await t.test('the escrow page lists escrow orders only', async () => {
    const rows = (await call('boss', 'GET', '/admin/escrow')).data.rows
    const all = (await call('boss', 'GET', '/admin/orders')).data.orders.filter((o: any) => o.status === 'paid')
    assert.ok(all.some((o: any) => o.mode === 'direct'))
    assert.deepEqual(rows.map((r: any) => r.code).sort(), all.filter((o: any) => o.mode === 'escrow').map((o: any) => o.code).sort())
  })

  await t.test('settings need the password and an address that checks out', async () => {
    const save = (x: object) => call('boss', 'PUT', '/admin/payments/settings', { on: true, address: OURS, password: 'test-only-pass', ...x })
    assert.equal((await save({ password: 'x' })).status, 403)
    assert.equal((await save({ address: '0x12' })).status, 422)
    assert.equal((await save({ on: false })).data.on, false)
    assert.equal((await call('anna', 'GET', '/config')).data.paymentMode, 'test')
    assert.equal((await call('sam', 'GET', '/admin/payments')).status, 401)
    assert.equal((await call('boss', 'GET', '/admin/payments/wallet')).data.wallet.usdt, '25.00')
    assert.equal((await call('boss', 'GET', '/admin/payments/wallet')).data.site, null)
    await save({})
  })

  await t.test('the site’s own wallet: made once, key locked, and it sends by itself', async () => {
    const pw = 'test-only-pass'
    const site = (method: string, path: string, data?: object) => call('boss', method, '/admin/payments/site-wallet' + path, data)
    const ready = async (mode = 'direct') => {
      const o = await place(mode)
      put({ to: o.pay.address, wei: wei(o.pay.amount) })
      await watchChain()
      await deliver(o.item)
      return { ...o, p: await due(o.code) }
    }
    const send = (id: string) => call('boss', 'POST', `/admin/payments/payouts/${id}/send`)
    const first = await ready()
    assert.equal((await send(first.p.id)).status, 409) // no wallet yet
    assert.equal((await site('POST', '', { password: 'no', receive: true })).status, 403)
    assert.equal((await call('sam', 'POST', '/admin/payments/site-wallet', { password: pw, receive: true })).status, 401)
    const { address } = (await site('POST', '', { password: pw, receive: true })).data
    assert.equal(parseAddress(address), address)
    assert.equal((await site('POST', '', { password: pw, receive: true })).status, 409)
    assert.deepEqual([(await book()).site, (await book()).settings.address], [address, address])
    // the key opens this very wallet, needs the password, and isn't readable in the database
    assert.equal((await site('POST', '/key', { password: 'no' })).status, 403)
    assert.equal(await has('key-backup'), true)
    const { key } = (await site('POST', '/key', { password: pw })).data
    assert.equal(privateKeyToAccount(key).address, address)
    assert.equal(await has('key-backup'), undefined)
    const stored = JSON.stringify(await db.select().from(s.siteSettings))
    assert.ok(stored.includes(address) && !stored.includes(key.slice(2)))
    assert.equal((await call('sam', 'PUT', '/wallet', { address, password: pw })).status, 422)

    // too little BNB or USDT: refused before anything is written
    chain.bnb = 0n
    assert.match((await send(first.p.id)).data.error, /BNB/)
    chain.bnb = 10n ** 16n
    chain.usdt = 1n
    assert.match((await send(first.p.id)).data.error, /Add USDT/)
    chain.usdt = 200n
    assert.equal((await due(first.code)).state, 'due')
    assert.equal(chain.raws.length, 0)

    // one press, pressed twice: one transfer
    const both = await Promise.all([send(first.p.id), send(first.p.id)])
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 409])
    assert.equal(new Set(chain.raws).size, 1)
    assert.equal((await call('boss', 'POST', `/admin/payments/payouts/${first.p.id}/undo`, { checked: true })).status, 409)
    const second = await ready('direct') // its number follows, although the first isn't on the chain yet
    chain.lost = true // nobody takes it: it is sent again later, the very same one
    assert.equal((await send(second.p.id)).status, 200)
    chain.lost = false
    await watchChain()
    const raws = [...new Set(chain.raws)]
    assert.equal(raws.length, 2)
    await mine(raws[0])
    await mine(raws[1], false)
    await watchChain()
    const done = await due(first.code)
    assert.deepEqual([done.state, done.amount, done.to], ['sent', less(first.p.amount), SAM])
    assert.ok(done.feeBnb * 42000 / 93 <= Number(done.gas) + 1e-9) // never more than what came off
    assert.deepEqual([(await due(second.code)).state, (await due(second.code)).failed], ['due', true]) // it failed on the chain

    // it can be sent again, and this time another app takes its number
    assert.equal((await send(second.p.id)).status, 200)
    chain.used++
    await watchChain()
    assert.equal((await due(second.code)).state, 'sending') // too early to be sure
    await db.update(s.walletSends).set({ createdAt: new Date(Date.now() - 10 * 60_000) })
    await watchChain()
    assert.equal((await due(second.code)).state, 'due')
    assert.equal((await send(second.p.id)).status, 200)
    await mine([...new Set(chain.raws)].at(-1)!)
    await watchChain()
    assert.equal((await due(second.code)).state, 'sent')
  })

  await t.test('only the marketplace’s own share can be taken out', async () => {
    const take = (amount: string, x: object = {}) => call('boss', 'POST', '/admin/payments/site-wallet/take', { amount, address: ANNA, password: 'test-only-pass', ...x })
    chain.usdt = 5000n
    const { free, usdt } = (await call('boss', 'GET', '/admin/payments/wallet')).data.site
    assert.ok(Number(free) > 0 && Number(free) < Number(usdt) - 10) // payouts and held orders stay
    assert.equal((await take(free, { password: 'no' })).status, 403)
    assert.equal((await take('0')).status, 422)
    assert.equal((await take('4999')).status, 409)
    assert.equal((await take('5', { address: '0x12' })).status, 422)
    assert.equal((await take('5.5')).status, 200)
    const next = (await call('boss', 'GET', '/admin/payments/wallet')).data.site.free
    assert.ok(Math.abs(Number(free) - Number(next) - 5.5) < 1e-6)
    await mine([...new Set(chain.raws)].at(-1)!)
    await watchChain()
    assert.deepEqual([(await book()).taken[0].state, (await book()).taken[0].amount], ['done', '5.50'])
  })

  await t.test('the books add up: what is left, what is owed, and the profit after the network fee', async () => {
    const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.00001, a + ' is not ' + b)
    const before = (await book()).money
    close(before.left, before.received - before.sent - before.taken)
    close(before.left, before.due + before.held + before.yours)
    close(before.yours, before.fees + before.gasKept - before.taken)
    assert.equal(before.taken, 5.5)
    close(before.bnbUsdt, 42000 / 93)
    close(before.gasUsdt, before.gasBnb * before.bnbUsdt)
    close(before.profit, before.fees + before.gasKept - before.gasUsdt)
    assert.ok(before.gasBnb > 0)
    // paid but not delivered: held, and no profit yet
    const o = await place('escrow')
    put({ to: o.pay.address, wei: wei(o.pay.amount) })
    await watchChain()
    const held = (await book()).money
    close(held.held - before.held, Number(o.pay.amount))
    close(held.fees, before.fees)
    // confirmed: the seller's part is owed, both fees are ours (4% and 2% of 1000 rupees, out of 1030 paid)
    await deliver(o.item)
    await call('anna', 'POST', `/orders/items/${o.item}/confirm`)
    const done = (await book()).money
    close(done.held, before.held)
    close(done.due - before.due, (Number(o.pay.amount) * 970) / 1030)
    close(done.fees - before.fees, (Number(o.pay.amount) * 60) / 1030)
    // sent: the receiver's network fee stays here in USDT, and the network is paid in BNB
    const p = await due(o.code)
    assert.equal((await call('boss', 'POST', `/admin/payments/payouts/${p.id}/send`)).status, 200)
    await mine([...new Set(chain.raws)].at(-1)!)
    await watchChain()
    const sent = (await book()).money
    assert.equal((await due(o.code)).state, 'sent')
    close(sent.gasKept - done.gasKept, GAS / 1e6)
    assert.ok(sent.gasBnb > done.gasBnb)
    close(sent.fees, done.fees)
    close(sent.left, sent.due + sent.held + sent.yours)
  })
})
