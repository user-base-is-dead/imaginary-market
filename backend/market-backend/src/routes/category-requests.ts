import { and, desc, eq, ilike, ne, or, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { db, schema } from '../db/client.js'
import { env } from '../env.js'
import { emailsOf } from '../lib/accounts.js'
import { limit, requireAdmin } from '../lib/auth.js'
import { body, fail, slugify, type AppEnv } from '../lib/http.js'
import { sendStaffMail } from '../lib/mail.js'
import { categoryFields } from './admin-categories.js'
import { changed, startStaffChat } from './live-support.js'

/*
 * Sellers list products only in categories that exist. When one is missing they
 * describe it here, and an admin creates it for the whole shop or says why not.
 */
const { categoryRequests: R, categories: C, stores: S, users: U, supportThreads: T, supportMessages: M } = schema

export const requestInput = z.object({
  name: z.string().trim().min(2, 'Name needs at least 2 characters').max(40),
  reason: z.string().trim().min(40, 'Explain why this category is needed (at least 40 characters)').max(2000),
  sells: z.string().trim().min(30, 'List what you will sell in it (at least 30 characters)').max(2000),
  process: z.string().trim().min(30, 'Explain where it comes from and how you deliver it (at least 30 characters)').max(2000),
  links: z.string().trim().max(500).default(''),
})

const sameName = (name: string) => or(eq(C.id, slugify(name)), ilike(C.name, name.replace(/[\\%_]/g, '\\$&')))

export async function sellerRequests(storeId: string) {
  const rows = await db.select().from(R).where(eq(R.storeId, storeId)).orderBy(desc(R.createdAt)).limit(50)
  return rows.map(({ userId: _u, storeId: _s, ...r }) => r)
}

export async function requestCategory(storeId: string, userId: string, input: z.infer<typeof requestInput>) {
  limit('category-request:' + userId, 10, 3_600_000)
  const [exists] = await db.select({ name: C.name }).from(C).where(sameName(input.name))
  if (exists) fail(409, `“${exists.name}” already exists. You can list products in it right away.`)
  const open = await db.select({ name: R.name }).from(R).where(and(eq(R.storeId, storeId), eq(R.status, 'pending')))
  if (open.some((r) => r.name.toLowerCase() === input.name.toLowerCase())) fail(409, 'You already asked for this category. It is being reviewed.')
  if (open.length >= 5) fail(409, 'You already have 5 requests waiting. Wait for an answer first.')
  await db.insert(R).values({ ...input, storeId, userId })
}

export async function withdrawRequest(storeId: string, id: string) {
  if (!z.uuid().safeParse(id).success) fail(404, 'Request not found')
  const [gone] = await db.delete(R).where(and(eq(R.id, id), eq(R.storeId, storeId), eq(R.status, 'pending'))).returning({ id: R.id })
  if (!gone) fail(409, 'This request was already answered')
}

async function find(id: string) {
  if (!z.uuid().safeParse(id).success) fail(404, 'Request not found')
  const [r] = await db.select().from(R).where(eq(R.id, id))
  if (!r) fail(404, 'Request not found')
  return { r, email: (await emailsOf([r.userId])).email(r.userId) }
}

export const adminCategoryRequests = new Hono<AppEnv>()
  .get('/', async (c) => {
    c.header('Cache-Control', 'no-store')
    const rows = await db
      .select({ r: R, store: S.name, slug: S.slug, verified: S.verified, username: U.username, name: U.name })
      .from(R)
      .innerJoin(S, eq(S.id, R.storeId))
      .innerJoin(U, eq(U.id, R.userId))
      .orderBy(sql`(${R.status} = 'pending') desc`, desc(sql`coalesce(${R.reviewedAt}, ${R.createdAt})`))
      .limit(200)
    const mail = await emailsOf(rows.map(({ r }) => r.userId))
    return c.json({
      smtp: Boolean(env.smtp),
      requests: rows.map(({ r, store, slug, verified, ...owner }) => ({ ...r, store: { name: store, slug, verified }, owner: { ...owner, email: mail.email(r.userId) } })),
    })
  })

  /** Creates the category for the whole shop. The admin can polish the name, text, icon and colour first. */
  .post('/:id/approve', async (c) => {
    const { r } = await find(c.req.param('id'))
    const input = await body(c, categoryFields)
    const id = slugify(input.name)
    await db.transaction(async (tx) => {
      const [mine] = await tx
        .update(R)
        .set({ status: 'approved', categoryId: id, note: '', reviewedAt: new Date() })
        .where(and(eq(R.id, r.id), eq(R.status, 'pending')))
        .returning({ id: R.id })
      if (!mine) fail(409, 'This request was already answered')
      const [taken] = await tx.select({ name: C.name }).from(C).where(sameName(input.name))
      if (taken) fail(409, `“${taken.name}” already exists. Change the name, or decline and point the seller to it.`)
      const [{ next }] = await tx.select({ next: sql<number>`coalesce(max(${C.position}), -1)::int + 1` }).from(C)
      await tx.insert(C).values({ ...input, id, short: input.short || input.name.slice(0, 24), position: next })
    })
    return c.json({ ok: true, id })
  })

  .post('/:id/decline', async (c) => {
    const { note } = await body(c, z.object({ note: z.string().trim().min(5, 'Say why, so the seller knows what to change').max(1000) }))
    const { r } = await find(c.req.param('id'))
    const [done] = await db
      .update(R)
      .set({ status: 'declined', note, reviewedAt: new Date() })
      .where(and(eq(R.id, r.id), eq(R.status, 'pending')))
      .returning({ id: R.id })
    if (!done) fail(409, 'This request was already answered')
    return c.json({ ok: true })
  })

  /** Opens a support chat with the seller about this request, or carries on in the one already open. */
  .post('/:id/chat', async (c) => {
    const admin = requireAdmin(c)
    const { message } = await body(c, z.object({ message: z.string().trim().min(1, 'Type a message').max(2000) }))
    const { r, email } = await find(c.req.param('id'))
    if (r.threadId) {
      const [t] = await db
        .update(T)
        .set({ lastAt: new Date(), status: 'open', userUnread: sql`${T.userUnread} + 1` })
        .where(and(eq(T.id, r.threadId), ne(T.status, 'closed')))
        .returning({ id: T.id, agentName: T.agentName, userId: T.userId, guestKey: T.guestKey })
      if (t) {
        await db.insert(M).values({ threadId: t.id, body: message, authorId: admin.id, fromAdmin: true, agentName: t.agentName })
        changed(t)
        return c.json({ threadId: t.id })
      }
    }
    const threadId = await startStaffChat({ userId: r.userId, adminId: admin.id, email, subject: `Category request: ${r.name}`, message })
    await db.update(R).set({ threadId }).where(eq(R.id, r.id))
    return c.json({ threadId }, 201)
  })

  .post('/:id/mail', async (c) => {
    limit('mail:' + requireAdmin(c).id, 20, 60_000)
    const input = await body(
      c,
      z.object({ subject: z.string().trim().min(1, 'Add a subject').max(200).regex(/^[^\r\n]+$/), text: z.string().trim().min(1, 'Write a message').max(10_000) }),
    )
    if (!env.smtp) fail(503, 'Email is not set up on this server. Use chat instead.')
    const { email } = await find(c.req.param('id'))
    let messageId: string
    try {
      messageId = await sendStaffMail(email, input.subject, input.text)
    } catch {
      fail(503, 'The mail server did not confirm delivery. Check the mailbox before retrying.')
    }
    await db.insert(schema.mailbox).values({ sender: env.smtp.from, recipient: email, subject: input.subject, body: input.text, sent: true, seen: true, messageId })
    return c.json({ ok: true })
  })
