import { randomBytes } from 'node:crypto'
import { leaveChats } from './chat-rooms.js'
import { devicesSignedOut, peopleChanged, roomChanged } from './chat-server.js'
import { and, eq, inArray, ne, notInArray, or, sql } from 'drizzle-orm'
import { db, logins, loginSchema, schema } from '../db/client.js'
import { fail } from './http.js'
import { closeStoreTickets } from './tickets.js'
import { cancelUnpaid } from './orders.js'
import { openPayouts, recordPayouts } from './payouts.js'
import { dropPhoto } from './photos.js'

/*
 * Deleting a store or an account. Anything with order history can't vanish: the
 * other side of the deal still needs its receipt. Those rows are emptied of
 * personal data and hidden instead; everything else is really deleted.
 */
const { payments: PAY, users: U, stores: S, products: P, variants: V, orders: O, orderItems: OI, cartItems: C, wishlist: W } = schema
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** Paid for but not finished: waiting for delivery, or the money is still held. */
const unfinished = or(inArray(OI.status, ['pending', 'to_deliver']), inArray(OI.escrow, ['held', 'disputed']))
const count = sql<number>`count(*)::int`

/** Deletes a store, or closes it for good when it has past orders. Refuses while any order is unfinished. */
export async function removeStore(tx: Tx, id: string) {
  // The lock keeps a checkout from slipping in between the check and the delete.
  await tx.select({ id: S.id }).from(S).where(eq(S.id, id)).for('update')
  const [{ open }] = await tx.select({ open: count }).from(OI).where(and(eq(OI.storeId, id), unfinished))
  if (open) fail(409, `This store has ${open} unfinished ${open === 1 ? 'order' : 'orders'}. Deliver and settle ${open === 1 ? 'it' : 'them'} first.`)
  await closeStoreTickets(tx, id)
  const [{ sold }] = await tx.select({ sold: count }).from(OI).where(eq(OI.storeId, id))
  if (!sold) {
    await tx.delete(S).where(eq(S.id, id))
    return
  }
  const kept = tx.select({ id: OI.productId }).from(OI).where(eq(OI.storeId, id))
  await tx.delete(P).where(and(eq(P.storeId, id), notInArray(P.id, kept)))
  const left = tx.select({ id: P.id }).from(P).where(eq(P.storeId, id))
  await tx.delete(C).where(inArray(C.variantId, tx.select({ id: V.id }).from(V).where(inArray(V.productId, left))))
  await tx.delete(W).where(inArray(W.productId, left))
  await tx.update(P).set({ status: 'draft', updatedAt: new Date() }).where(eq(P.storeId, id))
  await tx.delete(schema.storeFollows).where(eq(schema.storeFollows.storeId, id))
  await tx.delete(schema.categoryRequests).where(eq(schema.categoryRequests.storeId, id))
  await tx
    .update(S)
    // The username becomes free for someone else to use.
    .set({ status: 'closed', slug: `closed-${id}`, about: '', application: '', applicationMessages: [], reviewNote: '', verified: false, badges: [], region: '', city: '', allowContact: false, logo: null, cover: null })
    .where(eq(S.id, id))
}

/** Stops an account from leaving while someone still depends on it. */
async function checkAccount(tx: Tx | typeof db, id: string) {
  const [me] = await tx.select({ role: U.role }).from(U).where(eq(U.id, id))
  if (!me) fail(404, 'Account not found')
  if (me.role === 'admin') {
    const [{ others }] = await tx.select({ others: count }).from(U).where(and(eq(U.role, 'admin'), ne(U.id, id)))
    if (!others) fail(409, 'This is the only admin account, so it can’t be deleted. Make someone else an admin first.')
  }
  const [{ open }] = await tx
    .select({ open: count })
    .from(OI)
    .innerJoin(O, eq(O.id, OI.orderId))
    .where(and(eq(O.buyerId, id), eq(O.status, 'paid'), unfinished))
  if (open) fail(409, `You have ${open} unfinished ${open === 1 ? 'purchase' : 'purchases'}. Wait for delivery and confirm ${open === 1 ? 'it' : 'them'} first.`)
  const [{ sales }] = await tx.select({ sales: count }).from(OI).innerJoin(S, eq(S.id, OI.storeId)).where(and(eq(S.ownerId, id), unfinished))
  if (sales) fail(409, `Your stores have ${sales} unfinished ${sales === 1 ? 'order' : 'orders'}. Deliver and settle ${sales === 1 ? 'it' : 'them'} first.`)
}

/** Deletes an account and its stores. Purchases others need for their records stay under "Deleted user". */
export async function removeAccount(id: string) {
  await checkAccount(db, id)
  await recordPayouts()
  if (await openPayouts(id)) fail(409, 'You still have USDT on its way to you. You can delete your account once it has arrived.')
  const [{ checking }] = await db
    .select({ checking: count })
    .from(PAY)
    .innerJoin(O, eq(O.id, PAY.orderId))
    .where(and(eq(O.buyerId, id), eq(PAY.state, 'review')))
  if (checking) fail(409, 'We’re still checking a payment of yours. You can delete your account after that.')
  const unpaid = await db.select({ id: O.id }).from(O).where(and(eq(O.buyerId, id), eq(O.status, 'pending_payment')))
  for (const o of unpaid) await cancelUnpaid(o.id)
  const photos = [
    ...(await db.select({ a: U.avatar, b: U.cover }).from(U).where(eq(U.id, id))),
    ...(await db.select({ a: S.logo, b: S.cover }).from(S).where(eq(S.ownerId, id))),
    ...(await db.select({ a: P.image, b: sql<null>`null` }).from(P).innerJoin(S, eq(S.id, P.storeId)).where(eq(S.ownerId, id))),
  ].flatMap((r) => [r.a, r.b])
  const gone = await db.transaction(async (tx) => {
    // The lock keeps a new order from this account out until it is gone.
    const [{ uid }] = await tx.select({ uid: U.uid }).from(U).where(eq(U.id, id)).for('update')
    await checkAccount(tx, id)
    for (const s of await tx.select({ id: S.id }).from(S).where(and(eq(S.ownerId, id), ne(S.status, 'closed')))) await removeStore(tx, s.id)

    const [{ bought }] = await tx.select({ bought: count }).from(O).where(eq(O.buyerId, id))
    const [{ closed }] = await tx.select({ closed: count }).from(S).where(eq(S.ownerId, id))
    const { rooms, stays } = await leaveChats(tx, uid)
    if (!bought && !closed && !stays) {
      await tx.delete(U).where(eq(U.id, id))
      return { uid, rooms }
    }
    // What others said about this person goes; what they said keeps its like or dislike without the words.
    await tx.delete(schema.feedback).where(eq(schema.feedback.targetId, id))
    await tx.update(schema.feedback).set({ body: '' }).where(eq(schema.feedback.authorId, id))
    await tx.delete(C).where(eq(C.userId, id))
    await tx.delete(W).where(eq(W.userId, id))
    await tx.delete(schema.storeFollows).where(eq(schema.storeFollows.userId, id))
    await tx.delete(schema.supportThreads).where(eq(schema.supportThreads.userId, id))
    await tx.delete(schema.guests).where(eq(schema.guests.userId, id))
    await tx.delete(schema.payoutWallets).where(eq(schema.payoutWallets.userId, id))
    await tx
      .update(U)
      .set({
        name: 'Deleted user',
        username: `deleted_${randomBytes(5).toString('hex')}`,
        role: 'buyer',
        avatar: null,
        cover: null,
        bio: '',
        lastSeenAt: null,
        deletedAt: new Date(),
      })
      .where(eq(U.id, id))
    return { uid, rooms }
  })
  // The login goes last: should this fail, it opens nothing any more, because the person behind it is gone.
  const { accounts: A, sessions: Sess } = loginSchema
  const devices = await logins.transaction(async (tx) => {
    const ended = await tx.delete(Sess).where(eq(Sess.userId, id)).returning({ id: Sess.deviceId })
    await tx.delete(A).where(eq(A.id, id))
    return ended.map((d) => d.id)
  })
  devicesSignedOut(devices)
  peopleChanged([gone.uid])
  gone.rooms.forEach(roomChanged)
  for (const url of photos) await dropPhoto(url)
}
