import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { db, loginSchema, schema } from '../db/client.js'
import { BADGES } from '../db/schema.js'
import type { User } from '../lib/auth.js'
import { adminRoomList, closeRoom } from '../lib/chat-rooms.js'
import { userChanged } from '../lib/chat-server.js'
import { body, fail, type AppEnv } from '../lib/http.js'
import { setStorePhoto, setUserPhoto } from '../lib/photos.js'
import { endSessions } from '../lib/sign-ins.js'
import { notifyStoreUser } from '../lib/store-events.js'

/*
 * What an admin can do right where they see a problem. The same routes answer in two places:
 * /api/mod for an admin's normal account on the main site, /api/admin/mod for the admin panel.
 * Everything here can be undone. Money, settings, passwords and roles are not here: those stay in
 * the admin panel, behind its own sign-in.
 */
const { stores: S, users: U, products: P, orderItems: I, orders: O } = schema

/** The admin panel's own session, or a shop session whose account is an admin right now. */
function staff(c: Context<AppEnv>): User {
  const user = c.get('admin') ?? c.get('user')
  if (!user) fail(401, 'Sign in to continue')
  if (user.role !== 'admin') fail(403, 'Only an admin can do this')
  return user
}
const uuid = (v: string) => {
  if (!z.uuid().safeParse(v).success) fail(404, 'Not found')
  return v
}
const suspension = z
  .object({ suspended: z.boolean(), reason: z.string().trim().max(300).default('') })
  .refine((x) => !x.suspended || x.reason.length >= 3, { message: 'Say why. They will see it.', path: ['reason'] })

/** Someone an admin may act on. Admins are out of reach, so one can't lock out the others. */
async function person(c: Context<AppEnv>) {
  const [row] = await db
    .select({ id: U.id, role: U.role, muted: U.muted, suspendedAt: U.suspendedAt, reason: U.suspendReason, photos: sql<boolean>`coalesce(${U.avatar}, ${U.cover}) is not null` })
    .from(U)
    .where(and(eq(U.username, c.req.param('username')!.toLowerCase()), isNull(U.deletedAt)))
  if (!row) fail(404, 'No one has that username')
  return row
}
async function target(c: Context<AppEnv>) {
  const row = await person(c)
  if (row.role === 'admin') fail(409, 'This is an admin account. Take the admin role away first, under Users in the admin panel.')
  return row
}

export const mod = new Hono<AppEnv>()
  .use('*', async (c, next) => {
    staff(c)
    c.header('Cache-Control', 'private, no-store')
    await next()
  })

  /** Takes a product off the shop, or gives it back to its seller as a draft. */
  .post('/products/:id/hide', async (c) => {
    const { hidden } = await body(c, z.object({ hidden: z.boolean() }))
    const [p] = await db
      .update(P)
      .set({ status: hidden ? 'hidden' : 'draft', updatedAt: new Date() })
      .where(eq(P.id, uuid(c.req.param('id'))))
      .returning({ id: P.id })
    if (!p) fail(404, 'Product not found')
    return c.json({ ok: true })
  })

  /** Being approved gives a store no badge; an admin hands out each one here. */
  .post('/stores/:id/badges', async (c) => {
    const input = await body(c, z.object({ verified: z.boolean(), badges: z.array(z.enum(BADGES)).max(BADGES.length) }))
    const badges = BADGES.filter((b) => input.badges.includes(b))
    const [s] = await db
      .update(S)
      .set({ verified: input.verified, badges })
      .where(and(eq(S.id, uuid(c.req.param('id'))), inArray(S.status, ['approved', 'suspended'])))
      .returning({ ownerId: S.ownerId })
    if (!s) fail(404, 'Store not found')
    notifyStoreUser(s.ownerId, { kind: 'changed' })
    return c.json({ verified: input.verified, badges })
  })

  /** Takes away the pictures of a store or a person that don't belong here. They can upload new ones. */
  .delete('/stores/:id/photos', async (c) => {
    const id = uuid(c.req.param('id'))
    await setStorePhoto(id, 'logo', null)
    await setStorePhoto(id, 'cover', null)
    return c.json({ ok: true })
  })
  .delete('/users/:username/photos', async (c) => {
    const { id } = await target(c)
    await setUserPhoto(id, 'avatar', null)
    await setUserPhoto(id, 'cover', null)
    return c.json({ ok: true })
  })

  /** A suspended store and its products disappear. Its seller can still deliver what was already bought. */
  .post('/stores/:id/suspend', async (c) => {
    const { suspended, reason } = await body(c, suspension)
    const id = uuid(c.req.param('id'))
    const [s] = await db
      .update(S)
      .set(suspended ? { status: 'suspended', suspendedAt: new Date(), reviewNote: reason } : { status: 'approved', suspendedAt: null, reviewNote: '' })
      .where(
        and(
          eq(S.id, id),
          eq(S.status, suspended ? 'approved' : 'suspended'),
          suspended ? undefined : sql`not exists (select 1 from ${U} where ${U.id} = ${S.ownerId} and ${U.suspendedAt} is not null)`,
        ),
      )
      .returning({ ownerId: S.ownerId })
    if (!s) fail(409, suspended ? 'This store is not open' : 'This store is not suspended, or its owner’s account still is')
    notifyStoreUser(s.ownerId, { kind: 'changed' })
    return c.json({ ok: true })
  })

  .get('/users/:username', async (c) => {
    const row = await person(c)
    const [{ open }] = await db
      .select({ open: sql<number>`count(*)::int` })
      .from(I)
      .innerJoin(O, eq(O.id, I.orderId))
      .innerJoin(S, eq(S.id, I.storeId))
      .where(and(eq(O.status, 'paid'), or(eq(O.buyerId, row.id), eq(S.ownerId, row.id)), or(eq(I.status, 'to_deliver'), inArray(I.escrow, ['held', 'disputed']))))
    return c.json({ admin: row.role === 'admin', muted: row.muted, suspended: row.suspendedAt !== null, reason: row.reason, openOrders: open, photos: row.photos })
  })

  /** Someone muted can't write in private chats, groups or channels. Order chats and Support stay open to them. */
  .post('/users/:username/mute', async (c) => {
    const { muted } = await body(c, z.object({ muted: z.boolean() }))
    const { id } = await target(c)
    await db.update(U).set({ muted }).where(eq(U.id, id))
    await userChanged(id)
    return c.json({ ok: true })
  })

  /** Signs the account out everywhere and keeps it out. Its open stores go with it and come back with it. */
  .post('/users/:username/suspend', async (c) => {
    const { suspended, reason } = await body(c, suspension)
    const { id } = await target(c)
    await db.transaction(async (tx) => {
      const at = new Date()
      const [now] = await tx.select({ since: U.suspendedAt }).from(U).where(eq(U.id, id)).for('update')
      if ((now.since !== null) === suspended) fail(409, suspended ? 'This account is already suspended' : 'This account is not suspended')
      if (suspended) {
        await tx.update(U).set({ suspendedAt: at, suspendReason: reason }).where(eq(U.id, id))
        await tx
          .update(S)
          .set({ status: 'suspended', suspendedAt: at, reviewNote: reason })
          .where(and(eq(S.ownerId, id), eq(S.status, 'approved')))
      } else {
        // Stores suspended on their own, at another time, stay suspended.
        await tx
          .update(S)
          .set({ status: 'approved', suspendedAt: null, reviewNote: '' })
          .where(and(eq(S.ownerId, id), eq(S.status, 'suspended'), eq(S.suspendedAt, now.since!)))
        await tx.update(U).set({ suspendedAt: null, suspendReason: '' }).where(eq(U.id, id))
      }
    })
    if (suspended) await endSessions(eq(loginSchema.sessions.userId, id))
    await userChanged(id)
    return c.json({ ok: true })
  })

  /** Every group and channel people made. What is said inside stays with its members. */
  .get('/groups', async (c) => c.json({ groups: await adminRoomList() }))

  .post('/groups/:id/close', async (c) => {
    const { closed } = await body(c, z.object({ closed: z.boolean() }))
    await closeRoom(c.req.param('id'), closed)
    return c.json({ ok: true })
  })
