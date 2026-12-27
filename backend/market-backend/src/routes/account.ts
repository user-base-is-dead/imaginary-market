import { and, desc, eq, inArray } from 'drizzle-orm'
import { Hono } from 'hono'
import { parseAddress } from '../lib/bsc.js'
import { siteAddress } from '../lib/site-wallet.js'
import { getPay } from '../lib/usdt.js'
import { z } from 'zod'
import { db, schema } from '../db/client.js'
import { endSession, limit, requireUser, requireVerified, verifyPassword } from '../lib/auth.js'
import { removeAccount } from '../lib/removal.js'
import { username } from '../lib/username.js'
import { productsByIds } from '../lib/catalog.js'
import { tradeSummary } from '../lib/feedback.js'
import { userChanged } from '../lib/chat-server.js'
import { body, fail, type AppEnv } from '../lib/http.js'
import { setUserPhoto } from '../lib/photos.js'
import { saveUpload, uploadLimit } from '../lib/uploads.js'
import { handleTaken } from '../lib/handles.js'

const { cartItems: C, wishlist: W, variants: V, products: P } = schema

export const cartLine = z.object({
  variantId: z.uuid(),
  qty: z.number().int().min(1).max(10),
  playerId: z.string().trim().max(120).default(''),
})

const PW = schema.payoutWallets

export const account = new Hono<AppEnv>()
  /* ------------------------------- Profile -------------------------------- */
  /** Username and display name. The email can only be changed by customer support. */
  .patch('/profile', async (c) => {
    const user = requireUser(c)
    limit(`profile:${user.id}`, 10, 60 * 60_000)
    const input = await body(c, z.object({ username, name: z.string().trim().min(1, 'Enter your name').max(80).default(user.name) }))
    if (input.username === user.username && input.name === user.name) return c.json({ user })
    if (input.username !== user.username && (await handleTaken(input.username, { user: user.id }))) fail(409, 'That username is taken. Pick another')
    try {
      await db.update(schema.users).set(input).where(eq(schema.users.id, user.id))
    } catch (e) {
      const code = (e as { code?: string; cause?: { code?: string } }).code ?? (e as { cause?: { code?: string } }).cause?.code
      if (code === '23505') fail(409, 'That username is taken. Pick another')
      throw e
    }
    await userChanged(user.id)
    return c.json({ user: { ...user, ...input } })
  })

  /** My picture and the wide background behind it. */
  .put('/profile/photos/:kind{avatar|cover}', uploadLimit, async (c) => {
    const user = requireVerified(c)
    const kind = c.req.param('kind') as 'avatar' | 'cover'
    limit('upload:' + user.id, 60, 60 * 60_000)
    const url = await saveUpload(c, kind, user.id)
    await setUserPhoto(user.id, kind, url)
    return c.json({ url })
  })
  .delete('/profile/photos/:kind{avatar|cover}', async (c) => {
    await setUserPhoto(requireUser(c).id, c.req.param('kind') as 'avatar' | 'cover', null)
    return c.json({ url: null })
  })

  /** My own buying and selling at a glance. */
  .get('/profile/summary', async (c) => c.json({ summary: await tradeSummary(requireUser(c).id) }))

  /** Where my USDT goes: money from sales, and refunds. */
  .get('/wallet', async (c) => {
    const [row] = await db.select({ address: PW.address }).from(PW).where(eq(PW.userId, requireUser(c).id))
    return c.json({ address: row?.address ?? null })
  })

  /** Changing it moves where the money goes, so the password is asked again. */
  .put('/wallet', async (c) => {
    const user = requireUser(c)
    limit(`wallet:${user.id}`, 8, 15 * 60_000)
    const input = await body(c, z.object({ address: z.string().max(100), password: z.string().min(1, 'Enter your password').max(200) }))
    const address = parseAddress(input.address)
    if (!address) fail(422, 'That address isn’t right. Copy it again from your wallet: it starts with 0x and has 42 characters.')
    if (address === (await getPay()).address || address === (await siteAddress())) fail(422, 'That is the marketplace’s own wallet. Enter yours.')
    const [row] = await db.select({ hash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, user.id))
    if (!row || !(await verifyPassword(input.password, row.hash))) fail(403, 'That password is wrong')
    const values = { address, updatedAt: new Date() }
    await db.insert(PW).values({ userId: user.id, ...values }).onConflictDoUpdate({ target: PW.userId, set: values })
    await userChanged(user.id)
    return c.json({ address })
  })

  /** Deletes the signed-in account and its stores. The password proves it is really the owner. */
  .delete('/profile', async (c) => {
    const user = requireUser(c)
    limit(`profile-delete:${user.id}`, 6, 15 * 60_000)
    const { password } = await body(c, z.object({ password: z.string().min(1, 'Enter your password').max(200) }))
    const [row] = await db.select({ hash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, user.id))
    if (!row || !(await verifyPassword(password, row.hash))) fail(403, 'That password is wrong')
    await removeAccount(user.id)
    await endSession(c, 'shop')
    if (c.get('admin')?.id === user.id) await endSession(c, 'admin')
    return c.json({ ok: true })
  })

  /* --------------------------------- Cart --------------------------------- */
  .get('/cart', async (c) => {
    const user = requireUser(c)
    const lines = await db.select({ variantId: C.variantId, qty: C.qty, playerId: C.playerId }).from(C).where(eq(C.userId, user.id))
    return c.json({ lines })
  })

  /** Replaces the whole cart. The client owns the cart's shape; the server keeps a copy per account. */
  .put('/cart', async (c) => {
    const user = requireUser(c)
    const { lines } = await body(c, z.object({ lines: z.array(cartLine).max(50) }))
    const merged = new Map<string, z.infer<typeof cartLine>>()
    for (const l of lines) {
      const key = `${l.variantId}|${l.playerId}`
      const prev = merged.get(key)
      merged.set(key, { ...l, qty: Math.min(10, (prev?.qty ?? 0) + l.qty) })
    }
    const wanted = [...merged.values()]
    const known = wanted.length ? new Set((await db.select({ id: V.id }).from(V).where(inArray(V.id, wanted.map((l) => l.variantId)))).map((r) => r.id)) : new Set()
    const keep = wanted.filter((l) => known.has(l.variantId))
    await db.transaction(async (tx) => {
      await tx.delete(C).where(eq(C.userId, user.id))
      if (keep.length) await tx.insert(C).values(keep.map((l) => ({ ...l, userId: user.id })))
    })
    return c.json({ lines: keep })
  })

  /* ------------------------------- Wishlist ------------------------------- */
  .get('/wishlist', async (c) => {
    const user = requireUser(c)
    const rows = await db.select({ productId: W.productId }).from(W).where(eq(W.userId, user.id)).orderBy(desc(W.createdAt))
    const ids = rows.map((r) => r.productId)
    const products = (await productsByIds(ids)).filter((p) => p.status === 'active' && p.variants.length)
    return c.json({ ids, products })
  })

  .put('/wishlist/:productId', async (c) => {
    const user = requireUser(c)
    const productId = z.uuid().safeParse(c.req.param('productId'))
    if (productId.success) {
      const [exists] = await db.select({ id: P.id }).from(P).where(eq(P.id, productId.data))
      if (exists) await db.insert(W).values({ userId: user.id, productId: productId.data }).onConflictDoNothing()
    }
    return c.json({ ok: true })
  })

  .delete('/wishlist/:productId', async (c) => {
    const user = requireUser(c)
    const productId = z.uuid().safeParse(c.req.param('productId'))
    if (productId.success) await db.delete(W).where(and(eq(W.userId, user.id), eq(W.productId, productId.data)))
    return c.json({ ok: true })
  })
