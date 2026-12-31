import { accountSecurity } from './security.js'
import { adminAction } from '../lib/admin-action.js'
import { reviewAdmin } from './listing-review.js'
import { undecided } from '../lib/tickets.js'
import {workspace} from './workspace.js'
import { env } from '../env.js'
import { adminCategories } from './admin-categories.js'
import { adminUsers } from './admin-users.js'
import { adminPayments } from './admin-payments.js'
import { adminCategoryRequests } from './category-requests.js'
import { feesSchema } from '../lib/fees.js'
import { setupSteps } from '../lib/setup.js'
import { getFees, saveFees } from '../lib/market-settings.js'
import { adminSupport } from './live-support.js'
import { saveUpload, uploadLimit } from '../lib/uploads.js'
import { dropPhoto, photoUrl, stillStored } from '../lib/photos.js'
import { adminPhotos } from './admin-photos.js'
import { DEFAULT_LAYOUT, getLayout, layoutSchema, saveLayout } from '../lib/layout.js'
import { insights, reviewPage } from '../lib/admin-insights.js'
import { BUCKETS, bucketKeys, MAX_POINTS, series } from '../lib/admin-series.js'
import { clientIp as ip } from '../lib/geo.js'
import { getSettings, setSettings } from '../lib/rate-settings.js'
import { and, desc, eq, isNull, ne, sql } from 'drizzle-orm'
import { Hono, type Context } from 'hono'
import { streamSSE } from 'hono/streaming'
import { z } from 'zod'
import { userChanged } from '../lib/chat-server.js'
import { stamp, watchChanges } from '../lib/changes.js'
import { notifyStoreUser, watchAdminEvents } from '../lib/store-events.js'
import { db, schema } from '../db/client.js'
import { rowsOf } from '../db/raw.js'
import { endSession, keepSignedIn, limit, refuseSuspended, requireAdmin, startSession, toUser, verifyNothing, verifyPassword } from '../lib/auth.js'
import { accountByEmail, countUnverified, emailsOf } from '../lib/accounts.js'
import { productsByIds } from '../lib/catalog.js'
import { adminFeedbackPage } from '../lib/feedback.js'
import { body, fail, type AppEnv } from '../lib/http.js'
import { orderView, refundUndelivered } from '../lib/orders.js'
import { adminUnreadTotal, lastOrderMessage } from '../lib/order-chats.js'
import { adminWrites, appealWaits, chatWaits, markAnswered, storeEvent } from '../lib/store-review.js'
import { mod } from './mod.js'
import { refundInput } from './seller.js'

const { stores: S, users: U, products: P, orders: O } = schema

const uuidParam = (v: string) => {
  const r = z.uuid().safeParse(v)
  if (!r.success) fail(404, 'Not found')
  return r.data
}


const offset = (c: Context) => z.coerce.number().int().min(0).max(2147483647).catch(0).parse(c.req.query('offset'))

export const admin = new Hono<AppEnv>()
  /* ------------------------- Admin panel sign-in -------------------------- */
  // These three answer before the guard below; everything after it needs an admin session.
  .get('/me', (c) => {
    if (c.get('admin')) keepSignedIn(c, 'admin')
    return c.json({ admin: c.get('admin') })
  })

  .post('/login', async (c) => {
    const input = await body(c, z.object({ email: z.string().trim().toLowerCase().max(254), password: z.string().min(1).max(200) }))
    limit(`admin-login:${ip(c)}`, 20, 15 * 60_000)
    limit(`admin-login:${input.email}`, 6, 15 * 60_000)
    const row = await accountByEmail(input.email)
    const ok = row ? await verifyPassword(input.password, row.passwordHash) : await verifyNothing(input.password)
    if (!row || !ok) fail(401, 'Email or password is wrong')
    refuseSuspended(row)
    if (row.role !== 'admin') fail(403, 'This account doesn’t have admin access')
    await startSession(c, row.id, 'admin')
    return c.json({ admin: toUser(row) })
  })

  .post('/logout', async (c) => {
    await endSession(c, 'admin')
    return c.json({ ok: true })
  })

  .use(async (c, next) => {
    requireAdmin(c)
    await next()
  })

  .route('/', accountSecurity('admin'))
  .route('/',workspace)
  .route('/categories', adminCategories)
  .route('/category-requests', adminCategoryRequests)
  .route('/users', adminUsers)
  .route('/mod', mod)
  .route('/listing-review', reviewAdmin)
  .route('/photos', adminPhotos)
  /** What still has to be set up, for the Setup page. */
  .get('/setup', async (c) => c.json({ steps: await setupSteps() }))
  /** Marketplace and escrow percentages, split equally between buyer and seller. */
  .get('/fees', async (c) => c.json(await getFees()))
  .put('/fees', async (c) => c.json(await saveFees(await body(c, feesSchema))))
  .route('/support', adminSupport)
  .route('/payments', adminPayments)
  /** The home page layout, built in Admin → Layout. */
  .get('/layout', async (c) => c.json({ layout: await getLayout(), defaults: DEFAULT_LAYOUT }))
  .put('/layout', async (c) => {
    const next = await body(c, layoutSchema)
    const before = (await getLayout()).slides.map((s) => s.image)
    const images = next.slides.map((s) => s.image)
    for (const url of images) if (!before.includes(url) && !(await stillStored(url))) fail(422, 'A banner image is no longer stored. Upload it again.')
    const layout = await saveLayout(next)
    for (const url of before) if (!images.includes(url)) await dropPhoto(url)
    return c.json({ layout })
  })
  /** Banner images for the layout. */
  .post('/uploads', uploadLimit, async (c) => c.json({ url: await saveUpload(c, 'banner', requireAdmin(c).id) }, 201))
  .get('/insights', async (c) => c.json(await insights()))
  /** Chart data for any window: ?from=ISO&to=ISO&bucket=5m|15m|hour|day */
  .get('/series', async (c) => {
    const q = z
      .object({ from: z.coerce.date(), to: z.coerce.date(), bucket: z.enum(BUCKETS) })
      .refine((v) => v.to > v.from, 'The end must be after the start')
      .safeParse(c.req.query())
    if (!q.success) fail(400, 'Pick a valid date range')
    const { from, to, bucket } = q.data
    if (bucketKeys(from, to, bucket).length > MAX_POINTS) fail(400, `That range has more than ${MAX_POINTS} points at this interval. Pick a shorter range or a longer interval.`)
    c.header('Cache-Control', 'no-store')
    return c.json(await series(from, to, bucket))
  })
  /** Real-time admin event stream so store applications and replies update without polling delay. */
  .get('/events', (c) => {
    c.header('X-Accel-Buffering', 'no')
    return streamSSE(
      c,
      (stream) =>
        new Promise<void>((resolve) => {
          const unwatch = watchAdminEvents((data) => {
            void stream.writeSSE({ event: 'update', data }).catch(() => undefined)
          })
          const tell = (data: string) => void stream.writeSSE({ event: 'changed', data }).catch(() => undefined)
          tell(stamp())
          const unhear = watchChanges(tell)
          stream.onAbort(() => {
            unhear()
            unwatch()
            resolve()
          })
        }),
    )
  })
  /** Cheap counters the admin panel polls to light up badges and refresh itself. */
  .get('/live', async (c) => {
    keepSignedIn(c, 'admin')
    c.header('Cache-Control', 'no-store')
    const { mailbox: M, orderItems: I, reviews: R } = schema
    const [unconfirmed, result] = await Promise.all([countUnverified(), db.execute(sql`select
      (select count(*)::int from ${U} where ${U.deletedAt} is null) as users,
      (select count(*)::int from ${S} where ${S.status} <> 'closed') as stores,
      (select count(*)::int from ${schema.categoryRequests} where ${schema.categoryRequests.status} = 'pending') as category_requests,
      (select count(*)::int from ${I} where ${I.escrow} = 'disputed') as escrow_disputes,
      (select count(*)::int from ${S} where ${S.status} = 'pending') as store_applications,
      (select count(*)::int from ${S} where ${S.status} = 'pending' and ${S.applicationMessages} -> -1 ->> 'by' is distinct from 'admin') as store_waiting,
      (select count(*)::int from ${S} where ${chatWaits}) as store_chats,
      (select count(*)::int from ${S} where ${appealWaits}) as store_appeals,
      (select count(*)::int from ${schema.supportThreads} where ${schema.supportThreads.adminUnread} > 0 and ${schema.supportThreads.kind} = 'support') as support_unread,
      (select count(*)::int from support_threads where status <> 'closed' and kind = 'listing' and (admin_unread > 0 or ${undecided})) as listing_tickets,
      (select count(*)::int from support_threads where status <> 'closed' and kind = 'category' and (admin_unread > 0 or ${undecided})) as category_tickets,
      (select coalesce(max(${schema.supportMessages.id}), 0)::int from ${schema.supportMessages}) as support_last,
      (select count(*)::int from ${P} where not ${P.retired}) as listings,
      (select count(*)::int from ${P} where ${P.reviewState}='pending' and ${P.status}='draft') as pending_listings,
      (select count(*)::int from ${P} where ${P.status} = 'hidden') as listings_down,
      (select count(*)::int from ${P} where ${P.status} = 'active') as listings_live,
      (select count(*)::int from ${O}) as orders,
      (select count(*)::int from ${O} where ${O.status} = 'paid') as orders_paid,
      (select count(*)::int from ${O} where ${O.status} = 'pending_payment') as orders_pending,
      (select count(*)::int from ${I} where ${I.status} = 'to_deliver') as to_deliver,
      (select count(*)::int from ${schema.payouts} where state <> 'sent') + (select count(*)::int from ${schema.payments} where state = 'review') as payments_due,
      (select count(*)::int from ${R}) as reviews,
      (select count(*)::int from ${M} where not ${M.seen} and not ${M.sent} and ${M.deleted} is null and not ${M.archived}) as mail_unread,
      (select count(*)::int from ${M}) as mail_total,
      ${adminUnreadTotal(requireAdmin(c).id)} as order_chats,
      ${lastOrderMessage} as order_chat_last,
      (select count(*)::int from ${schema.visits}) as visits
    `)])
    const [row] = rowsOf<Record<string, unknown>>(result)
    return c.json({
      ...Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Number(v)])),
      users_unconfirmed: unconfirmed,
      mail_unconfigured: !env.smtp || !process.env.IMAP_HOST?.trim() ? 1 : 0,
    })
  })
  .get('/reviews', async (c) => {
    const rows = await reviewPage(offset(c))
    return c.json({ reviews: rows.slice(0, 50), more: rows.length > 50 })
  })

  /** Likes and dislikes between buyers and sellers, newest first. */
  .get('/feedback', async (c) => c.json(await adminFeedbackPage(offset(c))))
  .delete('/feedback/:id', async (c) => {
    const [gone] = await db.delete(schema.feedback).where(eq(schema.feedback.id, uuidParam(c.req.param('id')))).returning({ id: schema.feedback.id })
    if (!gone) fail(404, 'Not found')
    return c.json({ ok: true })
  })

  .get('/exchange-rates', async (c) => c.json(await getSettings()))
  .post('/exchange-rates', async (c) => {
    const settings = await body(c, z.object({ paused: z.boolean(), message: z.string().trim().max(240) }))
    await setSettings(settings)
    return c.json(settings)
  })

  .get('/overview', async (c) => {
    const weekAgo = new Date(Date.now() - 7 * 86_400_000)
    const [[users], [stores], [products], [orders], recentUsers, recent, [traffic], unverified] = await Promise.all([
      db
        .select({
          n: sql<number>`count(*)::int`,
          newThisWeek: sql<number>`count(*) filter (where ${U.createdAt} >= ${weekAgo})::int`,
        })
        .from(U).where(isNull(U.deletedAt)),
      db.select({ n: sql<number>`count(*)::int`, suspended: sql<number>`count(*) filter (where ${S.status} = 'suspended')::int` }).from(S).where(ne(S.status, 'closed')),
      db
        .select({
          n: sql<number>`count(*)::int`,
          active: sql<number>`count(*) filter (where ${P.status} = 'active')::int`,
          hidden: sql<number>`count(*) filter (where ${P.status} = 'hidden')::int`,
        })
        .from(P),
      db
        .select({
          n: sql<number>`count(*)::int`,
          paid: sql<number>`count(*) filter (where ${O.status} = 'paid')::int`,
          pending: sql<number>`count(*) filter (where ${O.status} = 'pending_payment')::int`,
          revenue: sql<number>`coalesce(sum(${O.total}) filter (where ${O.status} = 'paid'), 0)::int`,
          revenueWeek: sql<number>`coalesce(sum(${O.total}) filter (where ${O.status} = 'paid' and ${O.paidAt} >= ${weekAgo}), 0)::int`,
        })
        .from(O),
      db
        .select({ id: U.id, name: U.name, avatar: U.avatar, role: U.role, createdAt: U.createdAt })
        .from(U)
        .where(isNull(U.deletedAt))
        .orderBy(desc(U.createdAt))
        .limit(6),
      db.select({ id: O.id, buyer: O.buyerId, code: O.code }).from(O).orderBy(desc(O.createdAt)).limit(6),
      db.select({ n: sql<number>`count(distinct ${schema.visits.visitor})::int` })
        .from(schema.visits).where(sql`${schema.visits.hour} >= ${weekAgo.toISOString()}::timestamptz`),
      countUnverified(),
    ])
    const mail = await emailsOf([...recent.map((r) => r.buyer), ...recentUsers.map((u) => u.id)])
    const buyerOf = new Map(recent.map((r) => [r.code, mail.contact(r.buyer)]))
    const recentOrders = (await orderView(recent.map((r) => r.id))).map((v) => ({ ...v, buyer: buyerOf.get(v.code) ?? '' }))
    return c.json({
      /** what still has to be set up before the shop works */
      setup: await setupSteps(),
      visitors: traffic.n,
      users: { ...users, unverified },
      stores,
      products,
      orders,
      recentOrders,
      recentUsers: recentUsers.map(({ createdAt, ...u }) => ({ ...u, email: mail.email(u.id), emailVerified: mail.verified(u.id), createdAt: createdAt.toISOString() })),
    })
  })

  .get('/users', async (c) => {
    const rows = await db
      .select({
        id: U.id,
        name: U.name,
        username: U.username,
        avatar: U.avatar,
        role: U.role,
        createdAt: U.createdAt,
        muted: U.muted,
        suspended: sql<boolean>`${U.suspendedAt} is not null`,
        store: S.name,
        storeId: S.id,
        orders: sql<number>`(select count(*)::int from ${O} where ${O.buyerId} = ${U.id})`,
        spent: sql<number>`(select coalesce(sum(${O.total}), 0)::int from ${O} where ${O.buyerId} = ${U.id} and ${O.status} = 'paid')`,
      })
      .from(U)
      .leftJoin(S, sql`${S.id} = (select id from stores where owner_id = ${U.id} and status <> 'closed' order by (status = 'approved') desc, created_at, id limit 1)`)
      .where(isNull(U.deletedAt))
      .orderBy(desc(U.createdAt), U.id)
      .limit(101).offset(offset(c))
    const mail = await emailsOf(rows.map((r) => r.id))
    return c.json({
      more: rows.length > 100,
      users: rows.slice(0, 100).map(({ createdAt, ...u }) => ({ ...u, email: mail.email(u.id), emailVerified: mail.verified(u.id), createdAt: createdAt.toISOString() })),
    })
  })

  .get('/stores', async (c) => {
    const rows = await db
      .select({
        id: S.id,
        name: S.name,
        slug: S.slug,
        about: S.about,
        country: S.country,
        region: S.region,
        city: S.city,
        verified: S.verified,
        badges: S.badges,
        status: S.status,
        application: S.application,
        applicationMessages: S.applicationMessages,
        waiting: chatWaits,
        reviewNote: S.reviewNote,
        createdAt: S.createdAt,
        owner: U.name,
        ownerUsername: U.username,
        ownerId: S.ownerId,
        listings: sql<number>`(select count(*)::int from ${P} where ${P.storeId} = ${S.id})`,
        sold: sql<number>`(select coalesce(sum(${P.soldCount}), 0)::int from ${P} where ${P.storeId} = ${S.id})`,
        followers: sql<number>`(select count(*)::int from ${schema.storeFollows} where ${schema.storeFollows.storeId} = ${S.id})`,
      })
      .from(S)
      .innerJoin(U, eq(U.id, S.ownerId))
      .where(ne(S.status, 'closed'))
      .orderBy(sql`case ${S.status} when 'pending' then 0 when 'approved' then 1 else 2 end`, desc(S.createdAt))
    const mail = await emailsOf(rows.map((r) => r.ownerId))
    return c.json({ stores: rows.map(({ ownerId, ...r }) => ({ ...r, ownerEmail: mail.email(ownerId), createdAt: r.createdAt.toISOString() })) })
  })

  .post('/stores/:id/question', adminWrites)
  .post('/stores/:id/answered', markAnswered)

  /** Approves a store application (the store opens), turns it down, or opens one that was turned down again. A reason is optional; the applicant sees it. */
  .post('/stores/:id/review', async (c) => {
    const input = await body(
      c,
      z.object({ decision: z.enum(['approve', 'reject', 'reopen']), note: z.string().trim().max(500).default(''), version: z.number().int().min(0).optional() }),
    )
    const to = { approve: ['approved', 'approved'], reject: ['rejected', 'rejected'], reopen: ['pending', 'again'] } as const
    const [status, event] = to[input.decision]
    const [s] = await adminAction(requireAdmin(c).id,async tx=>tx
      .update(S)
      .set({ status, reviewNote: input.decision === 'reopen' ? '' : input.note, reviewedAt: input.decision === 'reopen' ? null : new Date(), applicationMessages: storeEvent(event, input.note) })
      .where(and(eq(S.id, uuidParam(c.req.param('id'))),eq(S.status, input.decision === 'reopen' ? 'rejected' : 'pending'),
        input.version === undefined ? undefined : sql`jsonb_array_length(${S.applicationMessages}) = ${input.version}`))
      .returning({ id: S.id, ownerId: S.ownerId, name: S.name }))
    if (!s) fail(409, 'The application has changed. Refresh the list to review it.')
    notifyStoreUser(s.ownerId, { kind: input.decision, storeId: s.id, storeName: s.name, note: input.note })
    void userChanged(s.ownerId)
    return c.json({ ok: true })
  })

  .get('/products', async (c) => {
    const category = c.req.query('category')
    const store = c.req.query('store')
    const rows = await db.select({ id: P.id }).from(P)
      .where(and(eq(P.retired,false),sql`exists (select 1 from ${S} where ${S.id} = ${P.storeId} and ${S.status} <> 'closed')`, category ? eq(P.category, category) : undefined, store ? eq(P.storeId, uuidParam(store)) : undefined))
      .orderBy(desc(P.updatedAt), P.id).limit(101).offset(offset(c))
    return c.json({ more: rows.length > 100, products: await productsByIds(rows.slice(0,100).map((r) => r.id)) })
  })

  /** Paid, but the seller never delivers: the buyer gets their money back, for direct buys too. */
  .post('/orders/items/:id/refund', async (c) => {
    const { qty, of, reason } = await body(c, refundInput)
    const id = z.uuid().safeParse(c.req.param('id'))
    if (!id.success) fail(404, 'Order item not found')
    const problem = await refundUndelivered(id.data, { qty, of, note: reason })
    if (problem) fail(409, problem)
    return c.json({ ok: true })
  })

  .get('/orders', async (c) => {
    const rows = await db.select({ id: O.id, code: O.code, buyer: O.buyerId }).from(O).orderBy(desc(O.createdAt), O.id).limit(101).offset(offset(c))
    const mail = await emailsOf(rows.map((r) => r.buyer))
    const buyerOf = new Map(rows.map((r) => [r.code, mail.contact(r.buyer)]))
    const views = await orderView(rows.slice(0,100).map((r) => r.id))
    return c.json({ more: rows.length > 100, orders: views.map((v) => ({ ...v, buyer: buyerOf.get(v.code) ?? '' })) })
  })
