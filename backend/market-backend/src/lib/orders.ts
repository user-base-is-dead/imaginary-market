import { randomBytes } from 'node:crypto'
import type { EscrowState } from '../db/schema.js'
import { and, asc, desc, eq, inArray, isNotNull, lt, or, sql } from 'drizzle-orm'
import { db, schema } from '../db/client.js'
import { itemFeedback } from './feedback.js'
import { itemPayouts, recordPayouts } from './payouts.js'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

const { payments: PAY, orders: O, orderItems: OI, variants: V, products: P, stores: S, users: U } = schema

export const UNPAID_TTL_MIN = 30
/** Extra minutes for a transfer sent just before the deadline. */
const CHAIN_GRACE_MIN = 5

/** IM-261219-7KQ2XM: date for humans, random tail so codes can't be guessed in sequence. */
export function orderCode(now = new Date()) {
  const d = now.toISOString().slice(2, 10).replace(/-/g, '')
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const tail = [...randomBytes(6)].map((b) => alphabet[b % alphabet.length]).join('')
  return `IM-${d}-${tail}`
}

export async function orderView(orderIds: string[]) {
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
    payBy: o.status === 'pending_payment' ? new Date(o.createdAt.getTime() + UNPAID_TTL_MIN * 60_000).toISOString() : null,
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
        deliveryNote: item.status === 'delivered' ? item.deliveryNote : null,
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
export async function cancelUnpaid(orderId: string, on: Tx | typeof db = db) {
  return on.transaction(async (tx) => {
    const [o] = await tx
      .update(O)
      .set({ status: 'cancelled' })
      .where(and(eq(O.id, orderId), eq(O.status, 'pending_payment')))
      .returning({ id: O.id })
    if (!o) return false
    const items = await tx.update(OI).set({ status: 'cancelled' }).where(eq(OI.orderId, orderId)).returning({ variantId: OI.variantId, qty: OI.qty })
    for (const it of items) await tx.update(V).set({ stock: sql`${V.stock} + ${it.qty}` }).where(eq(V.id, it.variantId))
    return true
  })
}

export async function expireUnpaid() {
  const cutoff = new Date(Date.now() - UNPAID_TTL_MIN * 60_000)
  const graceCutoff = cutoff.getTime() - CHAIN_GRACE_MIN * 60_000
  const stale = (
    await db
      .select({ id: O.id, createdAt: O.createdAt, pay: PAY.id })
      .from(O)
      .leftJoin(PAY, eq(PAY.orderId, O.id))
      // not while its money is being looked at
      .where(and(eq(O.status, 'pending_payment'), lt(O.createdAt, cutoff), sql`not coalesce(${or(eq(PAY.state, 'review'), isNotNull(PAY.claim))}, false)`))
  ).filter((o) => !o.pay || o.createdAt.getTime() < graceCutoff)
  for (const o of stale) await cancelUnpaid(o.id)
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
    const items = await tx.update(OI).set({ status: 'to_deliver', escrow: o.mode === 'escrow' ? 'held' : null }).where(eq(OI.orderId, orderId)).returning({ productId: OI.productId, qty: OI.qty })
    for (const it of items) await tx.update(P).set({ soldCount: sql`${P.soldCount} + ${it.qty}` }).where(eq(P.id, it.productId))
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

/** Pays sellers whose buyers neither confirmed nor complained in time. */
export async function releaseDue() {
  await db
    .update(OI)
    .set({ escrow: 'released', settledAt: new Date(), settleNote: null, releaseAt: null })
    .where(and(eq(OI.escrow, 'held'), eq(OI.status, 'delivered'), lt(OI.releaseAt, new Date())))
  await recordPayouts()
}
