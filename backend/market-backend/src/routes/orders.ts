import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { db, schema } from '../db/client.js'
import { env } from '../env.js'
import { limit, requireBuyer, requireUser } from '../lib/auth.js'
import { body, fail, type AppEnv } from '../lib/http.js'
import { cancelUnpaid, inStockOrder, markPaid, MAX_UNPAID, orderCode, orderView, settle } from '../lib/orders.js'
import { isRatable } from '../lib/feedback.js'
import { feesFor } from '../lib/fees.js'
import { orderChat, orderOfChat, writeAsBuyer } from '../lib/order-chats.js'
import { mailGuestOrder } from '../lib/guests.js'
import { getFees } from '../lib/market-settings.js'
import { claimPayment, getPay, getPayment, isPaymentBusy, openPayment, paymentView } from '../lib/usdt.js'
import { cartLine } from './account.js'

const { orders: O, orderItems: OI, variants: V, products: P, stores: S, cartItems: C } = schema

class CheckoutError extends Error {}

async function ownOrder(userId: string, code: string) {
  const [o] = await db
    .select({ id: O.id, status: O.status, total: O.total, createdAt: O.createdAt })
    .from(O)
    .where(and(eq(O.code, code), eq(O.buyerId, userId)))
  if (!o) fail(404, 'Order not found')
  return o
}

async function ownItem(userId: string, id: string) {
  if (!z.uuid().safeParse(id).success) fail(404, 'Order item not found')
  const [row] = await db
    .select({ item: { id: OI.id, status: OI.status }, order: O.id })
    .from(OI)
    .innerJoin(O, eq(O.id, OI.orderId))
    .where(and(eq(OI.id, id), eq(O.buyerId, userId)))
  if (!row) fail(404, 'Order item not found')
  return row
}

const paymentMode = () => process.env.NODE_ENV === 'test' ? env.paymentMode : 'off'

export const orders = new Hono<AppEnv>()
  .get('/config', async (c) => c.json({ paymentMode: (await getPay()).on ? 'usdt' : paymentMode(), fees: await getFees() }))

  .get('/orders', async (c) => {
    const user = requireUser(c)
    const rows = await db.select({ id: O.id }).from(O).where(eq(O.buyerId, user.id)).orderBy(desc(O.createdAt)).limit(100)
    return c.json({ orders: await orderView(rows.map((r) => r.id), true) })
  })

  .get('/orders/:code', async (c) => {
    const user = requireUser(c)
    const o = await ownOrder(user.id, c.req.param('code'))
    const [order] = await orderView([o.id], true)
    return c.json({ order })
  })

  /** Places an order from cart lines. Stock is reserved now and released if it isn't paid in time. */
  .post('/orders', async (c) => {
    const user = requireBuyer(c)
    if (user.guest) limit('guest-order:' + user.id, 15, 60 * 60_000)
    /** Anyone can be a guest, so they may hold less stock without paying. */
    const mayWait = user.guest ? 2 : MAX_UNPAID
    const { lines, currency, mode, checkNote, key, expect } = await body(
      c,
      z.object({
        lines: z.array(cartLine).min(1, 'Your cart is empty').max(50),
        currency: z.enum(['INR', 'USD', 'USDT']).default('INR'),
        /** required, so nobody ends up in the risky mode without choosing it */
        mode: z.enum(['direct', 'escrow'], { message: 'Choose escrow or direct buy' }),
        checkNote: z.string().trim().max(1000).default(''),
        /** the same for every try of one checkout: asking again gives the same order */
        key: z.uuid().optional(),
        /** the total the buyer saw, in rupees */
        expect: z.number().int().optional(),
      }),
    )
    // No wallet to pay into, so an order could never be paid.
    if (paymentMode() === 'off' && !(await getPay()).on) fail(503, 'This shop can’t take payments yet. Your cart is kept, so try again later.')
    const ids = [...new Set(lines.map((l) => l.variantId))]
    const fees = await getFees()
    let orderId: string
    let made = false
    try {
      orderId = await db.transaction(async (tx) => {
        // One checkout at a time for each person, so two tabs can't both slip through the checks below.
        await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, user.id)).for('update')
        if (key) {
          const [same] = await tx.select({ id: O.id }).from(O).where(and(eq(O.buyerId, user.id), eq(O.requestKey, key)))
          if (same) return same.id
        }
        const [{ unpaid }] = await tx.select({ unpaid: sql<number>`count(*)::int` }).from(O).where(and(eq(O.buyerId, user.id), eq(O.status, 'pending_payment')))
        if (unpaid >= mayWait) throw new CheckoutError(`You have ${mayWait} unpaid orders. Pay or cancel one of them first.`)
        const rows = await tx
          .select({ v: V, p: P, ownerId: S.ownerId, storeStatus: S.status })
          .from(V)
          .innerJoin(P, eq(P.id, V.productId))
          .innerJoin(S, eq(S.id, P.storeId))
          .where(inArray(V.id, ids))
          // so a store can't be deleted halfway through this checkout
          .for('share', { of: S })
        const byId = new Map(rows.map((r) => [r.v.id, r]))
        const items = lines.map((l) => {
          const r = byId.get(l.variantId)
          if (!r || r.v.archived || r.p.status !== 'active' || r.storeStatus !== 'approved') throw new CheckoutError('Something in your cart is no longer available. Remove it and try again.')
          if (r.ownerId === user.id) throw new CheckoutError(`You can’t buy your own listing (${r.p.title}).`)
          if (r.p.playerId && !l.playerId) throw new CheckoutError(`${r.p.title} needs your ${r.p.playerId.label}.`)
          return { ...l, r, ...feesFor(r.v.price * l.qty, mode, fees) }
        })
        const total = items.reduce((n, it) => n + it.r.v.price * it.qty + it.fee + it.escrowFee, 0)
        if (expect !== undefined && expect !== total) throw new CheckoutError('A price changed while you were shopping. Check the new total and order again.')
        const [order] = await tx.insert(O).values({ code: orderCode(), requestKey: key, buyerId: user.id, total, currency, mode, checkNote: mode === 'escrow' ? checkNote : '' }).returning({ id: O.id })
        for (const it of inStockOrder(items)) {
          // conditional decrement: two buyers can't both take the last unit
          const [left] = await tx
            .update(V)
            .set({ stock: sql`${V.stock} - ${it.qty}` })
            .where(and(eq(V.id, it.variantId), gte(V.stock, it.qty)))
            .returning({ id: V.id })
          if (!left) {
            // as it is now, not as it was a moment ago when this checkout began
            const [now] = await tx.select({ stock: V.stock }).from(V).where(eq(V.id, it.variantId))
            const name = `${it.r.p.title} · ${it.r.v.label}`
            throw new CheckoutError(now?.stock ? `Only ${now.stock} left of ${name}. Lower the quantity and try again.` : `${name} just sold out. Remove it and try again.`)
          }
          await tx.insert(OI).values({
            orderId: order.id,
            productId: it.r.p.id,
            variantId: it.variantId,
            storeId: it.r.p.storeId,
            title: it.r.p.title,
            variantLabel: it.r.v.label,
            price: it.r.v.price,
            mrp: it.r.v.mrp,
            qty: it.qty,
            fee: it.fee,
            escrowFee: it.escrowFee,
            playerId: it.playerId || null,
          })
        }
        await tx.delete(C).where(eq(C.userId, user.id))
        made = true
        return order.id
      })
    } catch (e) {
      if (e instanceof CheckoutError) fail(409, e.message)
      throw e
    }
    const [order] = await orderView([orderId], true)
    // Nobody waits for the mail server.
    if (user.guest && made) void mailGuestOrder(user.id, order.code).catch((e) => console.error('Could not email a guest their order', e))
    return c.json({ order }, 201)
  })

  /** Test payments only: marks the order paid without charging anyone. Refused as soon as real payments are on. */
  .post('/orders/:code/pay-test', async (c) => {
    const user = requireUser(c)
    if (paymentMode() !== 'test' || (await getPay()).on) fail(403, 'Test payments are turned off')
    const o = await ownOrder(user.id, c.req.param('code'))
    if (o.status !== 'pending_payment' || !(await markPaid(o.id, `test-${Date.now()}`))) fail(409, 'This order can no longer be paid')
    const [order] = await orderView([o.id], true)
    return c.json({ order })
  })

  /** The USDT payment of an order: the exact amount and address, made on first asking while it is unpaid. */
  .post('/orders/:code/usdt', async (c) => {
    const o = await ownOrder(requireUser(c).id, c.req.param('code'))
    const payment = o.status === 'pending_payment' ? await openPayment(o) : await getPayment(o.id)
    return c.json({ payment: payment ? await paymentView(payment, o) : null })
  })

  /** Paid, but not recognized by itself: the buyer names the transaction. */
  .post('/orders/:code/usdt/claim', async (c) => {
    const user = requireUser(c)
    limit('usdt-claim:' + user.id, 12, 10 * 60_000)
    const { hash } = await body(c, z.object({ hash: z.string().trim().toLowerCase().regex(/^0x[0-9a-f]{64}$/, 'Paste the full transaction ID. It starts with 0x.') }))
    const o = await ownOrder(user.id, c.req.param('code'))
    const payment = await getPayment(o.id)
    if (!payment) fail(404, 'Order not found')
    await claimPayment(payment, hash)
    return c.json({ payment: await paymentView((await getPayment(o.id))!, await ownOrder(user.id, c.req.param('code'))) })
  })

  /** Escrow: the buyer has what they paid for, so the seller gets the held money. */
  .post('/orders/items/:id/confirm', async (c) => {
    const { item, order } = await ownItem(requireUser(c).id, c.req.param('id'))
    if (item.status !== 'delivered') fail(409, 'The seller hasn’t delivered this yet')
    if (!(await settle(item.id, ['held', 'disputed'], 'released', null))) fail(409, 'This payment is already settled')
    return c.json({ order: (await orderView([order], true))[0] })
  })

  /** Escrow: stops the money and calls an admin in. */
  .post('/orders/items/:id/dispute', async (c) => {
    const user = requireUser(c)
    limit('dispute:' + user.id, 10, 3_600_000)
    const { reason } = await body(c, z.object({ reason: z.string().trim().min(15, 'Describe the problem (at least 15 characters)').max(2000) }))
    const { item, order } = await ownItem(user.id, c.req.param('id'))
    const [done] = await db
      .update(OI)
      .set({ escrow: 'disputed', disputeReason: reason, releaseAt: null })
      .where(and(eq(OI.id, item.id), eq(OI.escrow, 'held')))
      .returning({ id: OI.id })
    if (!done) fail(409, 'This payment is already settled or under review')
    // Buyer, seller and the team talk about it in one place, starting with what the buyer wrote. The money is stopped and the
    // reason kept with the order either way, so chats that are off don't stand in the way.
    await writeAsBuyer(item.id, user.id, reason).catch(() => undefined)
    return c.json({ order: (await orderView([order], true))[0] })
  })

  /** What the chat about a bought item shows of the order, to its buyer and its seller. */
  .get('/orders/items/:id', async (c) => {
    const id = c.req.param('id')
    if (!z.uuid().safeParse(id).success) fail(404, 'Order item not found')
    return c.json(await orderOfChat(id, requireUser(c).id))
  })

  /** The chat with the other side of a bought item. Made on the first ask. */
  .post('/orders/items/:id/chat', async (c) => {
    const user = requireUser(c)
    limit('order-chat:' + user.id, 60, 3_600_000)
    const id = c.req.param('id')
    if (!z.uuid().safeParse(id).success) fail(404, 'Order item not found')
    return c.json({ chat: await orderChat(id, user.id) })
  })

  /** Like or dislike the other side of a deal. Sending again replaces it. */
  .put('/orders/items/:id/feedback', async (c) => {
    const user = requireUser(c)
    limit('feedback:' + user.id, 30, 3_600_000)
    const input = await body(c, z.object({ positive: z.boolean(), body: z.string().trim().max(500, 'Keep it under 500 characters').default('') }))
    const id = z.uuid().safeParse(c.req.param('id'))
    if (!id.success) fail(404, 'Order item not found')
    const [row] = await db
      .select({ status: OI.status, escrow: OI.escrow, buyerId: O.buyerId, ownerId: S.ownerId })
      .from(OI)
      .innerJoin(O, eq(O.id, OI.orderId))
      .innerJoin(S, eq(S.id, OI.storeId))
      .where(eq(OI.id, id.data))
    if (!row || (row.buyerId !== user.id && row.ownerId !== user.id)) fail(404, 'Order item not found')
    // the buyer rates the seller, and the store's owner rates the buyer
    const [side, targetId] = row.buyerId === user.id ? (['seller', row.ownerId] as const) : (['buyer', row.buyerId] as const)
    if (!isRatable(row)) fail(409, 'You can leave feedback once this order is finished')
    const [other] = await db.select({ deletedAt: schema.users.deletedAt }).from(schema.users).where(eq(schema.users.id, targetId))
    if (!other || other.deletedAt) fail(409, 'That account was deleted, so you can’t leave feedback')
    const values = { ...input, authorId: user.id, targetId }
    await db
      .insert(schema.feedback)
      .values({ ...values, itemId: id.data, side })
      .onConflictDoUpdate({ target: [schema.feedback.itemId, schema.feedback.side], set: { ...values, createdAt: new Date() } })
    return c.json({ feedback: { canRate: true, mine: input } })
  })

  .post('/orders/:code/cancel', async (c) => {
    const user = requireUser(c)
    const o = await ownOrder(user.id, c.req.param('code'))
    if (await isPaymentBusy(o.id)) fail(409, 'We’re checking your payment, so this order can’t be canceled now')
    if (!(await cancelUnpaid(o.id))) fail(409, 'Only unpaid orders can be cancelled here')
    const [order] = await orderView([o.id], true)
    return c.json({ order })
  })
