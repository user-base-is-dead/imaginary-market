import { deliveries, fulfill } from './delivery-units.js'
import { randomBytes } from 'node:crypto'
import type { EscrowState } from '../db/schema.js'
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, lt, or, sql } from 'drizzle-orm'
import { db, schema } from '../db/client.js'
import { getCursor } from './chain-cursor.js'
import { itemFeedback } from './feedback.js'
import { itemPayouts, recordPayouts } from './payouts.js'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

const { payments: PAY, orders: O, orderItems: OI, variants: V, products: P, stores: S, users: U } = schema

export const UNPAID_TTL_MIN = 30
/** Extra minutes for a transfer sent just before the deadline. */
const CHAIN_GRACE_MIN = 5
/** Pasting transaction after transaction can't keep stock away from others for longer than this. */
const CLAIM_HOLD_MIN = 120
/** How long an order that ran out of time can still be brought back by its money. */
const REVIVE_MS = 24 * 3_600_000
/** Unpaid orders one person may have at a time, because each of them holds stock. */
export const MAX_UNPAID = 5

export const payByOf = (createdAt: Date) => new Date(createdAt.getTime() + UNPAID_TTL_MIN * 60_000)
/** Everyone takes and returns stock in the same order, so two orders never wait for each other. */
export const inStockOrder = <T extends { variantId: string }>(items: T[]) => [...items].sort((a, b) => (a.variantId < b.variantId ? -1 : a.variantId > b.variantId ? 1 : 0))

/** IM-261219-7KQ2XM: date for humans, random tail so codes can't be guessed in sequence. */
export function orderCode(now = new Date()) {
  const d = now.toISOString().slice(2, 10).replace(/-/g, '')
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const tail = [...randomBytes(6)].map((b) => alphabet[b % alphabet.length]).join('')
  return `IM-${d}-${tail}`
}

export async function orderView(orderIds: string[], buyerView = false) {
  if (!orderIds.length) return []
  const [orders, items] = await Promise.all([
    db.select().from(O).where(inArray(O.id, orderIds)).orderBy(desc(O.createdAt)),
    db
      .select({ item: OI, slug: P.slug, image: P.image, category: P.category, storeName: S.name, seller: U.username, sellerGone: U.deletedAt })
      .from(OI)
      .innerJoin(P, eq(P.id, OI.productId))
      .innerJoin(S, eq(S.id, OI.storeId))
      .innerJoin(U, eq(U.id, S.ownerId))
      .where(inArray(OI.orderId, orderIds))
      .orderBy(asc(OI.title)),
  ])
  // as the buyer sees it: what they said about each seller
  const rated = await itemFeedback(items.map((r) => ({ ...r.item, gone: Boolean(r.sellerGone) })), 'seller')
  const units = await deliveries(buyerView ? items.filter(r=>r.item.status === 'delivered').map(r=>r.item.id) : [])
  const refunds = await itemPayouts(items.map((r) => r.item.id), 'refund')
  return orders.map((o) => ({
    code: o.code,
    status: o.status,
    total: o.total,
    mode: o.mode,
    checkNote: o.checkNote,
    /** the items alone, before fees */
    subtotal: items.reduce((n, r) => (r.item.orderId === o.id ? n + r.item.price * r.item.qty : n), 0),
    fees: items.reduce((n, r) => (r.item.orderId === o.id ? n + r.item.fee : n), 0),
    escrowFees: items.reduce((n, r) => (r.item.orderId === o.id ? n + r.item.escrowFee : n), 0),
    createdAt: o.createdAt.toISOString(),
    paidAt: o.paidAt?.toISOString() ?? null,
    payBy: o.status === 'pending_payment' ? payByOf(o.createdAt).toISOString() : null,
    items: items
      .filter((r) => r.item.orderId === o.id)
      .map(({ item, slug, image, category, storeName, seller, sellerGone }) => ({
        id: item.id,
        slug,
        image,
        category,
        title: item.title,
        variantLabel: item.variantLabel,
        price: item.price,
        mrp: item.mrp,
        qty: item.qty,
        playerId: item.playerId,
        status: item.status,
        store: storeName,
        seller: sellerGone ? null : seller,
        feedback: rated.get(item.id)!,
        // the code or handover note is shown only once the seller has delivered
        deliveryNote: item.status === 'delivered' ? units.get(item.id)?.join('\n\n') ?? item.deliveryNote : null,
        deliveredAt: item.deliveredAt?.toISOString() ?? null,
        escrow: item.escrow,
        releaseAt: item.releaseAt?.toISOString() ?? null,
        disputeReason: item.disputeReason,
        settleNote: item.settleNote,
        payout: refunds.get(item.id) ?? null,
      })),
  }))
}

/** Cancels an unpaid order and puts its stock back. Returns false if it was no longer unpaid. */
export async function cancelUnpaid(orderId: string, on: Tx | typeof db = db, expired = false) {
  return on.transaction(async (tx) => {
    const [o] = await tx
      .update(O)
      .set({ status: 'cancelled', expired })
      .where(and(eq(O.id, orderId), eq(O.status, 'pending_payment')))
      .returning({ id: O.id })
    if (!o) return false
    const items = await tx.update(OI).set({ status: 'cancelled' }).where(eq(OI.orderId, orderId)).returning({ variantId: OI.variantId, qty: OI.qty })
    for (const it of inStockOrder(items)) await tx.update(V).set({ stock: sql`${V.stock} + ${it.qty}` }).where(eq(V.id, it.variantId))
    return true
  })
}

export async function expireUnpaid() {
  const cutoff = new Date(Date.now() - UNPAID_TTL_MIN * 60_000)
  // While the chain can't be read, a payment may be there without us knowing, so its order keeps its stock.
  const { at: readUntil } = await getCursor()
  const graceCutoff = Math.min(Date.now(), readUntil) - (UNPAID_TTL_MIN + CHAIN_GRACE_MIN) * 60_000
  const claimCutoff = new Date(Date.now() - CLAIM_HOLD_MIN * 60_000)
  const stale = (
    await db
      .select({ id: O.id, createdAt: O.createdAt, pay: PAY.id })
      .from(O)
      .leftJoin(PAY, eq(PAY.orderId, O.id))
      // not while its money is being looked at
      .where(and(eq(O.status, 'pending_payment'), lt(O.createdAt, cutoff), sql`not coalesce(${or(eq(PAY.state, 'review'), and(isNotNull(PAY.claim), gt(O.createdAt, claimCutoff)))}, false)`))
  ).filter((o) => !o.pay || o.createdAt.getTime() < graceCutoff)
  for (const o of stale) await cancelUnpaid(o.id, db, true)
}

class CannotRevive extends Error {}

/**
 * The money came after time ran out. If everything is still there at the same price or less, the order stands as if it
 * had been in time; one item missing, and nothing changes. An order a person cancelled stays cancelled.
 */
async function revive(orderId: string, on: Tx) {
  try {
    return await on.transaction(async (tx) => {
      const [o] = await tx
        .update(O)
        .set({ status: 'pending_payment', expired: false })
        .where(and(eq(O.id, orderId), eq(O.status, 'cancelled'), eq(O.expired, true), gt(O.createdAt, new Date(Date.now() - REVIVE_MS))))
        .returning({ id: O.id })
      if (!o) return false
      // the lock keeps the stores from being deleted meanwhile
      const items = await tx
        .select({ variantId: OI.variantId, qty: OI.qty, price: OI.price, now: V.price, archived: V.archived, product: P.status, store: S.status })
        .from(OI)
        .innerJoin(V, eq(V.id, OI.variantId))
        .innerJoin(P, eq(P.id, OI.productId))
        .innerJoin(S, eq(S.id, OI.storeId))
        .where(eq(OI.orderId, orderId))
        .for('share', { of: S })
      for (const it of inStockOrder(items)) {
        if (it.archived || it.now > it.price || it.product !== 'active' || it.store !== 'approved') throw new CannotRevive()
        const [left] = await tx.update(V).set({ stock: sql`${V.stock} - ${it.qty}` }).where(and(eq(V.id, it.variantId), gte(V.stock, it.qty))).returning({ id: V.id })
        if (!left) throw new CannotRevive()
      }
      await tx.update(OI).set({ status: 'pending' }).where(eq(OI.orderId, orderId))
      return true
    })
  } catch (e) {
    if (e instanceof CannotRevive) return false
    throw e
  }
}

/** Money for an order arrived: it is paid, also a little late if that is still possible. False: the money has to go back. */
export async function payOrder(orderId: string, paymentRef: string, tx: Tx) {
  return (await markPaid(orderId, paymentRef, tx)) || ((await revive(orderId, tx)) && (await markPaid(orderId, paymentRef, tx)))
}

/** Marks an order paid: items move to the sellers' queues and sales counts go up. */
export async function markPaid(orderId: string, paymentRef: string, on: Tx | typeof db = db) {
  return on.transaction(async (tx) => {
    const [o] = await tx
      .update(O)
      .set({ status: 'paid', paidAt: new Date(), paymentRef })
      .where(and(eq(O.id, orderId), eq(O.status, 'pending_payment')))
      .returning({ id: O.id, mode: O.mode })
    if (!o) return false
    const items = await tx.update(OI).set({ status: 'to_deliver', escrow: o.mode === 'escrow' ? 'held' : null }).where(eq(OI.orderId, orderId)).returning({ id: OI.id, variantId: OI.variantId, productId: OI.productId, qty: OI.qty })
    for (const it of inStockOrder(items)) await fulfill(tx, it)
    for (const it of items.sort((a, b) => (a.productId < b.productId ? -1 : 1))) await tx.update(P).set({ soldCount: sql`${P.soldCount} + ${it.qty}` }).where(eq(P.id, it.productId))
    return true
  })
}

/* -------------------------------- Escrow --------------------------------- */
/*
 * held -> released (the buyer confirms, time runs out after delivery, or an admin decides)
 *      -> disputed (the buyer reports a problem) -> released | refunded (an admin decides)
 * These are records. What has to be sent out is listed by lib/payouts.ts, and an admin sends it.
 */

/** Moves one item's money from one of the given states. Returns false if it was not in any of them. */
export async function settle(itemId: string, from: EscrowState[], to: 'released' | 'refunded', note: string | null) {
  const done = await db.transaction(async (tx) => {
    const [item] = await tx
      .update(OI)
      .set({ escrow: to, settleNote: note, settledAt: new Date(), releaseAt: null })
      .where(and(eq(OI.id, itemId), inArray(OI.escrow, from)))
      .returning()
    if (!item) return false
    if (to === 'refunded') {
      await tx.update(P).set({ soldCount: sql`greatest(0, ${P.soldCount} - ${item.qty})` }).where(eq(P.id, item.productId))
      // Never handed over: the unit goes back on sale.
      if (item.status === 'to_deliver') {
        await tx.update(OI).set({ status: 'cancelled' }).where(eq(OI.id, item.id))
        await tx.update(V).set({ stock: sql`${V.stock} + ${item.qty}` }).where(eq(V.id, item.variantId))
      }
    }
    return true
  })
  if (done) await recordPayouts()
  return done
}

/**
 * Paid, but some or all of it can't be delivered: that much goes back to the buyer, fees included. The rest of the item
 * stays to be delivered. The units don't go back on sale, because they weren't there. Returns why not, or null when done.
 */
export async function refundUndelivered(itemId: string, p: { qty: number; /** the quantity the person was looking at, so a second press changes nothing */ of: number; note: string; storeId?: string }): Promise<string | null> {
  const problem = await db.transaction(async (tx) => {
    const [item] = await tx
      .select()
      .from(OI)
      .where(and(eq(OI.id, itemId), p.storeId ? eq(OI.storeId, p.storeId) : undefined))
      .for('update')
    if (!item || item.status !== 'to_deliver') return 'This item is not waiting for delivery'
    if (item.qty !== p.of || p.qty > item.qty) return 'This order changed meanwhile. Load the page again.'
    const gone = { status: 'cancelled', escrow: 'refunded', settleNote: p.note, settledAt: new Date(), releaseAt: null } as const
    if (p.qty === item.qty) await tx.update(OI).set(gone).where(eq(OI.id, item.id))
    else {
      if (item.escrow === 'disputed') return 'The buyer reported a problem, so only the whole item can be refunded'
      // The item becomes two: what will be delivered, and what goes back. Together they are still exactly what was paid.
      const fee = Math.round((item.fee * p.qty) / item.qty)
      const escrowFee = Math.round((item.escrowFee * p.qty) / item.qty)
      await tx.update(OI).set({ qty: item.qty - p.qty, fee: item.fee - fee, escrowFee: item.escrowFee - escrowFee }).where(eq(OI.id, item.id))
      const { id: _, ...copy } = item
      await tx.insert(OI).values({ ...copy, qty: p.qty, fee, escrowFee, ...gone })
    }
    await tx.update(P).set({ soldCount: sql`greatest(0, ${P.soldCount} - ${p.qty})` }).where(eq(P.id, item.productId))
    return null
  })
  if (!problem) await recordPayouts()
  return problem
}

/** Pays sellers whose buyers neither confirmed nor complained in time. */
export async function releaseDue() {
  await db
    .update(OI)
    .set({ escrow: 'released', settledAt: new Date(), settleNote: null, releaseAt: null })
    .where(and(eq(OI.escrow, 'held'), eq(OI.status, 'delivered'), lt(OI.releaseAt, new Date())))
  await recordPayouts()
}
