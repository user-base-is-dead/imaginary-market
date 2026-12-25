import { randomInt } from 'node:crypto'
import { and, asc, eq, gt, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm'
import { db, schema } from '../db/client.js'
import type { PaymentState } from '../db/schema.js'
import { amountText, blockTime, finalBlock, LOOKBACK, transaction, transfers, USDT, type Transfer } from './bsc.js'
import { fail } from './http.js'
import { cancelUnpaid, markPaid } from './orders.js'
import { checkPayouts, recordPayouts } from './payouts.js'
import { currentRates } from './rate-settings.js'
import { getSetting, setSetting } from './settings.js'
import { checkSends } from './site-wallet.js'

/*
 * Paying with USDT on BNB Smart Chain. The buyer sends an amount that belongs to their order
 * alone straight to the marketplace's wallet; we watch the chain and mark the order paid.
 */
const { payments: P, orders: O } = schema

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

export async function paymentView(p: Payment, total: number) {
  const back = schema.payouts
  const [refund] = p.state === 'late' ? await db.select({ state: back.state, txHash: back.txHash }).from(back).where(and(eq(back.paymentId, p.id), isNull(back.itemId))) : []
  return {
    /** the transfer that sent a canceled order's money back */
    refundTx: refund?.state === 'sent' ? refund.txHash : null,
    state: p.state,
    amount: amountText(p.units),
    address: p.address,
    contract: USDT,
    inr: total,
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
export async function openPayment(order: { id: string; total: number }) {
  const old = await ofOrder(order.id)
  if (old) return old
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

/** The money counts: the order is paid, or it was cancelled meanwhile and all of it goes back. */
async function complete(p: Payment, t: Transfer) {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(P)
      .set({ state: 'paid', txHash: t.hash, sender: t.from, received: t.units, claim: null, note: '', doneAt: new Date() })
      .where(and(eq(P.id, p.id), inArray(P.state, ['waiting', 'review'])))
      .returning()
    if (row && !(await markPaid(row.orderId, `usdt:${t.hash}`, tx))) await tx.update(P).set({ state: 'late' }).where(eq(P.id, row.id))
  })
  await recordPayouts()
}

const exact = (p: Payment, t: Transfer) => t.whole && t.units === p.units && t.to === p.address

/* ----------------------------- Watching the chain ----------------------------- */

let scanned = 0
let quietScan = 0

/** New transfers into our wallet, matched to orders by their amount. */
async function scan() {
  const open = await db
    .select({ p: P, status: O.status })
    .from(P)
    .innerJoin(O, eq(O.id, P.orderId))
    .where(and(inArray(P.state, ['waiting', 'review']), gt(P.createdAt, new Date(Date.now() - DAY))))
  if (!open.length) return
  // Cancelled orders are only watched for money that comes late, once a minute.
  if (!open.some((r) => r.status === 'pending_payment') && Date.now() - quietScan < 60_000) return
  quietScan = Date.now()
  const top = await finalBlock()
  const from = Math.max(scanned + 1, Math.min(...open.map((r) => r.p.fromBlock)) + 1, top - LOOKBACK)
  if (from > top) return
  const seen = await transfers({ from, to: top }, { to: [...new Set(open.map((r) => r.p.address))] })
  for (const t of seen) {
    const hit = open.find((r) => exact(r.p, t))
    if (hit) await complete(hit.p, t)
  }
  scanned = top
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
  const t = tx.ok ? tx.transfers.find((x) => x.to === p.address) : undefined
  if (!t) return void (await drop(p, 'wrong'))
  if ((await blockTime(tx.block)) < p.createdAt.getTime() - 60_000) return void (await drop(p, 'old'))
  // The amount names the order. If it names another one, the money belongs there.
  const [owner] = t.whole ? await db.select().from(P).where(and(eq(P.units, t.units), ne(P.id, p.id))) : []
  if (owner) {
    if (owner.state !== 'paid' && owner.state !== 'late' && exact(owner, t)) await complete(owner, t)
    return void (await drop(p, 'other'))
  }
  if (exact(p, t)) return complete(p, t)
  // Real money, wrong amount: a person decides.
  await db
    .update(P)
    .set({ state: 'review', txHash: t.hash, sender: t.from, received: t.units, claim: null, note: '', doneAt: new Date() })
    .where(and(eq(P.id, p.id), eq(P.state, 'waiting')))
}

/** The buyer says which transaction paid the order. Needed only when we didn't find it by its amount. */
export async function claimPayment(p: Payment, hash: string) {
  if (p.state !== 'waiting') fail(409, 'This payment is already being handled')
  const [used] = await db.select({ id: P.id }).from(P).where(eq(P.txHash, hash))
  if (used) fail(409, 'That transaction was already used for a payment')
  const [row] = await db.update(P).set({ claim: hash, claimedAt: new Date(), note: '' }).where(and(eq(P.id, p.id), eq(P.state, 'waiting'))).returning()
  if (row) await checkClaim(row).catch(() => undefined) // the watcher tries again
}

let running = false
/** One round: buyers' payments, then our own payouts. */
export async function watchChain() {
  if (running) return
  running = true
  try {
    for (const p of await db.select().from(P).where(and(eq(P.state, 'waiting'), isNotNull(P.claim)))) await checkClaim(p)
    await scan()
    await checkPayouts((await getPay()).address)
    await checkSends()
  } finally {
    running = false
  }
}

/* ------------------------------- Admin decisions ------------------------------ */

/** Money that came with the wrong amount: take it, send it back, or say it isn't theirs. */
export async function reviewPayment(id: string, decision: 'accept' | 'refund' | 'dismiss') {
  const [p] = await db.select().from(P).where(and(eq(P.id, id), eq(P.state, 'review')))
  if (!p) fail(409, 'This payment was already decided')
  const from = and(eq(P.id, id), eq(P.state, 'review'))
  if (decision === 'dismiss') {
    await db.update(P).set({ state: 'waiting', txHash: null, sender: null, received: null, doneAt: null, note: 'dismissed' }).where(from)
    return
  }
  await db.transaction(async (tx) => {
    const state: PaymentState = decision === 'accept' && (await markPaid(p.orderId, `usdt:${p.txHash}`, tx)) ? 'paid' : 'late'
    if (state === 'late') await cancelUnpaid(p.orderId, tx)
    const done = await tx.update(P).set({ state, doneAt: new Date() }).where(from).returning({ id: P.id })
    if (!done.length) throw new Error('Payment changed while it was being decided')
  })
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
