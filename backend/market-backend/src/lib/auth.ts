import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { and, eq, gt, isNull, lt } from 'drizzle-orm'
import { deviceOf } from './geo.js'
import { endSessions, forgetPlaces, noteUse } from './sign-ins.js'
import type { Context, MiddlewareHandler } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { db, logins, loginSchema, schema } from '../db/client.js'
import { env } from '../env.js'
import { isGuestLogin, loginOf } from './accounts.js'
import { fail, type AppEnv } from './http.js'

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
/*
 * Two kinds of session, each with its own cookie. The shop cookie goes everywhere; the admin cookie
 * is only sent to the admin API and /admin SSR routes, so signing in to the shop never opens the
 * admin panel and the reverse. Neither ends by itself: every day of use starts the time again, and
 * it is the longest a browser keeps a cookie. Only signing out, from here or from the list of
 * devices, ends one.
 */
const SESSIONS = {
  shop: { cookie: 'im_session', path: '/' },
  admin: { cookie: 'im_admin', path: '/api/admin' },
} as const
const DAY = 86_400_000
const KEPT = 400 * DAY
type SessionKind = keyof typeof SESSIONS

export type User = Pick<typeof schema.users.$inferSelect, 'id' | 'name' | 'username' | 'role' | 'muted'> & { email: string; emailVerified: boolean; /** bought without an account: see lib/guests.ts */ guest: boolean; avatar?: string | null; cover?: string | null }

const { sessions: S, accounts: A } = loginSchema
const U = schema.users

/** Named one by one: a whole row also holds the password hash, which must never leave the server. */
export const toUser = (u: { id: string; email: string; name: string; username: string; role: User['role']; emailVerifiedAt: Date | null; muted: boolean; avatar?: string | null; cover?: string | null }): User => ({
  id: u.id,
  email: u.email,
  name: u.name,
  username: u.username,
  role: u.role,
  emailVerified: u.emailVerifiedAt !== null,
  guest: isGuestLogin(u.email),
  muted: u.muted,
  avatar: u.avatar ?? null,
  cover: u.cover ?? null,
})

/* ------------------------------- Passwords ------------------------------- */

export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  const key = await scryptAsync(password.normalize('NFKC'), salt, 64, SCRYPT)
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`
}

export async function verifyPassword(password: string, stored: string) {
  const [algo, saltB64, keyB64] = stored.split('$')
  if (algo !== 'scrypt' || !saltB64 || !keyB64) return false
  const expected = Buffer.from(keyB64, 'base64')
  const key = await scryptAsync(password.normalize('NFKC'), Buffer.from(saltB64, 'base64'), expected.length, SCRYPT)
  return timingSafeEqual(key, expected)
}

/** Burns the same time as a real check, so "no such email" and "wrong password" look alike. */
const DUMMY_HASH = await hashPassword(randomBytes(12).toString('hex'))
export const verifyNothing = (password: string) => verifyPassword(password, DUMMY_HASH)

/** Asked again before anything that matters: whether this is the password of the signed-in account. */
export async function passwordIs(userId: string, password: string) {
  const login = await loginOf(userId)
  return login ? verifyPassword(password, login.passwordHash) : verifyNothing(password)
}

const COMMON = new Set(
  'password password1 password123 passw0rd p@ssw0rd qwertyui qwertyuiop qwerty123 qwerty12 1q2w3e4r 1qaz2wsx iloveyou iloveyou1 sunshine princess football baseball superman welcome1 welcome123 admin123 admin1234 administrator letmein1 trustno1 abcd1234 abc12345 abcdefgh a1b2c3d4 india123 indian123 imaginary imaginary1 imaginary123 changeme computer whatever starwars samsung1 google123 facebook1 zaq12wsx asdfghjk asdfghjkl monkey123 dragon123 master123 krishna1 krishna123 jaimatadi saibaba1 bismillah'.split(' '),
)
/** Refuses the passwords that are tried first: well-known ones, simple runs and your own name. */
export function refuseWeak(password: string, user: { username: string; email: string }) {
  const p = password.toLowerCase()
  const run = '01234567890123456789 98765432109876543210 abcdefghijklmnopqrstuvwxyz'
  if (COMMON.has(p) || new Set(p).size < 3 || run.includes(p) || p === user.username.toLowerCase() || p === user.email.toLowerCase() || p === user.email.toLowerCase().split('@')[0])
    fail(422, 'That password is too easy to guess. Pick another.')
}

/* -------------------------------- Sessions ------------------------------- */

const device = (c: Context) => {
  const d = deviceOf(c.req.header('user-agent') ?? '')
  return d.browser + '/' + d.system
}
const digest = (token: string) => createHash('sha256').update(token).digest('hex')

export async function startSession(c: Context, userId: string, kind: SessionKind = 'shop') {
  const token = randomBytes(32).toString('base64url')
  const expiresAt = new Date(Date.now() + KEPT)
  const id = digest(token)
  await logins.insert(S).values({ id, userId, kind, expiresAt, device: device(c) })
  await noteUse(c, { id, userId, kind }, true)
  handCookie(c, kind, token)
}

function handCookie(c: Context, kind: SessionKind, token: string) {
  const s = SESSIONS[kind]
  const how = { httpOnly: true, sameSite: kind === 'admin' ? 'Strict' : 'Lax', secure: env.production, maxAge: KEPT / 1000 } as const
  if (kind === 'admin') setCookie(c, s.cookie, token, { ...how, path: '/admin' })
  setCookie(c, s.cookie, token, { ...how, path: s.path })
}

/** Every page asks who is signed in when it opens: the browser then keeps the cookie from today on. */
export function keepSignedIn(c: Context, kind: SessionKind = 'shop') {
  const token = getCookie(c, SESSIONS[kind].cookie)
  if (token) handCookie(c, kind, token)
}

export async function endSession(c: Context, kind: SessionKind = 'shop') {
  const s = SESSIONS[kind]
  const token = getCookie(c, s.cookie)
  if (token) await endSessions(eq(S.id, digest(token)))
  if(kind==='admin') deleteCookie(c,s.cookie,{path:'/admin'})
  deleteCookie(c, s.cookie, { path: s.path })
}

/** The session for this surface, even if a different account is signed into the other one. */
export const currentSession = (c: Context, kind: SessionKind = 'shop') => digest(getCookie(c, SESSIONS[kind].cookie) ?? '')
/** Whether that session still counts, for a page that has been open a while. */
export async function stillSignedIn(c: Context) {
  const [row] = await logins
    .select({ id: S.id })
    .from(S)
    .where(and(eq(S.id, currentSession(c)), gt(S.expiresAt, new Date())))
  return Boolean(row)
}

async function sessionUser(c: Context, kind: SessionKind): Promise<User | null> {
  const s = SESSIONS[kind]
  const token = getCookie(c, s.cookie)
  if (!token) return null
  const [session] = await logins
    .select({ userId: S.userId, device: S.device, expiresAt: S.expiresAt, email: A.email, emailVerifiedAt: A.emailVerifiedAt })
    .from(S)
    .innerJoin(A, eq(A.id, S.userId))
    .where(and(eq(S.id, digest(token)), eq(S.kind, kind), gt(S.expiresAt, new Date())))
  const [person] = session ? await db.select().from(U).where(and(eq(U.id, session.userId), isNull(U.suspendedAt), isNull(U.deletedAt))) : []
  const row = person && { user: { ...person, email: session.email, emailVerifiedAt: session.emailVerifiedAt } }
  if (!row) {
    deleteCookie(c, s.cookie, { path: s.path })
    return null
  }
  const now = device(c)
  if (session.device !== now || session.expiresAt.getTime() < Date.now() + KEPT - DAY)
    await logins.update(S).set({ expiresAt: new Date(Date.now() + KEPT), device: now }).where(eq(S.id, digest(token)))
  await noteUse(c, { id: digest(token), userId: row.user.id, kind, admin: row.user.role === 'admin' }).catch((e) => console.error('Could not note a sign-in', e))
  const user = toUser(row.user)
  if (user.guest) {
    const [contact] = await db.select({ email: schema.guests.email }).from(schema.guests).where(eq(schema.guests.userId, user.id))
    user.email = contact?.email ?? ''
  }
  return user
}

/** Who is behind a request the chat server got, as the numbers chats know people and devices by. */
export async function chatSession(c: Context) {
  const user = await sessionUser(c, 'shop')
  if (!user) return null
  const [row] = await logins.select({ uid: A.uid, deviceId: S.deviceId }).from(S).innerJoin(A, eq(A.id, S.userId)).where(eq(S.id, currentSession(c)))
  return row ? { ...row, muted: user.muted } : null
}

export const loadUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set('user', await sessionUser(c, 'shop'))
  await next()
}

/** Reads the admin panel's own session. Someone whose admin role was taken away is signed out of it. */
export const loadAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const admin = await sessionUser(c, 'admin')
  c.set('admin', admin?.role === 'admin' ? admin : null)
  await next()
}

export function requireUser(c: Context<AppEnv>): User {
  const user = c.get('user')
  if (!user) fail(401, 'Sign in to continue')
  return user
}

/** Refuses sign-in to an account an admin suspended. Only after the password was right, so nobody else learns of it. */
export function refuseSuspended(u: { suspendedAt: Date | null; suspendReason: string }) {
  if (u.suspendedAt) fail(403, `This account is suspended: ${u.suspendReason} If you think this is a mistake, write to Support.`)
}

/** For actions that need a confirmed email address, such as opening a store. */
export function requireVerified(c: Context<AppEnv>): User {
  const user = requireUser(c)
  if (!user.emailVerified) fail(403, 'Verify your email address first')
  return user
}

/** For buying: a confirmed account, or a guest who gave their contact and refund wallet. */
export function requireBuyer(c: Context<AppEnv>): User {
  return c.get('user')?.guest ? requireUser(c) : requireVerified(c)
}

/** Admin API calls need the admin panel's session, not the shop's. */
export function requireAdmin(c: Context<AppEnv>): User {
  const admin = c.get('admin')
  if (!admin) fail(401, 'Sign in to the admin panel')
  return admin
}

export async function pruneSessions() {
  await endSessions(lt(S.expiresAt, new Date()))
  await forgetPlaces()
}

/* ------------------------------ Rate limit ------------------------------- */

const hits = new Map<string, { n: number; reset: number }>()

/** Small in-memory limiter for sign-in and sign-up. Enough for one server process. */
export function limit(key: string, max: number, windowMs: number) {
  const now = Date.now()
  const h = hits.get(key)
  if (!h || h.reset < now) {
    hits.set(key, { n: 1, reset: now + windowMs })
    return
  }
  h.n++
  if (h.n > max) fail(429, 'Too many attempts. Wait a few minutes and try again.')
}

setInterval(() => {
  const now = Date.now()
  for (const [k, h] of hits) if (h.reset < now) hits.delete(k)
}, 60_000).unref()
