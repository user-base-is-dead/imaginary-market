import { adminAction } from '../lib/admin-action.js'
import { and, eq, ne, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { db, logins, loginSchema, schema } from '../db/client.js'
import { hashPassword, requireAdmin, toUser } from '../lib/auth.js'
import { accountByEmail, addAccount, loginOf, takenBy } from '../lib/accounts.js'
import { userChanged } from '../lib/chat-server.js'
import { body, fail, type AppEnv } from '../lib/http.js'

/*
 * Accounts, made and managed by an admin. There is one kind of account: the
 * email and password made here sign in to the shop, and if the role is admin
 * the very same login opens the admin panel too.
 */

import { endSessions } from '../lib/sign-ins.js'

const { users: U } = schema
const { accounts: A, sessions: Sess } = loginSchema

const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email({ message: 'Enter a valid email address' }))
const password = z.string().min(8, 'Password must be at least 8 characters').max(200, 'Password is too long')
// Admins may use any handle, reserved ones included (e.g. "support" for a staff account).
const handle = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,20}$/, 'Username must be 3 to 20 letters, numbers or underscores')
const role = z.enum(['buyer', 'admin'])

const uniqueError = (e: unknown) => {
  if (takenBy(e)) fail(409, 'That email or username is already used by another account')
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
    if (await accountByEmail(input.email)) fail(409, 'An account with this email already exists')
    if ((await db.select({ id: U.id }).from(U).where(eq(U.username, input.username))).length) fail(409, 'That username is taken')
    const row = await addAccount({
      name: input.name,
      username: input.username,
      email: input.email,
      passwordHash: await hashPassword(input.password),
      role: input.role,
      emailVerifiedAt: input.confirmed ? new Date() : null,
    }).catch(uniqueError)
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
    const [old] = await db.select().from(U).where(eq(U.id, id.data))
    const login = await loginOf(id.data)
    if (!old || !login || old.deletedAt) fail(404, 'Account not found')
    if (input.role === 'buyer' && old.role === 'admin') {
      if (old.id === me.id) fail(409, 'You can’t remove your own admin access. Ask another admin.')
      if (!(await otherAdmins(old.id))) fail(409, 'This is the last admin. Make someone else an admin first.')
    }
    const signs = {
      email: input.email ?? login.email,
      emailVerifiedAt: input.confirmed === undefined ? login.emailVerifiedAt : input.confirmed ? (login.emailVerifiedAt ?? new Date()) : null,
      ...(input.password !== undefined && { passwordHash: await hashPassword(input.password) }),
    }
    const row = await adminAction(me.id, async (tx) => {
      const [person] = await tx
        .update(U)
        .set({ name: input.name ?? old.name, username: input.username ?? old.username, role: input.role ?? old.role })
        .where(eq(U.id, old.id))
        .returning()
      const actions = [
        input.password !== undefined && 'Password reset',
        input.email !== undefined && input.email !== login.email && 'Email changed',
        input.confirmed !== undefined && input.confirmed !== Boolean(login.emailVerifiedAt) && 'Email verification updated',
        input.name !== undefined && input.name !== old.name && 'Name updated',
      ].filter(Boolean)
      if (actions.length)
        await tx.execute(
          sql`insert into activity_log(recipient,actor,subject,target,detail) values(${old.id},${me.id},'Account',${old.id},${actions.join(' · ')})`,
        )
      // Last, so that a taken email leaves the name and the role as they were too.
      await logins.update(A).set(signs).where(eq(A.id, old.id))
      return { ...person, ...signs }
    }).catch(uniqueError)
    // A new password ends every session, so whoever had the old one is out. Your own current admin session stays.
    if (input.password !== undefined) await endSessions(and(eq(Sess.userId, old.id), old.id === me.id ? eq(Sess.kind, 'shop') : undefined))
    // Losing admin access ends the admin panel sessions at once.
    if (input.role === 'buyer') await endSessions(and(eq(Sess.userId, old.id), eq(Sess.kind, 'admin')))
    await userChanged(old.id)
    return c.json({ user: toUser(row) })
  })
