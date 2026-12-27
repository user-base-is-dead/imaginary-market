import { randomInt, randomUUID } from 'node:crypto'
import { eq, inArray, sql } from 'drizzle-orm'
import { db, logins, loginSchema, schema } from '../db/client.js'

/*
 * One account is two rows with the same id: the person in the main database, and how they sign in in the credentials
 * database. Everything that has to change both goes through here.
 */
const U = schema.users
const A = loginSchema.accounts

type Person = Omit<typeof U.$inferInsert, 'id' | 'uid'>
type Login = Pick<typeof A.$inferInsert, 'email' | 'passwordHash' | 'emailVerifiedAt'>
export type Account = typeof U.$inferSelect & Pick<typeof A.$inferSelect, 'email' | 'passwordHash' | 'emailVerifiedAt'>

/** A guest's login has a made-up address that no mail can reach; the real one is in "guests". */
export const isGuestLogin = (email: string) => email.endsWith('@guest.invalid')

/** Which rule of the database refused something: "users_username_unique" and the like. */
export function takenBy(e: unknown) {
  const cause = ((e as { cause?: unknown }).cause ?? e) as { code?: string; constraint?: string; constraint_name?: string }
  return cause.code === '23505' ? (cause.constraint ?? cause.constraint_name ?? 'unknown') : null
}

/** Makes an account in both databases, or in none. Throws what `takenBy` reads when the email or username is taken. */
export async function addAccount({ email, passwordHash, emailVerifiedAt = null, ...person }: Person & Login): Promise<Account> {
  const id = randomUUID()
  let signs = false
  try {
    return await db.transaction(async (tx) => {
      const [user] = await tx.insert(U).values({ ...person, id, uid: randomInt(1, 2 ** 48 - 1) }).returning()
      const [login] = await logins.insert(A).values({ id, uid: user.uid, email, passwordHash, emailVerifiedAt }).returning()
      signs = true
      return { ...user, email: login.email, passwordHash, emailVerifiedAt }
    })
  } catch (e) {
    // The main database gave up at the very end: the email must not stay taken.
    if (signs) await logins.delete(A).where(eq(A.id, id))
    throw e
  }
}

/** Someone's whole account, for signing in. Nobody when only one half is left. */
export async function accountByEmail(email: string): Promise<Account | null> {
  const [login] = await logins.select().from(A).where(eq(A.email, email))
  if (!login) return null
  const [user] = await db.select().from(U).where(eq(U.id, login.id))
  return user && !user.deletedAt ? { ...user, email: login.email, passwordHash: login.passwordHash, emailVerifiedAt: login.emailVerifiedAt } : null
}

export async function loginOf(id: string) {
  const [login] = await logins.select().from(A).where(eq(A.id, id))
  return login ?? null
}

/** The addresses of several people. Someone who deleted their account has none any more. */
export async function emailsOf(ids: (string | null)[]) {
  const wanted = [...new Set(ids.filter((id) => id !== null))]
  const rows = wanted.length ? await logins.select({ id: A.id, email: A.email, emailVerifiedAt: A.emailVerifiedAt }).from(A).where(inArray(A.id, wanted)) : []
  const known = new Map(rows.map((r) => [r.id, r]))
  const guests = rows.filter((r) => isGuestLogin(r.email)).map((r) => r.id)
  const reach = new Map(guests.length ? (await db.select().from(schema.guests).where(inArray(schema.guests.userId, guests))).map((g) => [g.userId, g]) : [])
  const email = (id: string | null) => (id && (reach.get(id)?.email ?? known.get(id)?.email)) || 'deleted account'
  return {
    email,
    /** the email, and for a guest the WhatsApp number too */
    contact: (id: string) => [email(id), reach.get(id)?.phone].filter(Boolean).join(' · '),
    verified: (id: string) => Boolean(known.get(id)?.emailVerifiedAt),
  }
}

export async function countUnverified() {
  const [{ n }] = await logins.select({ n: sql<number>`count(*) filter (where ${A.emailVerifiedAt} is null and ${A.email} not like '%@guest.invalid')::int` }).from(A)
  return n
}
