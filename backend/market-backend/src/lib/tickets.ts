import { and, desc, eq, ne, or, sql, type SQL } from 'drizzle-orm'
import { db, schema } from '../db/client.js'
import { rowsOf } from '../db/raw.js'
import { emailsOf } from './accounts.js'
import { pickAgentName } from './agent-names.js'
import { fail } from './http.js'

/*
 * Approvals are support tickets. Every listing and category a seller sends in gets one with its own ID in
 * the admins' queue. The seller sees it, next to their other chats with support, only once an admin opens it
 * to them by writing something. The admin's decision closes it; sending the same
 * thing in again later opens a new one that points back to the last. Store applications have their own
 * chat (lib/store-review), because that one goes on for the life of the store.
 */
const { supportThreads: T, supportMessages: M, products: P, categoryRequests: R } = schema
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
export type Thread = typeof T.$inferSelect
export type Who = Pick<Thread, 'userId' | 'guestKey'>
type Kind = Exclude<Thread['kind'], 'support'>

/** Pages that watch chats: "staff", an account id or a guest's key. They only hear that something changed. */
export const listeners = new Map<string, Set<() => void>>()
export const channel = (w: Who) => w.userId ?? w.guestKey!
export function changed(thread: Who | undefined) {
  if (thread) for (const key of ['staff', channel(thread)]) listeners.get(key)?.forEach((fn) => fn())
}

/** What a new ticket needs from outside its transaction. */
export async function ticketFor(userId: string) {
  const [mail, agentName] = await Promise.all([emailsOf([userId]), pickAgentName({ userId, guestKey: null })])
  return { userId, contactEmail: mail.email(userId) ?? '', agentName }
}

/** Puts the seller's words into the open ticket about this thing, or opens a new ticket with them. */
export async function sendTicket(tx: Tx, from: Awaited<ReturnType<typeof ticketFor>>, kind: Kind, refId: string, subject: string, body: string) {
  const mine = and(eq(T.kind, kind), eq(T.refId, refId))
  const now = new Date()
  let [t] = await tx
    .update(T)
    .set({ subject: subject.slice(0, 120), status: 'pending', adminUnread: sql`${T.adminUnread} + 1`, lastAt: now })
    .where(and(mine, ne(T.status, 'closed')))
    .returning()
  if (!t) {
    const [last] = await tx.select({ id: T.id }).from(T).where(mine).orderBy(desc(T.createdAt)).limit(1)
    ;[t] = await tx
      .insert(T)
      .values({ ...from, kind, refId, subject: subject.slice(0, 120), previousId: last?.id, status: 'pending', shared: false, adminUnread: 1, lastAt: now })
      .returning()
  }
  await tx.insert(M).values({ threadId: t.id, body, authorId: from.userId })
  return t
}

/** Closes the ticket about this thing, if one is open. The reason may be empty. */
export async function closeTicket(tx: Tx, kind: Kind, refId: string, outcome: Thread['outcome'], reason: string) {
  const [t] = await tx
    .update(T)
    .set({ status: 'closed', outcome, closeReason: reason, closedAt: new Date(), adminUnread: 0, userUnread: outcome ? 1 : 0 })
    .where(and(eq(T.kind, kind), eq(T.refId, refId), ne(T.status, 'closed')))
    .returning()
  return t
}

/** This thing still waits for an admin's yes or no. */
const waits = {
  listing: sql`exists (select 1 from products p where p.id = support_threads.ref_id and p.review_state = 'pending' and p.status = 'draft' and not p.retired)`,
  category: sql`exists (select 1 from category_requests r where r.id = support_threads.ref_id and r.status = 'pending')`,
}
export const undecided = or(and(eq(T.kind, 'listing'), waits.listing), and(eq(T.kind, 'category'), waits.category)) as SQL<boolean>

/** An admin opens a closed ticket again. Something that was declined goes back to waiting for a decision. */
export async function reopenTicket(tx: Tx, id: string, adminId: string, reason: string) {
  const [t] = await tx.select().from(T).where(and(eq(T.id, id), eq(T.status, 'closed'))).for('update')
  if (!t) fail(409, 'This chat has already changed or expired.')
  if (t.refId) {
    const [newer] = await tx.select({ id: T.id }).from(T).where(and(eq(T.kind, t.kind), eq(T.refId, t.refId), ne(T.status, 'closed')))
    if (newer) fail(409, `There is a newer open ticket about this: ID ${newer.id.slice(0, 8).toUpperCase()}`)
  }
  let again = false
  if (t.refId && t.outcome === 'declined') {
    const back =
      t.kind === 'listing'
        ? tx.update(P).set({ reviewState: 'pending', reviewVersion: sql`${P.reviewVersion} + 1` }).where(and(eq(P.id, t.refId), eq(P.reviewState, 'changes'), eq(P.status, 'draft'), eq(P.retired, false))).returning({ id: P.id })
        : tx.update(R).set({ status: 'pending', note: '', reviewedAt: null }).where(and(eq(R.id, t.refId), eq(R.status, 'declined'))).returning({ id: R.id })
    again = (await back).length > 0
  }
  const [open] = await tx
    .update(T)
    .set({ status: again ? 'pending' : 'open', outcome: '', closeReason: '', closedAt: null, adminUnread: 0, userUnread: sql`${T.userUnread} + 1`, lastAt: new Date(), ...(reason && { shared: true }) })
    .where(eq(T.id, id))
    .returning()
  if (reason) await tx.insert(M).values({ threadId: id, body: reason, authorId: adminId, fromAdmin: true, agentName: t.agentName })
  return open
}

/** A store goes away: nothing is left to decide about what it sent in. */
export async function closeStoreTickets(tx: Tx, storeId: string) {
  await tx.execute(sql`update support_threads set status = 'closed', closed_at = now(), close_reason = 'The store was closed.', admin_unread = 0
    where status <> 'closed' and kind <> 'support' and ref_id in (select id from products where store_id = ${storeId} union all select id from category_requests where store_id = ${storeId})`)
}

export type TicketInfo = { id: string; status: Thread['status']; outcome: Thread['outcome']; closeReason: string }
/** The latest ticket about each of these. */
export async function latestTickets(kind: Kind, refs: string[]) {
  if (!refs.length) return new Map<string, TicketInfo>()
  const rows = rowsOf<TicketInfo & { ref: string }>(
    await db.execute(sql`select distinct on (ref_id) ref_id as ref, id, status, outcome, close_reason as "closeReason" from support_threads
      where kind = ${kind} and ref_id in (${sql.join(refs.map((r) => sql`${r}`), sql`,`)}) order by ref_id, created_at desc`),
  )
  return new Map(rows.map(({ ref, ...t }) => [ref, t]))
}
