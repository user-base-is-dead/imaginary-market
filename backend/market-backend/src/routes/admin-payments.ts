import { desc, eq, sql } from 'drizzle-orm'
import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { db, schema } from '../db/client.js'
import { limit, requireAdmin, verifyPassword } from '../lib/auth.js'
import { amountText, balances, bnbPrice, CHAIN_ID, parseAddress, USDT } from '../lib/bsc.js'
import { body, fail, type AppEnv } from '../lib/http.js'
import { moneyBook } from '../lib/money.js'
import { recordPayouts, checkPayouts, payoutFee, reportPayout, sendPayout, startPayout, undoPayout } from '../lib/payouts.js'
import { setSetting } from '../lib/settings.js'
import { KEY_SEEN } from '../lib/setup.js'
import { createSiteWallet, lastTaken, siteAddress, siteKey, siteWallet, takeOut } from '../lib/site-wallet.js'
import { forgetMissed, getCursor } from '../lib/chain-cursor.js'
import { decideStray, getPay, recentPayments, reviewPayment, savePay, strays } from '../lib/usdt.js'

const { payouts: T, payments: P, payoutWallets: W, orders: O, orderItems: I, stores: S, users: U } = schema
const uuid = (id: string) => {
  if (!z.uuid().safeParse(id).success) fail(404, 'Not found')
  return id
}
const hash = z.string().trim().toLowerCase().regex(/^0x[0-9a-f]{64}$/, 'Paste the full transaction ID. It starts with 0x.')

async function payoutRows() {
  const rows = await db
    .select({ p: T, code: O.code, title: I.title, mode: O.mode, store: S.name, user: U.username, wallet: W.address, walletAt: W.updatedAt })
    .from(T)
    .innerJoin(P, eq(P.id, T.paymentId))
    .innerJoin(O, eq(O.id, P.orderId))
    .innerJoin(U, eq(U.id, T.userId))
    .leftJoin(I, eq(I.id, T.itemId))
    .leftJoin(S, eq(S.id, I.storeId))
    .leftJoin(W, eq(W.userId, T.userId))
    // what you owe comes first, oldest on top; then what you sent, newest on top
    .orderBy(sql`case ${T.state} when 'sending' then 0 when 'due' then 1 else 2 end`, sql`case when ${T.state} <> 'sent' then ${T.createdAt} end asc`, desc(T.sentAt))
    .limit(500)
  return rows.map(({ p, wallet, walletAt, ...r }) => ({
    ...r,
    id: p.id,
    kind: p.kind,
    /** the second transfer for an order that was paid already */
    twice: p.receivedId !== null,
    state: p.state,
    /** what the receiver gets; the network fee comes off when sending starts */
    amount: amountText(p.units - p.gas),
    gas: p.gas ? amountText(p.gas) : null,
    inr: p.inr,
    /** the address it goes to, or went to */
    to: p.toAddress ?? wallet,
    /** set when the wallet was changed in the last two days: worth a second look */
    walletChangedAt: p.state !== 'sent' && walletAt && Date.now() - walletAt.getTime() < 2 * 86_400_000 ? walletAt.toISOString() : null,
    /** the wallet it left from, once it is on its way */
    from: p.fromAddress,
    txHash: p.txHash,
    failed: p.failed,
    feeBnb: p.feeWei === null ? null : Number(p.feeWei) / 1e18,
    sponsored: p.sponsored,
    createdAt: p.createdAt.toISOString(),
    startedAt: p.startedAt?.toISOString() ?? null,
    sentAt: p.sentAt?.toISOString() ?? null,
  }))
}

/** Moving money, or where it goes, always asks for the password again. */
async function checkPassword(c: Context<AppEnv>, password: string, action: 'settings' | 'make' | 'key' | 'take') {
  const admin = requireAdmin(c)
  limit(`pay-${action}:${admin.id}`, 8, 15 * 60_000)
  const [row] = await db.select({ hash: U.passwordHash }).from(U).where(eq(U.id, admin.id))
  if (!row || !(await verifyPassword(password, row.hash))) fail(403, 'That password is wrong')
  return admin
}
const password = z.string().min(1, 'Enter your password').max(200)

/** Payments: what buyers sent us, and what we send on to sellers from the site's own wallet or an admin's phone. */
export const adminPayments = new Hono<AppEnv>()
  .get('/', async (c) => {
    await recordPayouts()
    return c.json({
      settings: await getPay(),
      site: await siteAddress(),
      taken: await lastTaken(),
      chainId: CHAIN_ID,
      contract: USDT,
      money: await moneyBook(),
      payouts: await payoutRows(),
      payments: await recentPayments(),
      strays: await strays(),
      missed: (await getCursor()).missed,
    })
  })

  .put('/settings', async (c) => {
    const input = await body(c, z.object({ on: z.boolean(), address: z.string().max(100), password }))
    // An empty address takes the old one off the site.
    const address = input.address.trim() ? parseAddress(input.address) : ''
    if (address === null) fail(422, 'That address isn’t right. Copy it again from your wallet: it starts with 0x and has 42 characters.')
    if (input.on && !address) fail(422, 'Enter your wallet address first. Buyers can’t pay without it.')
    await checkPassword(c, input.password, 'settings')
    return c.json(await savePay({ on: input.on, address }))
  })

  /** Makes the site's own wallet and, if the admin wants, has buyers pay straight into it. */
  .post('/site-wallet', async (c) => {
    const input = await body(c, z.object({ password, receive: z.boolean() }))
    await checkPassword(c, input.password, 'make')
    const address = await createSiteWallet()
    if (input.receive) await savePay({ on: true, address })
    return c.json({ address }, 201)
  })

  /** The private key, for a backup on paper. */
  .post('/site-wallet/key', async (c) => {
    const input = await body(c, z.object({ password }))
    await checkPassword(c, input.password, 'key')
    c.header('Cache-Control', 'no-store')
    const key = await siteKey()
    await setSetting(KEY_SEEN, { address: await siteAddress() })
    return c.json({ key })
  })

  /** Takes the marketplace's own share out of the site's wallet. */
  .post('/site-wallet/take', async (c) => {
    const input = await body(c, z.object({ password, address: z.string().max(100), amount: z.string().trim().regex(/^\d{1,9}(\.\d{1,6})?$/, 'Enter an amount like 25 or 25.50') }))
    const to = parseAddress(input.address)
    if (!to) fail(422, 'That address isn’t right. Copy it again: it starts with 0x and has 42 characters.')
    const units = Math.round(Number(input.amount) * 1e6)
    if (!units) fail(422, 'Enter an amount above zero')
    const admin = await checkPassword(c, input.password, 'take')
    return c.json({ hash: await takeOut(to, units, admin.id) })
  })

  /** What is in the wallet, and what BNB costs. */
  .get('/wallet', async (c) => {
    const { address } = await getPay()
    try {
      const site = await siteWallet()
      const other = address && address !== site?.address ? address : null
      const [b, bnbInr] = await Promise.all([other ? balances(other) : null, bnbPrice()])
      return c.json({
        /** where buyers pay, when that isn't the site's own wallet */
        wallet: b && { usdt: amountText(b.units), bnb: b.bnb },
        site: site && { usdt: amountText(site.units), bnb: site.bnb, free: amountText(site.free) },
        bnbInr,
      })
    } catch {
      fail(503, 'BNB Smart Chain isn’t answering right now')
    }
  })

  .get('/payouts/:id/fee', async (c) => {
    const [row] = await db.select({ p: T, to: W.address }).from(T).innerJoin(W, eq(W.userId, T.userId)).where(eq(T.id, uuid(c.req.param('id'))))
    const from = (await siteAddress()) ?? (await getPay()).address
    if (!row || !from) fail(404, 'Payout not found')
    try {
      const { bnb, possible, bnbInr, off } = await payoutFee(row.p, from, row.to)
      return c.json({ bnb, possible, bnbInr, gas: amountText(off), net: amountText(Math.max(0, row.p.units - off)) })
    } catch {
      fail(503, 'BNB Smart Chain isn’t answering right now')
    }
  })

  /** Sends it from the site's own wallet, right away. */
  .post('/payouts/:id/send', async (c) => c.json(await sendPayout(uuid(c.req.param('id')), requireAdmin(c).id)))
  .post('/payouts/:id/start', async (c) => c.json(await startPayout(uuid(c.req.param('id')), requireAdmin(c).id, (await getPay()).address)))

  .post('/payouts/:id/sent', async (c) => {
    const input = await body(c, z.object({ hash }))
    await reportPayout(uuid(c.req.param('id')), input.hash)
    await checkPayouts((await getPay()).address).catch(() => undefined) // the watcher tries again
    return c.json({ ok: true })
  })

  .post('/payouts/:id/undo', async (c) => {
    const { checked } = await body(c, z.object({ checked: z.boolean().default(false) }))
    await undoPayout(uuid(c.req.param('id')), (await getPay()).address, checked)
    return c.json({ ok: true })
  })

  .post('/review/:id', async (c) => {
    const { decision } = await body(c, z.object({ decision: z.enum(['accept', 'refund', 'dismiss']) }))
    return c.json({ state: await reviewPayment(uuid(c.req.param('id')), decision) })
  })

  /** Money that matched no order: it goes back to the buyer of the order you name, or it was never a buyer's. */
  .post('/strays/:id', async (c) => {
    const { code } = await body(c, z.object({ code: z.string().trim().toUpperCase().max(40).nullable() }))
    await decideStray(uuid(c.req.param('id')), code)
    return c.json({ ok: true })
  })
  .post('/missed/seen', async (c) => {
    await forgetMissed()
    return c.json({ ok: true })
  })
