import { createHash, randomBytes } from 'node:crypto'
import { clientIp } from '../lib/geo.js'
import { and, asc, desc, eq, gt, ilike, lt, lte, ne, or, sql } from 'drizzle-orm'
import { Hono, type Context } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import { streamSSE } from 'hono/streaming'
import { z } from 'zod'
import { db, schema } from '../db/client.js'
import { emailsOf } from '../lib/accounts.js'
import { env } from '../env.js'
import { adminAction } from '../lib/admin-action.js'
import { limit, requireAdmin } from '../lib/auth.js'
import { namesLike, withTags } from '../lib/handles.js'
import { body, fail, type AppEnv } from '../lib/http.js'
import { chatPhoto, photoOf, readMessage, uploadLimit } from '../lib/uploads.js'
import { pickAgentName } from '../lib/agent-names.js'
import { channel, changed, listeners, reopenTicket, undecided, type Thread, type Who } from '../lib/tickets.js'
import { getSupport, saveSupport } from '../lib/market-settings.js'
import { supportChanged } from '../lib/support-live.js'
import { supportSchema, supportStatus } from '../lib/support-hours.js'

const { supportThreads: T, supportMessages: M, users: U } = schema
const GUEST = 'im_guest'
const text = z.string().trim().min(1, 'Type a message').max(2000, 'That message is too long')
const CLOSED = 'This chat is closed. Start a new chat, or wait for support to reopen it.'
const idleMs = 7 * 86400000
const cutoff = () => new Date(Date.now() - idleMs)
/** Only questions close by themselves when nobody writes. Something to approve waits until it is decided. */
const fresh = () => or(ne(T.kind, 'support'), gt(T.lastAt, cutoff()))

function who(c: Context<AppEnv>, create = false): Who | null {
  const user = c.get('user')
  if (user) return { userId: user.id, guestKey: null }
  let token = getCookie(c, GUEST)
  if (!token || !/^[\w-]{32}$/.test(token)) {
    if (!create) return null
    token = randomBytes(24).toString('base64url')
    setCookie(c, GUEST, token, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: env.production,
      path: '/api/support',
      maxAge: 60 * 60 * 24 * 30,
    })
  }
  return { userId: null, guestKey: createHash('sha256').update(token).digest('hex') }
}
const owns = (w: Who) => and(w.userId ? eq(T.userId, w.userId) : eq(T.guestKey, w.guestKey!), T.shared)!

// The stream carries only invalidations. Each subsequent read rechecks permissions.
// Normal periodic reads also cover events from a different API instance.
function events(c: Context<AppEnv>, key: string) {
  c.header('X-Accel-Buffering', 'no')
  c.header('Cache-Control', 'private, no-store')
  return streamSSE(
    c,
    (stream) =>
      new Promise<void>((resolve) => {
        const set = listeners.get(key) ?? new Set<() => void>()
        listeners.set(key, set)
        const emit = () => {
          void stream.writeSSE({ data: 'changed' })
        }
        set.add(emit)
        void stream.write(': connected\n\n')
        const keepAlive = setInterval(() => void stream.write(': ping\n\n'), 20000)
        const close = () => {
          clearInterval(keepAlive)
          clearTimeout(timeout)
          set.delete(emit)
          if (!set.size) listeners.delete(key)
          resolve()
        }
        const timeout = setTimeout(close, 300000)
        stream.onAbort(close)
      }),
  )
}

export async function expireSupport(id?: string) {
  const stale = await db
    .update(T)
    .set({
      status: 'closed',
      closeReason: 'This chat closed after 7 days of inactivity.',
      closedAt: new Date(),
      adminUnread: 0,
      userUnread: 1,
    })
    .where(and(id ? eq(T.id, id) : undefined, eq(T.kind, 'support'), ne(T.status, 'closed'), lte(T.lastAt, cutoff())))
    .returning({ userId: T.userId, guestKey: T.guestKey })
  stale.forEach(changed)
}

async function getThread(condition: ReturnType<typeof eq>) {
  const [t] = await db
    .select()
    .from(T)
    .where(condition)
    .orderBy(sql`(${T.status} <> 'closed') desc`, desc(T.lastAt), desc(T.createdAt))
    .limit(1)
  if (t && t.kind === 'support' && t.status !== 'closed' && t.lastAt <= cutoff()) {
    await expireSupport(t.id)
    const [refreshed] = await db.select().from(T).where(eq(T.id, t.id))
    return refreshed
  }
  return t
}

function uuid(id: string) {
  if (!z.uuid().safeParse(id).success) fail(404, 'Chat not found')
  return id
}

function info(t: Thread) {
  return {
    id: t.id,
    subject: t.subject,
    kind: t.kind,
    refId: t.refId,
    outcome: t.outcome,
    status: t.status,
    previousId: t.previousId,
    closeReason: t.closeReason,
    expiresAt: t.status === 'closed' || t.kind !== 'support' ? null : new Date(t.lastAt.getTime() + idleMs),
    unread: t.userUnread,
    lastAt: t.lastAt,
    closedAt: t.closedAt,
    createdAt: t.createdAt,
  }
}
const cursor = (s?: string) => {
  const value = Number(s)
  return Number.isInteger(value) && value > 0 && value <= 2147483647 ? value : 0
}

async function read(c: Context<AppEnv>, t: Thread, staff: boolean) {
  const after = c.req.query('thread') === t.id ? cursor(c.req.query('after')) : 0
  const before = cursor(c.req.query('before'))
  const rows = await db
    .select({ id: M.id, fromAdmin: M.fromAdmin, body: M.body, createdAt: M.createdAt, author: U.name, agentName: M.agentName, photo: M.photo, photoUntil: M.photoUntil })
    .from(M)
    .leftJoin(U, eq(U.id, M.authorId))
    .where(and(eq(M.threadId, t.id), before ? lt(M.id, before) : after ? gt(M.id, after) : undefined))
    .orderBy(after ? asc(M.id) : desc(M.id))
    .limit(61)
  const more = rows.length > 60
  if (more) rows.pop()
  if (!after) rows.reverse()
  // Shoppers see the name the reply was sent under. Older replies have none and show the admin's first name.
  const messages = rows.map(({ agentName, photo, photoUntil, ...m }) => ({ ...m, image: photoOf({ photo, photoUntil }), author: m.fromAdmin ? agentName || (m.author?.split(/\s+/)[0] ?? 'Support') : null }))
  if (!before && (staff ? t.adminUnread : t.userUnread) && !(staff && t.status === 'pending' && t.kind === 'support')) {
    await db
      .update(T)
      .set(staff ? { adminUnread: 0 } : { userUnread: 0 })
      .where(and(eq(T.id, t.id), eq(staff ? T.adminUnread : T.userUnread, staff ? t.adminUnread : t.userUnread)))
  }
  return c.json({ thread: { ...info(t), ...(staff && { agentName: t.agentName, shared: t.shared }) }, messages: await withTags(messages), more })
}

async function reply(c: Context<AppEnv>, staff: boolean) {
  const input = await readMessage(c, 2000, { threadId: z.uuid().optional() })
  const owner = staff ? null : who(c)
  if (!staff && !owner) fail(404, 'Chat not found')
  const actor = staff ? requireAdmin(c).id : owner!.userId
  const id = uuid(staff ? c.req.param('id')! : (input.threadId ?? ''))
  limit('support-chat:' + (actor ?? owner!.guestKey), 30, 60000)
  let photo = {}
  if (input.picture) {
    // Only for a chat that takes messages, so nobody can fill the storage with pictures for no chat.
    const [open] = await db.select({ id: T.id }).from(T).where(and(eq(T.id, id), owner ? owns(owner) : undefined, ne(T.status, 'closed'), fresh()))
    if (!open) fail(409, CLOSED)
    photo = await chatPhoto(input.picture, actor ?? 'guest:' + clientIp(c), actor)
  }
  const result = await db.transaction(async (tx) => {
    const [t] = await tx
      .update(T)
      .set({
        lastAt: new Date(),
        ...(staff
          ? { adminUnread: 0, userUnread: sql`${T.userUnread}+1`, status: 'open' as const, shared: true }
          : { adminUnread: sql`${T.adminUnread}+1` }),
      })
      // Anything not closed takes messages: a shopper can keep writing while waiting, and a staff reply opens it.
      .where(and(eq(T.id, id), owner ? owns(owner) : undefined, ne(T.status, 'closed'), fresh()))
      .returning()
    if (!t) fail(409, CLOSED)
    const [message] = await tx
      .insert(M)
      .values({ threadId: t.id, body: input.body, authorId: actor, fromAdmin: staff, agentName: staff ? t.agentName : '', ...photo })
      .returning({ id: M.id })
    // Sellers read this in their notifications too, next to the decision itself.
    if (staff && t.kind === 'listing' && t.userId)
      await tx.execute(sql`insert into activity_log(recipient,actor,subject,target,detail,kind) values(${t.userId},${actor},${t.subject},${t.refId},${'Listing review · ' + (input.body || 'Photo')},'action')`)
    return { t, message }
  })
  changed(result.t)
  return c.json(result.message, 201)
}

const agentName = z.string().trim().min(2, 'The name needs at least 2 characters').max(40).regex(/^[^\r\n<>]+$/, 'Use a plain name')

export const supportChat = new Hono<AppEnv>()
  /** Whether support is online and, when the admin shares them, the service hours. */
  .get('/support/status', async (c) => {
    c.header('Cache-Control', 'no-store')
    return c.json(supportStatus(await getSupport()))
  })
  /** People and stores for the list that opens after typing "@". */
  .get('/support/names', async (c) => {
    c.header('Cache-Control', 'private, no-store')
    const q = (c.req.query('q') ?? '').trim().toLowerCase().slice(0, 30)
    return c.json({ names: q ? await namesLike(q) : [] })
  })
  .get('/support/chat/events', (c) => {
    const owner = who(c)
    if (!owner) fail(404, 'Chat not found')
    return events(c, channel(owner))
  })
  /** Every chat of this shopper: open and waiting ones by latest activity, closed ones by when they closed. */
  .get('/support/threads', async (c) => {
    c.header('Cache-Control', 'private, no-store')
    const owner = who(c)
    if (!owner) return c.json({ threads: [] })
    await expireSupport()
    const rows = await db
      .select({
        id: T.id,
        subject: T.subject,
        kind: T.kind,
        outcome: T.outcome,
        status: T.status,
        unread: T.userUnread,
        lastAt: T.lastAt,
        closedAt: T.closedAt,
        createdAt: T.createdAt,
        closeReason: T.closeReason,
        // Written out in full: in a one-table query drizzle leaves column names unqualified.
        last: sql<string>`(select left(m.body, 90) from support_messages m where m.thread_id = support_threads.id order by m.id desc limit 1)`,
      })
      .from(T)
      .where(owns(owner))
      .orderBy(sql`(${T.status} = 'closed')`, sql`coalesce(${T.closedAt}, ${T.lastAt}) desc`)
      .limit(100)
    return c.json({ threads: rows })
  })

  /** Closes one of your own chats; it moves to Closed, where support can reopen it. */
  .post('/support/chat/close', async (c) => {
    const { threadId } = await body(c, z.object({ threadId: z.uuid() }))
    const owner = who(c)
    if (!owner) fail(404, 'Chat not found')
    const [t] = await db
      .update(T)
      .set({ status: 'closed', closedAt: new Date(), closeReason: 'Closed by you.', adminUnread: 0 })
      .where(and(eq(T.id, threadId), owns(owner), eq(T.kind, 'support'), ne(T.status, 'closed')))
      .returning()
    if (!t) fail(409, 'This chat is already closed.')
    changed(t)
    return c.json({ thread: info(t) })
  })

  .get('/support/chat', async (c) => {
    c.header('Cache-Control', 'private, no-store')
    const owner = who(c)
    // A chosen thread (one of your own), or else your latest.
    const picked = z.uuid().safeParse(c.req.query('thread'))
    const t = !owner ? undefined : picked.success ? await getThread(and(eq(T.id, picked.data), owns(owner))!) : await getThread(owns(owner))
    if (!t) return c.json({ thread: null, messages: [], more: false })
    if (c.req.query('summary')) return c.json({ thread: info(t) })
    return read(c, t, false)
  })
  .post('/support/chat/request', async (c) => {
    const input = await body(
      c,
      z.object({
        subject: z.string().trim().min(3).max(120),
        reason: text.min(10),
        contactEmail: z.string().trim().max(254).email(),
        phone: z
          .string()
          .trim()
          .max(32)
          .transform((v) => v.replace(/[ ()-]/g, ''))
          .pipe(z.string().regex(/^\+[1-9]\d{6,14}$/, 'Enter your phone number, starting with + and the country code')),
        previousId: z.union([z.uuid(), z.string().regex(/^[a-f0-9]{8}$/i)]).optional(),
      }),
    )
    const owner = who(c, true)!
    if (!owner.userId) limit('guest-support:' + clientIp(c), 30, 3600000)
    limit('support-request:' + channel(owner), 6, 3600000)
    // Several chats at once, one per problem, up to 5 not yet closed.
    const [{ active }] = await db
      .select({ active: sql<number>`count(*)::int` })
      .from(T)
      .where(and(owns(owner), eq(T.kind, 'support'), ne(T.status, 'closed')))
    if (active >= 5) fail(409, 'You already have 5 open chats. Close one you no longer need first.')
    if (input.previousId) {
      const match = input.previousId.length === 8 ? ilike(sql`${T.id}::text`, input.previousId + '%') : eq(T.id, input.previousId)
      const matches = await db
        .select({ id: T.id })
        .from(T)
        .where(and(match, owns(owner), eq(T.status, 'closed')))
        .limit(2)
      if (matches.length !== 1) fail(422, 'Copy a full closed chat ID from this account or leave it blank.')
      input.previousId = matches[0].id
    }
    const { reason, ...details } = input
    const agent = await pickAgentName(owner)
    const t = await db.transaction(async (tx) => {
      const [thread] = await tx
        .insert(T)
        .values({ ...owner, ...details, agentName: agent, status: 'pending', adminUnread: 1, lastAt: new Date() })
        .returning()
      await tx.insert(M).values({ threadId: thread.id, body: reason, authorId: owner.userId })
      return thread
    })
    changed(t)
    return c.json({ thread: info(t) }, 201)
  })
  .post('/support/chat', uploadLimit, (c) => reply(c, false))

export const adminSupport = new Hono<AppEnv>()
  .get('/events', (c) => events(c, 'staff'))
  .get('/', async (c) => {
    c.header('Cache-Control', 'private, no-store')
    const status = z.enum(['open', 'closed', 'pending']).catch('pending').parse(c.req.query('status'))
    const kind = z.enum(['support', 'listing', 'category']).catch('support').parse(c.req.query('kind'))
    const q = c.req.query('q')?.trim().slice(0, 120)
    const search = '%' + q?.replace(/[\\%_]/g, '\\$&') + '%'
    const offset = cursor(c.req.query('offset'))
    const rows = await db
      .select({
        id: T.id,
        subject: T.subject,
        outcome: T.outcome,
        unread: T.adminUnread,
        lastAt: T.lastAt,
        guestName: T.guestName,
        username: U.username,
        contactEmail: T.contactEmail,
        last: sql<string>`(select left(${M.body}, 120) from ${M} where ${M.threadId} = ${T.id} order by ${M.id} desc limit 1)`,
      })
      .from(T)
      .leftJoin(U, eq(U.id, T.userId))
      .where(
        and(
          eq(T.kind, kind),
          eq(T.status, status),
          q
            ? or(
                ilike(sql`${T.id}::text`, search),
                ilike(T.subject, search),
                ilike(T.contactEmail, search),
                ilike(U.username, search),
              )
            : undefined,
        ),
      )
      // newest first; the Closed list by when each chat closed
      .orderBy(status === 'closed' ? sql`${T.closedAt} desc nulls last` : desc(T.lastAt), desc(T.id))
      .offset(offset)
      .limit(51)
    const [counts] = await db
      .select({
        open: sql<number>`count(*) filter (where ${T.status}='open')::int`,
        pending: sql<number>`count(*) filter (where ${T.status}='pending')::int`,
        closed: sql<number>`count(*) filter (where ${T.status}='closed')::int`,
      })
      .from(T)
      .where(eq(T.kind, kind))
    return c.json({
      counts,
      more: rows.length > 50,
      threads: rows.slice(0, 50).map((r) => ({
        id: r.id,
        subject: r.subject,
        outcome: r.outcome,
        unread: r.unread,
        lastAt: r.lastAt,
        last: r.last,
        who: r.username ? '@' + r.username : r.guestName || r.contactEmail || 'Guest',
      })),
    })
  })
  /** When support shows as online, set by hand or by a daily schedule. */
  .get('/settings', async (c) => {
    c.header('Cache-Control', 'no-store')
    const settings = await getSupport()
    return c.json({ settings, status: supportStatus(settings) })
  })
  .put('/settings', async (c) => {
    const settings = await saveSupport(await body(c, supportSchema))
    supportChanged()
    return c.json({ settings, status: supportStatus(settings) })
  })
  /** The name used in this one chat. Without a name, a fresh one is picked. */
  .post('/:id/agent', async (c) => {
    const { name } = await body(c, z.object({ name: agentName.optional() }))
    const [t] = await db.select().from(T).where(eq(T.id, uuid(c.req.param('id'))))
    if (!t) fail(404, 'Chat not found')
    const next = name ?? (await pickAgentName(t, t.agentName))
    await db.update(T).set({ agentName: next }).where(eq(T.id, t.id))
    return c.json({ agentName: next })
  })
  .get('/:id/contact', async (c) => {
    c.header('Cache-Control', 'private, no-store')
    const [record] = await db
      .select({ phone: T.phone, contactEmail: T.contactEmail, name: U.name, username: U.username, userId: T.userId })
      .from(T)
      .leftJoin(U, eq(U.id, T.userId))
      .where(eq(T.id, uuid(c.req.param('id'))))
    if (!record) fail(404, 'Chat not found')
    const { userId, ...contact } = record
    return c.json({ ...contact, email: userId && (await emailsOf([userId])).email(userId) })
  })
  .get('/:id', async (c) => {
    c.header('Cache-Control', 'private, no-store')
    const t = await getThread(eq(T.id, uuid(c.req.param('id'))))
    if (!t) fail(404, 'Chat not found')
    return read(c, t, true)
  })
  .post('/:id', uploadLimit, (c) => reply(c, true))
  .post('/:id/status', async (c) => {
    const { status, reason } = await body(
      c,
      z.object({ status: z.enum(['open', 'closed']), reason: z.string().trim().max(500).optional() }),
    )
    const id = uuid(c.req.param('id'))
    const now = new Date()
    const t = await adminAction(requireAdmin(c).id, async (tx) => {
      if (status === 'open') {
        // Letting a waiting customer in, or opening a closed chat again.
        const [waiting] = await tx.update(T).set({ status, lastAt: now, adminUnread: 0, userUnread: 1 }).where(and(eq(T.id, id), eq(T.status, 'pending'))).returning()
        return waiting ?? reopenTicket(tx, id, requireAdmin(c).id, reason ?? '')
      }
      const [open] = await tx.select({ undecided: sql<boolean>`coalesce(${undecided}, false)` }).from(T).where(eq(T.id, id))
      if (open?.undecided) fail(409, 'Approve or decline this first. That closes the ticket.')
      const [closed] = await tx
        .update(T)
        .set({ status, lastAt: now, adminUnread: 0, userUnread: 1, closeReason: reason ?? '', closedAt: now })
        .where(and(eq(T.id, id), ne(T.status, 'closed')))
        .returning()
      return closed
    })
    if (!t) fail(409, 'This chat has already changed or expired.')
    changed(t)
    return c.json({ thread: info(t) })
  })
