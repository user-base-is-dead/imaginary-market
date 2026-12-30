import { eq, sql } from 'drizzle-orm'
import type { Context } from 'hono'
import { z } from 'zod'
import { db, schema } from '../db/client.js'
import type { StoreEntry, StoreStatus } from '../db/schema.js'
import { adminAction } from './admin-action.js'
import { limit, requireAdmin, requireVerified } from './auth.js'
import { body, fail, type AppEnv } from './http.js'
import { userChanged } from './chat-server.js'
import { notifyAdminEvents, notifyStoreUser } from './store-events.js'

/*
 * Every store has one private chat between its owner and the admins. It starts with the
 * application and goes on for the life of the store: questions, decisions, suspensions
 * and appeals all end up in the same history.
 */

const S = schema.stores
const LOG = S.applicationMessages
/** How many messages a seller can send before an admin has to answer. */
const IN_A_ROW = 5

const add = (entry: Omit<StoreEntry, 'at'>) => sql`${LOG} || ${JSON.stringify([{ ...entry, at: new Date().toISOString() }])}::jsonb`
/** Something that happened to the store, written into its chat. */
export const storeEvent = (kind: 'approved' | 'rejected' | 'suspended' | 'reopened' | 'answered' | 'again', text = '') => add({ by: 'event', kind, text })
export const sellerEntry = (text: string) => add({ by: 'seller', text })

/** The seller wrote last. Messages from before the store was approved were settled by that approval. */
export const chatWaits = sql<boolean>`(${S.status} <> 'closed' and coalesce(${LOG} -> -1 ->> 'by' = 'seller', false)
  and (${S.status} = 'pending' or (${LOG} -> -1 ->> 'at')::timestamptz > coalesce(${S.reviewedAt}, '-infinity'::timestamptz)))`

/** The seller asked to have the suspension looked at again, and nobody has decided yet. */
export const appealOpen = (store: { status: StoreStatus; applicationMessages: StoreEntry[] }) =>
  store.status === 'suspended' && store.applicationMessages.findLast((m) => ['appeal', 'kept', 'suspended', 'reopened'].includes(m.kind ?? ''))?.kind === 'appeal'
export const appealWaits = sql<boolean>`(${S.status} = 'suspended' and coalesce((
  select e.entry ->> 'kind' from jsonb_array_elements(${LOG}) with ordinality as e(entry, n)
  where e.entry ->> 'kind' in ('appeal', 'kept', 'suspended', 'reopened') order by e.n desc limit 1) = 'appeal', false))`

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
async function locked(tx: Tx, id: string | undefined) {
  if (!id || !z.uuid().safeParse(id).success) fail(404, 'Store not found')
  const [store] = await tx
    .select({ id: S.id, ownerId: S.ownerId, name: S.name, status: S.status, applicationMessages: LOG })
    .from(S)
    .where(eq(S.id, id))
    .for('update')
  if (!store || store.status === 'closed') fail(404, 'Store not found')
  return store
}

/** `version` is how many entries the writer had seen. While an application is open, both sides decide on the same state. */
const message = z.object({ message: z.string().trim().min(1).max(1000), version: z.number().int().min(0).optional() })
const sameVersion = (store: { status: StoreStatus; applicationMessages: StoreEntry[] }, version?: number) => {
  if (store.status === 'pending' && version !== store.applicationMessages.length) fail(409, 'The review has changed. Refresh this application and try again.')
}

/** An admin writes to the seller. `keep` answers an appeal: the store stays suspended. */
export async function adminWrites(c: Context<AppEnv>) {
  const admin = requireAdmin(c)
  limit('store-review:' + admin.id, 30, 60000)
  const input = await body(c, message.extend({ keep: z.boolean().default(false) }))
  const store = await adminAction(admin.id, async (tx) => {
    const store = await locked(tx, c.req.param('id'))
    sameVersion(store, input.version)
    if (store.status === 'rejected') fail(409, 'This application was turned down. The seller can change it and send it again.')
    if (input.keep && !appealOpen(store)) fail(409, 'This appeal is already decided')
    await tx.update(S).set({ applicationMessages: add({ by: 'admin', text: input.message, ...(input.keep && { kind: 'kept' as const }) }) }).where(eq(S.id, store.id))
    return store
  })
  notifyStoreUser(store.ownerId, { kind: 'question', storeId: store.id, storeName: store.name, message: input.message })
  void userChanged(store.ownerId)
  return c.json({ ok: true })
}

/** The seller writes to the admins. The first message about a suspension is the appeal. */
export async function sellerWrites(c: Context<AppEnv>) {
  const user = requireVerified(c)
  limit('store-review:' + user.id, 30, 60000)
  const input = await body(c, message)
  const { store, appeal } = await db.transaction(async (tx) => {
    const store = await locked(tx, c.req.param('id'))
    if (store.ownerId !== user.id) fail(404, 'Store not found')
    sameVersion(store, input.version)
    const log = store.applicationMessages
    if (store.status === 'rejected') fail(409, 'Change your application and send it again')
    if (store.status === 'pending' && log.at(-1)?.by !== 'admin') fail(409, 'We are still checking your application. You can write here when we ask you something.')
    if (log.length >= IN_A_ROW && log.slice(-IN_A_ROW).every((m) => m.by === 'seller')) fail(409, 'Wait for an answer before you write again')
    const appeal = store.status === 'suspended' && !appealOpen(store)
    await tx.update(S).set({ applicationMessages: add({ by: 'seller', text: input.message, ...(appeal && { kind: 'appeal' as const }) }) }).where(eq(S.id, store.id))
    return { store, appeal }
  })
  notifyAdminEvents({ kind: store.status === 'pending' ? 'reply' : appeal ? 'appeal' : 'message', storeId: store.id, storeName: store.name, text: input.message })
  return c.json({ ok: true })
}

/** Nothing to answer: takes the chat off the waiting list without writing to the seller. */
export async function markAnswered(c: Context<AppEnv>) {
  await adminAction(requireAdmin(c).id, async (tx) => {
    const store = await locked(tx, c.req.param('id'))
    if (store.status === 'pending' || appealOpen(store)) fail(409, 'This one needs a decision')
    if (store.applicationMessages.at(-1)?.by !== 'seller') fail(409, 'This chat is already answered')
    await tx.update(S).set({ applicationMessages: storeEvent('answered') }).where(eq(S.id, store.id))
  })
  return c.json({ ok: true })
}
