import { and, desc, eq, inArray, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { db, schema } from '../db/client.js'
import type { EscrowState, ItemStatus } from '../db/schema.js'

const { feedback: F, orderItems: OI, orders: O, stores: S, users: U } = schema

export type FeedbackSide = 'seller' | 'buyer'
type Deal = { status: ItemStatus; escrow: EscrowState | null }

/** A finished deal: delivered, and any escrow released. */
export const finished = sql`(${OI.status} = 'delivered' and (${OI.escrow} is null or ${OI.escrow} = 'released'))`
export const isFinished = (i: Deal) => i.status === 'delivered' && (i.escrow === null || i.escrow === 'released')

/** Finished or refunded. Never while held, disputed or undelivered, so no one can be pressured with a rating. */
export const isRatable = (i: Deal) => isFinished(i) || i.escrow === 'refunded'

/** Likes and dislikes a person has received, per role. */
export async function feedbackTotals(userId: string) {
  const rows = await db
    .select({ side: F.side, positive: F.positive, n: sql<number>`count(*)::int` })
    .from(F)
    .where(eq(F.targetId, userId))
    .groupBy(F.side, F.positive)
  const count = (side: FeedbackSide) => ({
    up: rows.find((r) => r.side === side && r.positive)?.n ?? 0,
    down: rows.find((r) => r.side === side && !r.positive)?.n ?? 0,
  })
  return { seller: count('seller'), buyer: count('buyer') }
}

const author = alias(U, 'author')
const target = alias(U, 'target')

async function entries(where: SQL | undefined, limit: number, offset: number) {
  const rows = await db
    .select({ f: F, title: OI.title, by: author.username, byGone: author.deletedAt, about: target.username, aboutGone: target.deletedAt })
    .from(F)
    .innerJoin(OI, eq(OI.id, F.itemId))
    .innerJoin(author, eq(author.id, F.authorId))
    .innerJoin(target, eq(target.id, F.targetId))
    .where(where)
    .orderBy(desc(F.createdAt), F.id)
    .limit(limit)
    .offset(offset)
  return rows.map((r) => ({
    entry: {
      id: r.f.id,
      side: r.f.side,
      positive: r.f.positive,
      body: r.f.body,
      by: r.byGone ? null : r.by,
      // what someone bought is private: the product shows only on a seller's feedback
      title: r.f.side === 'seller' ? r.title : null,
      createdAt: r.f.createdAt.toISOString(),
    },
    about: r.aboutGone ? null : r.about,
  }))
}

const PAGE = 20

/** One page of what a person received in one role, newest first. */
export async function feedbackPage(userId: string, side: FeedbackSide, page: number) {
  const rows = await entries(and(eq(F.targetId, userId), eq(F.side, side)), PAGE + 1, (page - 1) * PAGE)
  return { feedback: rows.slice(0, PAGE).map((r) => r.entry), more: rows.length > PAGE }
}

/** Everything, for the admin panel. */
export async function adminFeedbackPage(offset: number) {
  const rows = await entries(undefined, 51, offset)
  return { feedback: rows.slice(0, 50).map((r) => ({ ...r.entry, about: r.about })), more: rows.length > 50 }
}

/**
 * canRate and my own rating for many items in one query. `side` is the role being rated;
 * `gone` marks items whose other account was deleted, which can't be rated.
 */
export async function itemFeedback(items: (Deal & { id: string; gone: boolean })[], side: FeedbackSide) {
  const rows = items.length
    ? await db
        .select({ itemId: F.itemId, positive: F.positive, body: F.body })
        .from(F)
        .where(and(inArray(F.itemId, items.map((i) => i.id)), eq(F.side, side)))
    : []
  const mine = new Map(rows.map(({ itemId, ...r }) => [itemId, r]))
  return new Map(items.map((i) => [i.id, { canRate: !i.gone && isRatable(i), mine: mine.get(i.id) ?? null }]))
}

/** My own buying and selling, counted in items with amounts in rupees. */
export async function tradeSummary(userId: string) {
  // paid, and neither finished nor in dispute nor given back
  const open = sql`${O.status} = 'paid' and ${OI.status} <> 'cancelled' and not ${finished} and (${OI.escrow} is null or ${OI.escrow} = 'held' or ${OI.escrow} = 'released')`
  const columns = (amount: SQL) => ({
    count: sql<number>`count(*) filter (where ${finished})::int`,
    amount: sql<number>`coalesce(sum(${amount}) filter (where ${finished}), 0)::float8`,
    open: sql<number>`count(*) filter (where ${open})::int`,
    disputed: sql<number>`count(*) filter (where ${OI.escrow} = 'disputed')::int`,
  })
  const [[bought], [sold], feedback] = await Promise.all([
    db
      .select(columns(sql`${OI.price}::bigint * ${OI.qty} + ${OI.fee} + ${OI.escrowFee}`))
      .from(OI)
      .innerJoin(O, eq(O.id, OI.orderId))
      .where(eq(O.buyerId, userId)),
    db
      .select(columns(sql`${OI.price}::bigint * ${OI.qty} - ${OI.fee} - ${OI.escrowFee}`))
      .from(OI)
      .innerJoin(O, eq(O.id, OI.orderId))
      .innerJoin(S, eq(S.id, OI.storeId))
      .where(eq(S.ownerId, userId)),
    feedbackTotals(userId),
  ])
  return { bought, sold, feedback }
}
