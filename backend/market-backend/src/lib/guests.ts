import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { and, eq, inArray, lt, or, sql } from 'drizzle-orm'
import { db, schema } from '../db/client.js'
import { env } from '../env.js'
import { addAccount } from './accounts.js'
import { orderEmail } from './email-templates.js'
import { fail } from './http.js'
import { sendMail } from './mail.js'
import { removeAccount } from './removal.js'
import { siteAddress } from './site-wallet.js'
import { getPay } from './usdt.js'

/*
 * People who buy without signing up. A guest is an account nobody can sign in to: it has no password, and its login has a
 * made-up address. So orders, refunds, disputes and chats work for them like for anyone. What they typed (email, WhatsApp
 * number, refund wallet) is kept with it, and a private link in their email opens their orders on any device.
 */
const { guests: G, orders: O, payments: PAY, payoutWallets: W } = schema

export interface GuestContact { email: string; phone: string; address: string }

const hash = (key: string) => createHash('sha256').update(key).digest('hex')

/** Money has come in, so where a refund goes is settled: someone else who gets hold of the link can't point it elsewhere. */
async function moneyIn(userId: string, on: Pick<typeof db, 'select'> = db) {
  const [row] = await on
    .select({ id: O.id })
    .from(O)
    .leftJoin(PAY, eq(PAY.orderId, O.id))
    .where(and(eq(O.buyerId, userId), or(eq(O.status, 'paid'), inArray(PAY.state, ['review', 'paid', 'late']))))
    .limit(1)
  return Boolean(row)
}

export async function guestDetails(userId: string) {
  const [row] = await db.select({ email: G.email, phone: G.phone, address: W.address }).from(G).leftJoin(W, eq(W.userId, G.userId)).where(eq(G.userId, userId))
  return row ? { ...row, address: row.address ?? '', locked: await moneyIn(userId) } : null
}

async function checkAddress(address: string) {
  if (address === (await getPay()).address || address === (await siteAddress())) fail(422, 'That is the marketplace’s own wallet. Enter yours.')
}

/** Makes a guest and returns the account. */
export async function addGuest({ email, phone, address }: GuestContact) {
  await checkAddress(address)
  const name = 'guest_' + randomBytes(5).toString('hex')
  const account = await addAccount({ name: 'Guest', username: name, email: `${randomUUID()}@guest.invalid`, passwordHash: '' })
  try {
    await db.transaction(async (tx) => {
      await tx.insert(G).values({ userId: account.id, email, phone })
      await tx.insert(W).values({ userId: account.id, address })
    })
  } catch (e) {
    await removeAccount(account.id)
    throw e
  }
  return account
}

export async function changeGuest(userId: string, { email, phone, address }: GuestContact) {
  await checkAddress(address)
  await db.transaction(async (tx) => {
    // The same lock a checkout takes, so no order is made in between.
    await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, userId)).for('update')
    const [now] = await tx.select({ address: W.address }).from(W).where(eq(W.userId, userId))
    if (now?.address !== address) {
      if (await moneyIn(userId, tx)) fail(409, 'You already paid for an order, so the refund wallet can’t be changed here. Write to Support.')
      const values = { address, updatedAt: new Date() }
      await tx.insert(W).values({ userId, ...values }).onConflictDoUpdate({ target: W.userId, set: values })
    }
    await tx.update(G).set({ email, phone }).where(eq(G.userId, userId))
  })
}

/** Emails a guest the private link to their order. It is made new each time, and only its hash is kept. */
export async function mailGuestOrder(userId: string, code: string) {
  const key = randomBytes(32).toString('base64url')
  const [guest] = await db.update(G).set({ keys: sql`array_append(${G.keys}, ${hash(key)})` }).where(eq(G.userId, userId)).returning({ email: G.email })
  // After the "#", so that it is never sent to a server or written into its log.
  if (guest) await sendMail({ to: guest.email, ...orderEmail({ code, link: `${env.appOrigin}/guest/${code}#${key}` }) })
}

/** Whose link this is. */
export async function guestByKey(key: string) {
  const [row] = await db
    .select({ user: schema.users })
    .from(G)
    .innerJoin(schema.users, eq(schema.users.id, G.userId))
    .where(sql`${hash(key)} = any(${G.keys})`)
  return row && !row.user.deletedAt ? row.user : null
}

/** Guests who never ordered anything go once their session is over. */
export async function pruneGuests() {
  const old = await db
    .select({ id: G.userId })
    .from(G)
    .where(and(lt(G.createdAt, new Date(Date.now() - 31 * 86_400_000)), sql`not exists (select 1 from ${O} where ${O.buyerId} = ${G.userId})`))
    .limit(100)
  for (const { id } of old) await removeAccount(id)
}
