import { createHash, randomInt, timingSafeEqual } from 'node:crypto'
import { eq, lt, sql } from 'drizzle-orm'
import { logins, loginSchema } from '../db/client.js'
import type { User } from './auth.js'
import { fail } from './http.js'
import { verificationEmail } from './email-templates.js'
import { sendMail } from './mail.js'

const { emailCodes: E, accounts: A } = loginSchema

const CODE_MINUTES = 10
const MAX_ATTEMPTS = 5
export const RESEND_SECONDS = 60

const hash = (userId: string, code: string) => createHash('sha256').update(`${userId}:${code}`).digest('hex')

/** Makes a fresh 6-digit code for this account (replacing any older one) and emails it. */
export async function sendCode(user: User) {
  const [existing] = await logins.select({ sentAt: E.sentAt }).from(E).where(eq(E.userId, user.id))
  if (existing) {
    if (existing.sentAt.getTime() + RESEND_SECONDS * 1000 > Date.now()) fail(429, 'Wait a minute before asking for a new code')
  }
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  const row = { codeHash: hash(user.id, code), expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000), attempts: 0, sentAt: new Date() }
  await logins.insert(E).values({ userId: user.id, ...row }).onConflictDoUpdate({ target: E.userId, set: row })

  await sendMail({ to: user.email, ...verificationEmail({ name: user.name, code, minutes: CODE_MINUTES, expiresAt: row.expiresAt }) })
}

/** Checks a typed code; on a match the account is marked verified and the code is used up. */
export async function checkCode(user: User, code: string) {
  const [row] = await logins.select().from(E).where(eq(E.userId, user.id))
  if (!row || row.expiresAt < new Date()) fail(422, 'This code has expired. Ask for a new one.')
  if (row.attempts >= MAX_ATTEMPTS) fail(429, 'Too many wrong codes. Ask for a new one.')

  const ok = timingSafeEqual(Buffer.from(hash(user.id, code)), Buffer.from(row.codeHash))
  if (!ok) {
    await logins.update(E).set({ attempts: sql`${E.attempts} + 1` }).where(eq(E.userId, user.id))
    fail(422, row.attempts + 1 >= MAX_ATTEMPTS ? 'Too many wrong codes. Ask for a new one.' : 'That code is wrong. Check the email and try again.')
  }
  await logins.transaction(async (tx) => {
    await tx.update(A).set({ emailVerifiedAt: new Date() }).where(eq(A.id, user.id))
    await tx.delete(E).where(eq(E.userId, user.id))
  })
}

export async function pruneCodes() {
  await logins.delete(E).where(lt(E.expiresAt, new Date(Date.now() - 24 * 60 * 60_000)))
}
