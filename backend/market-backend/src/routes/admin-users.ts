import { and, eq, ne, or, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { db, schema } from '../db/client.js'
import { hashPassword, requireAdmin, toUser, userColumns } from '../lib/auth.js'
import { userChanged } from '../lib/chat-server.js'
import { body, fail, type AppEnv } from '../lib/http.js'

/*
 * Accounts, made and managed by an admin. There is one kind of account: the
 * email and password made here sign in to the shop, and if the role is admin
 * the very same login opens the admin panel too.
 */

import { endSessions } from '../lib/sign-ins.js'

const { users: U, sessions: Sess } = schema

const email = z.string().trim().toLowerCase().max(254).pipe(z.email({ message: 'Enter a valid email address' }))
const password = z.string().min(8, 'Password must be at least 8 characters').max(200, 'Password is too long')
// Admins may use any handle, reserved ones included (e.g. "support" for a staff account).
const handle = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,20}$/, 'Username must be 3 to 20 letters, numbers or underscores')
const role = z.enum(['buyer', 'admin'])

const uniqueError = (e: unknown) => {
  const code = (e as { code?: string; cause?: { code?: string } }).code ?? (e as { cause?: { code?: string } }).cause?.code
  if (code === '23505') fail(409, 'That email or username is already used by another account')
  throw e
}

/** Admins left if this account stopped being one; there must always be at least one. */
async function otherAdmins(id: string) {
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(U)
    .where(and(eq(U.role, 'admin'), ne(U.id, id)))
  return n
}

export const adminUsers = new Hono<AppEnv>()
  /** Creates a ready-to-use account: it can sign in at once, on the shop and (for admins) the admin panel. */
  .post('/', async (c) => {
    const input = await body(
      c,
      z.object({
        name: z.string().trim().min(1, 'Enter a name').max(80),
        username: handle,
        email,
        password,
        role: role.default('buyer'),
        /** made by an admin, so the email counts as confirmed unless they say otherwise */
        confirmed: z.boolean().default(true),
      }),
    )
    const [taken] = await db
      .select({ email: U.email, username: U.username })
      .from(U)
      .where(or(eq(U.email, input.email), eq(U.username, input.username)))
    if (taken) fail(409, taken.email === input.email ? 'An account with this email already exists' : 'That username is taken')
    const [row] = await db
      .insert(U)
      .values({
        name: input.name,
        username: input.username,
        email: input.email,
        passwordHash: await hashPassword(input.password),
        role: input.role,
        emailVerifiedAt: input.confirmed ? new Date() : null,
      })
      .returning(userColumns)
      .catch(uniqueError)
    return c.json({ user: toUser(row) }, 201)
  })

  /** Changes an account's role, name, email or password. A new password signs the account out everywhere. */
  .patch('/:id', async (c) => {
    const me = requireAdmin(c)
    const id = z.uuid().safeParse(c.req.param('id'))
    if (!id.success) fail(404, 'Account not found')
    const input = await body(
      c,
      z.object({
        name: z.string().trim().min(1).max(80).optional(),
        username: handle.optional(),
        email: email.optional(),
        password: password.optional(),
        role: role.optional(),
        confirmed: z.boolean().optional(),
      }),
    )
    const [old] = await db.select(userColumns).from(U).where(eq(U.id, id.data))
    if (!old || (await db.select({ at: U.deletedAt }).from(U).where(eq(U.id, id.data)))[0]?.at) fail(404, 'Account not found')
    if (input.role === 'buyer' && old.role === 'admin') {
      if (old.id === me.id) fail(409, 'You can’t remove your own admin access. Ask another admin.')
      if (!(await otherAdmins(old.id))) fail(409, 'This is the last admin. Make someone else an admin first.')
    }
    const [row] = await db
      .update(U)
      .set({
        ...(input.name !== undefined && { name: input.name }),
        ...(input.username !== undefined && { username: input.username }),
        ...(input.email !== undefined && { email: input.email }),
        ...(input.role !== undefined && { role: input.role }),
        ...(input.confirmed !== undefined && { emailVerifiedAt: input.confirmed ? (old.emailVerifiedAt ?? new Date()) : null }),
        ...(input.password !== undefined && { passwordHash: await hashPassword(input.password) }),
      })
      .where(eq(U.id, old.id))
      .returning(userColumns)
      .catch(uniqueError)
    // A new password ends every session, so whoever had the old one is out. Your own current admin session stays.
    if (input.password !== undefined) await endSessions(and(eq(Sess.userId, old.id), old.id === me.id ? eq(Sess.kind, 'shop') : undefined))
    // Losing admin access ends the admin panel sessions at once.
    if (input.role === 'buyer') await endSessions(and(eq(Sess.userId, old.id), eq(Sess.kind, 'admin')))
    await userChanged(old.id)
    return c.json({ user: toUser(row) })
  })
