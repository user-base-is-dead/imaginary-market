import { randomInt } from 'node:crypto'
import { and, asc, eq, gt, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm'
import { db, schema } from '../db/client.js'
import type { OrderStatus, PaymentState, ReceivedState } from '../db/schema.js'
import { amountText, blockTime, eachAlone, finalBlock, LOOKBACK, transaction, transfers, USDT, type Transfer } from './bsc.js'
import { getCursor, setCursor } from './chain-cursor.js'
import { fail } from './http.js'
import { cancelUnpaid, payByOf, payOrder } from './orders.js'
import { checkPayouts, recordPayouts } from './payouts.js'
import { currentRates } from './rate-settings.js'
import { getSetting, setSetting } from './settings.js'
import { checkSends, siteAddress } from './site-wallet.js'

/*
 * Paying with USDT on BNB Smart Chain. The buyer sends an amount that belongs to their order
 * alone straight to the marketplace's wallet; we watch the chain and mark the order paid.
 *
 * A transfer can't be called back, so every one that arrives is written down in usdt_received and ends in one of
 * these ways: it pays its order, it goes back to the buyer, or an admin looks at it. None is ever passed over.
 */
const { payments: P, orders: O, received: R, payouts: T } = schema
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

export interface PaySettings {
  on: boolean
  /** the marketplace's own wallet, where every payment arrives */
  address: string
}
export async function getPay(): Promise<PaySettings> {
  // No address is ever filled in: until an admin sets one, nobody can pay.
  const s = await getSetting<PaySettings>('usdt', { on: false, address: '' })
  return { on: s.on && Boolean(s.address), address: s.address }
}
export const savePay = (s: PaySettings) => setSetting('usdt', s)

type Payment = typeof P.$inferSelect
const DAY = 86_400_000

/** An unpaid order takes money until its time is up. */
const stillOpen = (o: { status: OrderStatus; createdAt: Date }) => o.status === 'pending_payment' && payByOf(o.createdAt).getTime() > Date.now()

export async function paymentView(p: Payment, order: { status: OrderStatus; total: number; createdAt: Date }) {
  const back = await db.select({ state: T.state, txHash: T.txHash, units: T.units, gas: T.gas, twice: T.receivedId }).from(T).where(and(eq(T.paymentId, p.id), isNull(T.itemId)))
  const refund = back.find((r) => !r.twice)
  return {
    /** false once nothing may be sent any more; a page that stayed open must stop showing the address */
    open: stillOpen(order),
    order: order.status,
    /** paid more than once: what goes back */
    extras: back.filter((r) => r.twice).map((r) => ({ amount: amountText(r.units - r.gas), txHash: r.state === 'sent' ? r.txHash : null })),
    /** the transfer that sent a canceled order's money back */
    refundTx: refund?.state === 'sent' ? refund.txHash : null,
    state: p.state,
    amount: amountText(p.units),
    address: p.address,
    contract: USDT,
    inr: order.total,
    rate: p.rate,
    /** a pasted transaction is still being looked up */
    checking: Boolean(p.claim),
    note: p.note,
    txHash: p.txHash,
    received: p.received === null ? null : amountText(p.received),
  }
}

const ofOrder = async (orderId: string) => (await db.select().from(P).where(eq(P.orderId, orderId)))[0]
export const getPayment = ofOrder

/** The amount and address for an unpaid order. Asked twice, it answers the same. */
export async function openPayment(order: { id: string; status: OrderStatus; total: number; createdAt: Date }) {
  const old = await ofOrder(order.id)
  if (old) return old
  if (!stillOpen(order)) fail(409, 'The time to pay for this order is over. Order again.')
  const pay = await getPay()
  if (!pay.on) fail(403, 'USDT payments are turned off')
  const rates = await currentRates()
  if (!rates || 'paused' in rates) fail(503, 'The USDT price isn’t available right now. Try again in a minute.')
  const rate = rates.inrPerUnit.USDT
  const fromBlock = await finalBlock().catch(() => fail(503, 'BNB Smart Chain isn’t answering. Try again in a minute.'))
  // Rounded up to a tenth of a cent, then up to a tenth of a cent more makes the amount this order's own.
  const base = Math.ceil((order.total / rate) * 1000) * 1000
  for (let attempt = 0; attempt < 60; attempt++) {
    const units = base + randomInt(1, 1000) + Math.floor(attempt / 20) * 1000
    const [made] = await db.insert(P).values({ orderId: order.id, units, rate, address: pay.address, fromBlock }).onConflictDoNothing().returning()
    const now = made ?? (await ofOrder(order.id)) // someone else's amount, or this order in another tab
    if (now) return now
  }
  fail(503, 'Couldn’t prepare this payment. Try again.')
}

/** True while money may already be on its way, so the order must not be cancelled. */
export async function isPaymentBusy(orderId: string) {
  const p = await ofOrder(orderId)
  return Boolean(p && (p.state === 'review' || p.claim))
}

/** Writes a transfer down. False when it already counted for something, so no transfer is ever used twice. */
async function take(tx: Tx, t: Transfer, state: ReceivedState, paymentId: string | null) {
  // Payments from before the list have no place in their transaction: such a transaction is used up as a whole.
  const [old] = await tx.select({ id: R.id }).from(R).where(and(eq(R.txHash, t.hash), eq(R.logIndex, -1)))
  if (old) return false
  const [mine] = await tx
    .insert(R)
    .values({ txHash: t.hash, logIndex: t.log, sender: t.from, address: t.to, units: t.units, state, paymentId })
    .onConflictDoUpdate({ target: [R.txHash, R.logIndex], set: { state, paymentId }, setWhere: and(eq(R.state, 'unknown'), sql`${state} <> 'unknown'`) })
    .returning({ id: R.id })
  return Boolean(mine)
}

/**
 * The exact amount of an order arrived. The order is paid; or it can't be any more and all of it goes back; or it was
 * paid before, and then this transfer is one too many and goes back.
 */
async function complete(p: Payment, t: Transfer) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(P).where(eq(P.id, p.id)).for('update')
    if (!row) return
    const first = row.state === 'waiting' || row.state === 'review'
    if (!(await take(tx, t, first ? 'counted' : 'extra', row.id)) || !first) return
    // Money with a wrong amount was waiting for an admin. It isn't needed now, but whose it is was never certain.
    await tx.update(R).set({ state: 'unknown' }).where(and(eq(R.paymentId, row.id), eq(R.state, 'counted'), ne(R.logIndex, -1), or(ne(R.txHash, t.hash), ne(R.logIndex, t.log))))
    const state: PaymentState = (await payOrder(row.orderId, `usdt:${t.hash}`, tx)) ? 'paid' : 'late'
    await tx.update(P).set({ state, txHash: t.hash, sender: t.from, received: t.units, claim: null, note: '', doneAt: new Date() }).where(eq(P.id, row.id))
  })
  await recordPayouts()
}

const exact = (p: Payment, t: Transfer) => t.whole && t.units === p.units && t.to === p.address
/** The order a transfer names by its amount, open or long finished. */
const ownerOf = async (t: Transfer) => (t.whole ? (await db.select().from(P).where(and(eq(P.units, t.units), eq(P.address, t.to))))[0] : undefined)

/* ----------------------------- Watching the chain ----------------------------- */

/** Read again on every look: a node that lags a little may have left out what it didn't have yet. */
const AGAIN = 200
/** Anyone can send crumbs to any wallet, to put their own address into its history. Less than a cent is not a payment. */
const CRUMBS = 10_000
let quietScan = 0

async function note(t: Transfer, own: string | null) {
  const owner = await ownerOf(t)
  if (owner) return complete(owner, t)
  if (t.units >= CRUMBS && t.from !== own) await db.transaction((tx) => take(tx, t, 'unknown', null))
}

/** Every transfer into our wallet since the last look: to its order by the amount, or on the admin's list. */
async function scan() {
  // While nobody is about to pay, once a minute is enough.
  const open = await db.select({ fromBlock: P.fromBlock }).from(P).innerJoin(O, eq(O.id, P.orderId)).where(eq(O.status, 'pending_payment'))
  if (!open.length && Date.now() - quietScan < 60_000) return
  quietScan = Date.now()
  const at = Date.now()
  const [recent, pay, own, cursor] = await Promise.all([
    // an address that was changed since may still get money for a while
    db.selectDistinct({ address: P.address }).from(P).where(gt(P.createdAt, new Date(at - 30 * DAY))),
    getPay(),
    siteAddress(),
    getCursor(),
  ])
  const to = [...new Set([...recent.map((r) => r.address), ...(pay.address ? [pay.address] : [])])]
  if (!to.length) return
  const top = await finalBlock()
  let missed = cursor.missed
  let from = cursor.block ? Math.min(cursor.block, top) + 1 - AGAIN : Math.max(Math.min(top, ...open.map((r) => r.fromBlock)), top - LOOKBACK) + 1
  let failed = false
  while (from <= top) {
    const end = Math.min(from + LOOKBACK - 1, top)
    let seen: Transfer[]
    try {
      seen = await transfers({ from, to: end }, { to })
    } catch (e) {
      if (top - from < LOOKBACK) throw e
      // The site was off for longer than the nodes remember. Go on with what they still have, and tell the admin.
      from = top - LOOKBACK + 1
      missed = { from: missed?.from ?? new Date(cursor.at).toISOString(), to: new Date(at).toISOString() }
      continue
    }
    for (const t of seen)
      await note(t, own).catch((e) => {
        // One transfer we can't handle must not hold up everyone else's. It is looked at again next time.
        failed = true
        console.error('A USDT transfer could not be written down:', t.hash, e)
      })
    from = end + 1
  }
  await setCursor({ block: failed ? cursor.block : Math.max(top, cursor.block), at, missed }, missed !== cursor.missed)
}

const drop = (p: Payment, note: Payment['note']) =>
  db.update(P).set({ claim: null, claimedAt: null, note }).where(and(eq(P.id, p.id), eq(P.state, 'waiting'), eq(P.claim, p.claim!)))

/** Looks at a transaction the buyer pasted. */
async function checkClaim(p: Payment) {
  const tx = await transaction(p.claim!)
  if (!tx) {
    if (Date.now() - p.claimedAt!.getTime() > 15 * 60_000) await drop(p, 'missing')
    return
  }
  if (tx.block > (await finalBlock())) return
  const ours = tx.ok ? tx.transfers.filter((x) => x.to === p.address) : []
  const t = ours.find((x) => exact(p, x)) ?? ours[0]
  if (!t) return void (await drop(p, 'wrong'))
  if ((await blockTime(tx.block)) < p.createdAt.getTime() - 60_000) return void (await drop(p, 'old'))
  // The amount names the order. If it names another one, the money belongs there.
  const owner = await ownerOf(t)
  if (owner) {
    await complete(owner, t)
    if (owner.id !== p.id) await drop(p, 'other')
    return
  }
  // Real money, wrong amount: a person decides.
  const mine = await db.transaction(async (tx) => {
    const [row] = await tx.select({ state: P.state }).from(P).where(eq(P.id, p.id)).for('update')
    if (row?.state !== 'waiting') return true
    if (!(await take(tx, t, 'counted', p.id))) return false
    await tx.update(P).set({ state: 'review', txHash: t.hash, sender: t.from, received: t.units, claim: null, note: '', doneAt: new Date() }).where(eq(P.id, p.id))
    return true
  })
  if (!mine) await drop(p, 'other')
}

/** The buyer says which transaction paid the order. Needed only when we didn't find it by its amount. */
export async function claimPayment(p: Payment, hash: string) {
  if (p.state !== 'waiting') fail(409, 'This payment is already being handled')
  // Transfers in one transaction are looked at one by one; it is used up once none of them is free.
  const known = await db.select({ state: R.state, units: R.units }).from(R).where(eq(R.txHash, hash))
  if (known.length && known.every((r) => r.state !== 'unknown')) fail(409, 'That transaction was already used for a payment')
  const [row] = await db.update(P).set({ claim: hash, claimedAt: new Date(), note: '' }).where(and(eq(P.id, p.id), eq(P.state, 'waiting'))).returning()
  if (row) await checkClaim(row).catch(() => undefined) // the watcher tries again
}

let running = false
/** One round: buyers' payments, then our own payouts. */
export async function watchChain() {
  if (running) return
  running = true
  try {
    // Each on its own: one that fails, now or every time, must not hold up everyone else's money.
    const claims = await db.select().from(P).where(and(eq(P.state, 'waiting'), isNotNull(P.claim)))
    await eachAlone([...claims.map((p) => () => checkClaim(p)), scan, async () => checkPayouts((await getPay()).address), checkSends])
  } finally {
    running = false
  }
}

/* ------------------------------- Admin decisions ------------------------------ */

/** Money that came with the wrong amount: take it, send it back, or say it isn't theirs. */
export async function reviewPayment(id: string, decision: 'accept' | 'refund' | 'dismiss') {
  const state = await db.transaction(async (tx): Promise<PaymentState> => {
    const [p] = await tx.select().from(P).where(and(eq(P.id, id), eq(P.state, 'review'))).for('update')
    if (!p) fail(409, 'This payment was already decided')
    if (decision === 'dismiss') {
      // The money is still here, so it goes on the list of transfers nobody can place.
      await tx.update(R).set({ state: 'unknown', paymentId: null }).where(and(eq(R.paymentId, id), eq(R.state, 'counted'), ne(R.logIndex, -1)))
      await tx.update(P).set({ state: 'waiting', txHash: null, sender: null, received: null, doneAt: null, note: 'dismissed' }).where(eq(P.id, id))
      return 'waiting'
    }
    const state = decision === 'accept' && (await payOrder(p.orderId, `usdt:${p.txHash}`, tx)) ? 'paid' : 'late'
    if (state === 'late') await cancelUnpaid(p.orderId, tx)
    await tx.update(P).set({ state, doneAt: new Date() }).where(eq(P.id, id))
    return state
  })
  await recordPayouts()
  return state
}

/** Money that arrived and matches no order. */
export async function strays() {
  const rows = await db
    .select({ r: R, code: O.code })
    .from(R)
    .leftJoin(P, eq(P.id, R.paymentId))
    .leftJoin(O, eq(O.id, P.orderId))
    .where(eq(R.state, 'unknown'))
    .orderBy(asc(R.seenAt))
    .limit(200)
  return rows.map(({ r, code }) => ({ id: r.id, amount: amountText(r.units), from: r.sender, txHash: r.txHash, at: r.seenAt.toISOString(), /** an order whose buyer once named this transfer */ code }))
}

/** With an order's code the money goes back to its buyer. Without one it was no buyer's money, and it is the marketplace's. */
export async function decideStray(id: string, code: string | null) {
  let paymentId: string | null = null
  if (code) {
    const [p] = await db.select({ id: P.id }).from(P).innerJoin(O, eq(O.id, P.orderId)).where(eq(O.code, code))
    if (!p) fail(404, 'No order with a USDT payment has this code')
    paymentId = p.id
  }
  const [done] = await db.update(R).set({ state: code ? 'extra' : 'ours', paymentId }).where(and(eq(R.id, id), eq(R.state, 'unknown'))).returning({ id: R.id })
  if (!done) fail(409, 'This was already decided')
  await recordPayouts()
}

/** Everything that needs an eye on the Payments page: what came in, newest first. */
export async function recentPayments() {
  const rows = await db
    .select({ p: P, code: O.code, total: O.total, buyer: schema.users.username })
    .from(P)
    .innerJoin(O, eq(O.id, P.orderId))
    .innerJoin(schema.users, eq(schema.users.id, O.buyerId))
    .where(or(ne(P.state, 'waiting'), and(isNull(P.txHash), isNotNull(P.claim))))
    .orderBy(sql`${P.state} = 'review' desc`, sql`${P.doneAt} desc nulls first`, asc(P.id))
    .limit(200)
  return rows.map(({ p, ...r }) => ({
    id: p.id,
    code: r.code,
    buyer: r.buyer,
    inr: r.total,
    state: p.state,
    amount: amountText(p.units),
    received: p.received === null ? null : amountText(p.received),
    txHash: p.txHash ?? p.claim,
    at: (p.doneAt ?? p.claimedAt ?? p.createdAt).toISOString(),
  }))
}
