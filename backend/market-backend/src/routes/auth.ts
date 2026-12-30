import { and, asc, desc, eq, ne, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { db, schema } from '../db/client.js'
import { endSession, hashPassword, keepSignedIn, limit, refuseWeak, requireUser, startSession, refuseSuspended, toUser, verifyNothing, verifyPassword, type User } from '../lib/auth.js'
import { accountByEmail, addAccount, isGuestLogin, takenBy } from '../lib/accounts.js'
import { checkCode, RESEND_SECONDS, sendCode } from '../lib/email-codes.js'
import { clientIp as ip } from '../lib/geo.js'
import { username } from '../lib/username.js'
import { addGuest, changeGuest, guestByKey, guestDetails } from '../lib/guests.js'
import { parseAddress } from '../lib/bsc.js'
import { handleTaken } from '../lib/handles.js'
import { body, fail, type AppEnv } from '../lib/http.js'

const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email({ message: 'Enter a valid email address' }))
  .refine((v) => !isGuestLogin(v), 'Enter a valid email address')
const contact = z.object({
  email,
  phone: z
    .string()
    .trim()
    .regex(/^\+[1-9]\d{6,14}$/, 'Enter your WhatsApp number with its country code'),
  address: z.string().max(100),
})
const password = z.string().min(8, 'Password must be at least 8 characters').max(200, 'Password is too long')

/** The first approved store remains the default for existing single-store links. */
export async function me(user: User | null) {
  if (!user) return { user: null, store: null, stores: [] }
  const S = schema.stores
  const stores = await db
    .select({ id: S.id, name: S.name, slug: S.slug, about: S.about, logo: S.logo, cover: S.cover, verified: S.verified, badges: S.badges, status: S.status,
      country: S.country, region: S.region, city: S.city,
      allowContact: S.allowContact, application: S.application, reviewNote: S.reviewNote, applicationMessages: S.applicationMessages })
    .from(S).where(and(eq(S.ownerId, user.id), ne(S.status, 'closed')))
    .orderBy(desc(sql`${S.status} = 'approved'`), asc(S.createdAt), asc(S.id))
  return { user, store: stores[0] ?? null, stores }
}

export const auth = new Hono<AppEnv>()
  .get('/me', async (c) => {
    if (c.get('user')) keepSignedIn(c)
    return c.json(await me(c.get('user')))
  })

  .post('/register', async (c) => {
    limit(`register:${ip(c)}`, 10, 60 * 60_000)
    const input = await body(c, z.object({ name: z.string().trim().min(1, 'Enter your name').max(80), username, email, password }))
    if (await handleTaken(input.username)) fail(409, 'That username is taken. Pick another')
    refuseWeak(input.password, input)
    const passwordHash = await hashPassword(input.password)
    const row = await addAccount({ name: input.name, username: input.username, email: input.email, passwordHash }).catch((e) => {
      const taken = takenBy(e)
      if (taken?.includes('email')) fail(409, 'An account with this email already exists. Sign in instead.')
      // two sign-ups racing for the same username: the database's unique index decides
      if (taken) fail(409, 'That username is taken. Pick another')
      throw e
    })
    const user = toUser(row)
    await startSession(c, user.id)
    // The account exists either way; if the mail server is down, the verify page can resend.
    let codeSent = true
    try {
      await sendCode(user)
    } catch (e) {
      console.error('Could not send the verification code', e)
      codeSent = false
    }
    return c.json({ ...(await me(user)), codeSent }, 201)
  })

  .post('/login', async (c) => {
    const input = await body(c, z.object({ email, password: z.string().min(1).max(200) }))
    limit(`login:${ip(c)}`, 30, 15 * 60_000)
    limit(`login:${input.email}`, 8, 15 * 60_000)
    const row = await accountByEmail(input.email)
    const ok = row ? await verifyPassword(input.password, row.passwordHash) : await verifyNothing(input.password)
    if (!row || !ok) fail(401, 'Email or password is wrong')
    refuseSuspended(row)
    await startSession(c, row.id)
    return c.json(await me(toUser(row)))
  })

  /** Emails a new code to the signed-in account. */
  .post('/verify/send', async (c) => {
    const user = requireUser(c)
    if (user.emailVerified) return c.json({ ok: true, alreadyVerified: true })
    limit(`verify-send:${user.id}`, 6, 60 * 60_000)
    try {
      await sendCode(user)
    } catch (e) {
      if (e instanceof HTTPException) throw e
      console.error('Could not send the verification code', e)
      fail(503, 'We couldn’t send the email right now. Try again in a few minutes.')
    }
    return c.json({ ok: true, resendIn: RESEND_SECONDS })
  })

  /** Checks the code the user typed. */
  .post('/verify', async (c) => {
    const user = requireUser(c)
    const input = await body(c, z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code from the email') }))
    if (!user.emailVerified) {
      limit(`verify:${user.id}`, 20, 60 * 60_000)
      await checkCode(user, input.code)
    }
    return c.json(await me({ ...user, emailVerified: true }))
  })

  /** Buying without an account. Called again, it changes what the guest gave before. */
  .get('/guest', async (c) => {
    const user = c.get('user')
    return c.json({ guest: user?.guest ? await guestDetails(user.id) : null })
  })
  .post('/guest', async (c) => {
    const input = await body(c, contact)
    const address = parseAddress(input.address)
    if (!address) fail(422, 'That wallet address isn’t right. Copy it again from your wallet: it starts with 0x and has 42 characters.')
    const user = c.get('user')
    if (user && !user.guest) fail(409, 'You’re signed in already. Load the page again.')
    limit(`guest-mail:${input.email}`, 15, 60 * 60_000)
    if (user) {
      limit(`guest:${user.id}`, 20, 60 * 60_000)
      await changeGuest(user.id, { ...input, address })
      return c.json(await me({ ...user, email: input.email }))
    }
    limit(`guest-new:${ip(c)}`, 20, 60 * 60_000)
    const row = await addGuest({ ...input, address })
    await startSession(c, row.id)
    return c.json(await me({ ...toUser(row), email: input.email }), 201)
  })
  /** The private link from the email. */
  .post('/guest/open', async (c) => {
    limit(`guest-open:${ip(c)}`, 30, 15 * 60_000)
    const { key } = await body(c, z.object({ key: z.string().min(20).max(100) }))
    const person = await guestByKey(key)
    if (!person) fail(404, 'This link doesn’t work. Open it again from the newest email, or write to Support.')
    refuseSuspended(person)
    if (c.get('user')?.id !== person.id) {
      await endSession(c)
      await startSession(c, person.id)
    }
    return c.json({ ok: true })
  })

  .post('/logout', async (c) => {
    await endSession(c)
    return c.json({ ok: true })
  })
