import { and, eq, sql } from 'drizzle-orm'
import type { Context } from 'hono'
import { z } from 'zod'
import { db, schema } from '../db/client.js'
import { limit, requireAdmin, requireVerified } from './auth.js'
import { body, fail, type AppEnv } from './http.js'
import { userChanged } from './chat-server.js'
import { notifyAdminEvents, notifyStoreUser } from './store-events.js'

/** Pending store applications are private between their applicant and staff. */
export async function addReviewMessage(c: Context<AppEnv>, by: 'admin' | 'seller') {
  const person = by === 'seller' ? requireVerified(c) : requireAdmin(c)
  limit('store-review:' + person.id, 30, 60000)
  const id = c.req.param('id')
  if (!id || !z.uuid().safeParse(id).success) fail(404, 'Application not found')
  const { message, version } = await body(
    c,
    z.object({
      message: z.string().trim().min(1).max(1000),
      version: z.number().int().min(0),
    }),
  )
  const S = schema.stores
  const entry = { by, text: message, at: new Date().toISOString() }
  const [sent] = await db
    .update(S)
    .set({ applicationMessages: sql`${S.applicationMessages} || ${JSON.stringify([entry])}::jsonb` })
    .where(
      and(
        eq(S.id, id),
        eq(S.status, 'pending'),
        sql`jsonb_array_length(${S.applicationMessages}) = ${version}`,
        by === 'seller' ? and(eq(S.ownerId, person.id), sql`${S.applicationMessages} -> -1 ->> 'by' = 'admin'`) : undefined,
      ),
    )
    .returning({ id: S.id, ownerId: S.ownerId, name: S.name })
  if (!sent) fail(409, 'The review has changed. Refresh this application and try again.')
  if (by === 'admin') {
    notifyStoreUser(sent.ownerId, { kind: 'question', storeId: sent.id, storeName: sent.name, message })
    void userChanged(sent.ownerId)
  } else {
    notifyAdminEvents({ kind: 'reply', storeId: sent.id, storeName: sent.name, text: message })
  }
  return c.json({ ok: true })
}
