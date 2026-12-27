import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { db, schema } from '../db/client.js'
import { amountText, bnbPrice, eachAlone, finalBlock, LOOKBACK, transaction, transferData, transferFee, transfers, type Transfer } from './bsc.js'
import { fail } from './http.js'
import { isSiteSend, sendFromSite, siteAddress } from './site-wallet.js'

/*
 * What the marketplace still has to send out. Rows appear by themselves once an item's money
 * is decided; an admin then sends each one, from the site's own wallet or from their phone, and the chain proves it.
 *
 *   due -> sending (the wallet is asked) -> sent (seen on the chain)
 *             \-> due again (the wallet said no, or the transfer failed)
 */
const { payouts: T, payments: P, received: R, payoutWallets: W, orders: O, orderItems: I, stores: S } = schema

/** Writes down every payout that became due. Safe to run at any time, as often as you like. */
export async function recordPayouts() {
  // Shares are taken from the USDT that was really paid, so rate changes can't leave the wallet short.
  // Escrow is due when released or refunded; a direct sale once it is delivered.
  await db.execute(sql`
    insert into ${T} (payment_id, item_id, user_id, kind, inr, units)
    select p.id, d.item_id, d.user_id, d.kind, d.inr, floor(p.units::numeric * d.inr / d.total)::bigint
    from ${P} p
    join (
      select i.id as item_id, i.order_id, o.total,
        case when i.escrow = 'refunded' then o.buyer_id else s.owner_id end as user_id,
        case when i.escrow = 'refunded' then 'refund' else 'seller' end as kind,
        case when i.escrow = 'refunded' then i.price * i.qty + i.fee + i.escrow_fee else i.price * i.qty - i.fee - i.escrow_fee end as inr
      from ${I} i join ${O} o on o.id = i.order_id join ${S} s on s.id = i.store_id
      where i.escrow in ('released', 'refunded') or (o.mode = 'direct' and i.status = 'delivered')
    ) d on d.order_id = p.order_id
    where p.state = 'paid' and d.inr > 0
    on conflict do nothing`)
  await db.execute(sql`
    insert into ${T} (payment_id, user_id, kind, units)
    select p.id, o.buyer_id, 'refund', p.received
    from ${P} p join ${O} o on o.id = p.order_id
    where p.state = 'late' and p.received > 0
    on conflict do nothing`)
  // Paid twice: every transfer after the first goes back.
  await db.execute(sql`
    insert into ${T} (payment_id, user_id, kind, units, received_id)
    select p.id, o.buyer_id, 'refund', r.units, r.id
    from ${R} r join ${P} p on p.id = r.payment_id join ${O} o on o.id = p.order_id
    where r.state = 'extra'
    on conflict do nothing`)
}

export interface PayoutView {
  kind: 'seller' | 'refund'
  state: 'due' | 'sending' | 'sent'
  /** what arrives, once sending has started */
  amount: string
  /** the network fee that was taken off; null until then */
  gas: string | null
  txHash: string | null
}

/** What really leaves the wallet: the receiver pays the network fee, not the marketplace. */
const net = (r: { units: number; gas: number }) => r.units - r.gas

/** The payout of each of these items, for the side that receives it. */
export async function itemPayouts(itemIds: string[], kind: PayoutView['kind']) {
  if (!itemIds.length) return new Map<string, PayoutView>()
  const rows = await db.select().from(T).where(and(inArray(T.itemId, itemIds), eq(T.kind, kind)))
  return new Map(rows.map((r) => [r.itemId!, { kind: r.kind, state: r.state, amount: amountText(net(r)), gas: r.gas ? amountText(r.gas) : null, txHash: r.state === 'sent' ? r.txHash : null }]))
}

/** How much money someone is still waiting for. */
export async function openPayouts(userId: string) {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(T).where(and(eq(T.userId, userId), inArray(T.state, ['due', 'sending'])))
  return row.n
}

const one = async (id: string) => {
  const [row] = await db.select().from(T).where(eq(T.id, id))
  if (!row) fail(404, 'Payout not found')
  return row
}

/**
 * The network fee for a payout right now, in BNB and as the USDT it takes off the payout.
 * A fifth more than the estimate, because the wallet may pay a slightly higher gas price.
 */
export async function payoutFee(row: typeof T.$inferSelect, from: string, to: string) {
  const [[payment], fee, bnbInr] = await Promise.all([db.select({ rate: P.rate }).from(P).where(eq(P.id, row.paymentId)), transferFee(from, to, row.units), bnbPrice()])
  if (!bnbInr) throw new Error('No BNB price')
  const off = Math.ceil(((fee.bnb * bnbInr) / payment.rate) * 1.2 * 1e6)
  return { ...fee, bnbInr, off }
}

/** Everything a payout needs before it can leave: where to, how much, and what comes off for the network. */
async function readyPayout(id: string, from: string) {
  const row = await one(id)
  if (row.state !== 'due') fail(409, 'This payout was already started')
  const [wallet] = await db.select().from(W).where(eq(W.userId, row.userId))
  if (!wallet) fail(409, 'This person hasn’t added a USDT wallet yet')
  const startBlock = await finalBlock().catch(() => fail(503, 'BNB Smart Chain isn’t answering. Nothing was sent. Try again in a minute.'))
  const { off } = await payoutFee(row, from, wallet.address).catch(() => fail(503, 'The network fee can’t be worked out right now. Nothing was sent. Try again in a minute.'))
  if (off >= row.units) fail(409, 'This amount is smaller than the network fee, so it can’t be sent on its own')
  return { to: wallet.address, units: row.units - off, off, startBlock }
}

/** Takes a payout out of the line, so it can't be paid twice from two tabs. */
async function reserve(tx: Pick<typeof db, 'update'>, id: string, adminId: string, from: string, r: Awaited<ReturnType<typeof readyPayout>>, txHash: string | null = null) {
  const [done] = await tx
    .update(T)
    .set({ state: 'sending', gas: r.off, toAddress: r.to, fromAddress: from, startBlock: r.startBlock, startedAt: new Date(), sentBy: adminId, failed: false, txHash })
    .where(and(eq(T.id, id), eq(T.state, 'due')))
    .returning({ id: T.id })
  if (!done) fail(409, 'This payout was already started')
}

/** The admin sends it from the wallet on their phone; we watch the chain for it. */
export async function startPayout(id: string, adminId: string, from: string) {
  if ((await siteAddress()) === from) fail(409, 'This money is in the site’s own wallet. Press Send instead.')
  const r = await readyPayout(id, from)
  await reserve(db, id, adminId, from, r)
  return { to: r.to, amount: amountText(r.units), data: transferData(r.to, r.units) }
}

/** The site sends it by itself, right now. */
export async function sendPayout(id: string, adminId: string) {
  const from = await siteAddress()
  if (!from) fail(409, 'Set up the site’s own wallet first')
  const r = await readyPayout(id, from)
  const hash = await sendFromSite({ to: r.to, units: r.units, adminId, payoutId: id }, (tx, hash) => reserve(tx, id, adminId, from, r, hash))
  return { hash, amount: amountText(r.units) }
}

const sent = (id: string, t: { hash: string; feeWei: bigint; sender: string; from: string }) =>
  db
    .update(T)
    .set({ state: 'sent', txHash: t.hash, feeWei: String(t.feeWei), sponsored: t.feeWei === 0n || t.sender !== t.from, sentAt: new Date() })
    .where(and(eq(T.id, id), eq(T.state, 'sending')))

type Row = typeof T.$inferSelect

/** Looks up the transaction the wallet reported. */
async function checkReported(row: Row, top: number) {
  const tx = await transaction(row.txHash!)
  if (!tx || tx.block > top) return
  if (!tx.ok) {
    // It ran and moved nothing, so the money is still owed.
    await db.update(T).set({ state: 'due', gas: 0, txHash: null, toAddress: null, fromAddress: null, failed: true }).where(and(eq(T.id, row.id), eq(T.state, 'sending')))
    return
  }
  const match = tx.transfers.find((t) => t.to === row.toAddress && t.whole && t.units === net(row))
  if (match) await sent(row.id, { ...match, ...tx })
  // some other transaction: forget it and keep waiting for the real one
  else await db.update(T).set({ txHash: null }).where(and(eq(T.id, row.id), eq(T.state, 'sending')))
}

/** Finds started payouts on the chain by themselves, for a wallet that paid without telling us (a phone, a closed tab). */
async function findSent(rows: Row[], wallet: string, top: number) {
  const from = Math.max(Math.min(...rows.map((r) => r.startBlock!)) + 1, top - LOOKBACK)
  if (from > top) return
  const seen = await transfers({ from, to: top }, { from: [wallet], to: [...new Set(rows.map((r) => r.toAddress!))] })
  if (!seen.length) return
  const used = new Set((await db.select({ hash: T.txHash }).from(T).where(inArray(T.txHash, seen.map((t) => t.hash)))).map((r) => r.hash))
  for (const row of rows) {
    const i = seen.findIndex((t: Transfer) => !used.has(t.hash) && t.to === row.toAddress && t.whole && t.units === net(row))
    if (i < 0) continue
    const tx = await transaction(seen[i].hash)
    // older than this payout: an earlier one of the same size
    if (!tx || tx.block <= row.startBlock!) continue
    used.add(seen[i].hash)
    await sent(row.id, { ...seen[i], ...tx })
  }
}

let busy = false
export async function checkPayouts(wallet: string) {
  if (busy) return
  busy = true
  try {
    const rows = await db.select().from(T).where(eq(T.state, 'sending'))
    if (!rows.length) return
    const top = await finalBlock()
    const reported = rows.filter((r) => r.txHash).map((row) => () => checkReported(row, top))
    const quiet = rows.filter((r) => !r.txHash && r.startBlock! > top - LOOKBACK)
    // the marketplace's address may have changed since a payout was started
    const wallets = [...new Set(quiet.map((r) => r.fromAddress ?? wallet))].filter(Boolean)
    await eachAlone([...reported, ...wallets.map((from) => () => findSent(quiet.filter((r) => (r.fromAddress ?? wallet) === from), from, top))])
  } finally {
    busy = false
  }
}

/** The wallet (or the admin, by hand) says which transaction paid this. The chain has the last word. */
export async function reportPayout(id: string, hash: string) {
  const [taken] = await db.select({ id: T.id }).from(T).where(eq(T.txHash, hash))
  if (taken && taken.id !== id) fail(409, 'That transaction already paid another payout')
  const [row] = await db.update(T).set({ txHash: hash }).where(and(eq(T.id, id), eq(T.state, 'sending'))).returning()
  if (!row) fail(409, 'This payout isn’t being sent')
}

/** Puts a payout back in line after making sure the chain has no such transfer. */
export async function undoPayout(id: string, wallet: string, checked: boolean) {
  const row = await one(id)
  if (row.state !== 'sending') fail(409, 'This payout isn’t being sent')
  if (row.txHash && (await isSiteSend(row.txHash))) fail(409, 'The site sent this one itself and keeps an eye on it. If it can’t go through, it comes back here by itself.')
  let top: number
  try {
    top = await finalBlock()
    if (row.txHash) await checkReported(row, top)
    else if (row.startBlock! > top - LOOKBACK) await findSent([row], row.fromAddress ?? wallet, top)
  } catch {
    fail(503, 'BNB Smart Chain isn’t answering, so we can’t tell whether this was sent. Try again in a minute.')
  }
  const now = await one(id)
  if (now.state === 'sent') fail(409, 'This was already sent. The transfer is on the chain.')
  if (now.state === 'due') return
  if (now.txHash && !checked) fail(409, 'Your wallet reported a transaction for this. Check it on BscScan first.')
  if (row.startBlock! <= top - LOOKBACK && !checked) fail(409, 'This was started over an hour ago. Check it on BscScan first.')
  await db.update(T).set({ state: 'due', gas: 0, toAddress: null, fromAddress: null, startBlock: null, startedAt: null, txHash: null }).where(and(eq(T.id, id), eq(T.state, 'sending'), now.txHash ? eq(T.txHash, now.txHash) : isNull(T.txHash)))
}
