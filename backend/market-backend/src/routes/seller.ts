import { countUnits, deposit, hasUnits } from '../lib/delivery-units.js'
import { randomBytes } from 'node:crypto'
import { and, desc, eq, inArray, notInArray, or, sql } from 'drizzle-orm'
import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { db, schema } from '../db/client.js'
import { emailsOf } from '../lib/accounts.js'
import { limit, requireUser, requireVerified } from '../lib/auth.js'
import { sellerEntry, sellerWrites } from '../lib/store-review.js'
import { categoryExists } from '../lib/categories.js'
import { productsByIds, refreshPriceCache } from '../lib/catalog.js'
import { body, fail, slugify, type AppEnv } from '../lib/http.js'
import { notifyAdminEvents } from '../lib/store-events.js'
import { itemFeedback } from '../lib/feedback.js'
import { refundUndelivered } from '../lib/orders.js'
import { itemPayouts, recordPayouts } from '../lib/payouts.js'
import { getFees } from '../lib/market-settings.js'
import { handleTaken } from '../lib/handles.js'
import { dropPhoto, photoUrl, setStorePhoto, stillStored } from '../lib/photos.js'
import { saveUpload, uploadLimit } from '../lib/uploads.js'
import { RESERVED } from '../lib/username.js'
import { removeStore } from '../lib/removal.js'
import { changed, closeTicket, latestTickets, sendTicket, ticketFor } from '../lib/tickets.js'
import { requestCategory, requestInput, sellerRequests, withdrawRequest } from './category-requests.js'

const { stores: S, products: P, variants: V, orderItems: OI, orders: O, users: U } = schema

const line = (max: number) => z.string().trim().min(1).max(max)

const storeInput = z.object({
  allowContact: z.boolean().optional(),
  name: z.string().trim().min(2, 'Store name needs at least 2 characters').max(60),
  about: z.string().trim().max(500).default(''),
})

/** Where the seller is: a country code from the list, then the state and city in words. */
const names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' })
const place = {
  country: z.string().refine((c) => /^[A-Z]{2}$/.test(c) && c !== 'ZZ' && names.of(c) !== undefined, 'Choose your country'),
  region: z.string().trim().min(2, 'Enter your state or region').max(60),
  city: z.string().trim().min(2, 'Enter your city').max(60),
}

const applicationInput = storeInput.extend({
  ...place,
  retryId: z.uuid().optional(),
  /** the store's own username, apart from the owner's: its address is /store/<handle> */
  handle: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9_-]{2,29}$/, 'Store username: 3 to 30 letters, numbers, - or _')
    .refine((v) => !RESERVED.has(v), 'That username is reserved. Pick another'),
  application: z.string().trim().min(20, 'Tell the admins a little more (at least 20 characters)').max(2000),
})

/** Photos of one product, the first one included. */
export const MAX_PHOTOS = 8

const productInput = z
  .object({
    title: z.string().trim().min(3, 'Title needs at least 3 characters').max(140),
    brand: z.string().trim().min(1, 'Enter the brand').max(60),
    category: z.string().trim().min(1, 'Pick a category').max(60),
    region: z.string().trim().max(500).default(''),
    platform: z.string().trim().max(200).nullable().default(null),
    delivery: z.enum(['instant', 'manual']),
    eta: z.string().max(40).default('').transform(readEta),
    variantLabel: z.string().trim().min(1).max(40).default('Option'),
    description: z.string().trim().max(5000).default(''),
    highlights: z.array(line(200)).max(10).default([]),
    redeem: z.array(line(300)).max(12).default([]),
    specs: z
      .array(z.tuple([line(60), line(200)]))
      .max(20)
      .default([]),
    image: z.string().regex(photoUrl, 'Upload the image again').nullable().default(null),
    /** the photos after the first. A page from before there were several doesn't send any: then they stay as they are. */
    images: z
      .array(z.string().regex(photoUrl, 'Upload the image again'))
      .max(MAX_PHOTOS - 1, `A product can have at most ${MAX_PHOTOS} photos`)
      .optional(),
    variants: z
      .array(
        z.object({
          id: z.uuid().optional(),
          label: line(60),
          price: z.number().int().min(1, 'Price must be at least ₹1').max(10_000_000),
          mrp: z.number().int().min(1).max(10_000_000),
          stock: z.number().int().min(0).max(1_000_000),
          /** the stock this seller was looking at when they changed it; orders may have taken some since */
          entries: z.array(z.string().trim().min(1).max(4000)).max(100).default([]),
          stockWas: z.number().int().min(0).optional(),
        }),
      )
      .min(1, 'Add at least one option with a price')
      .max(30),
  })
  .refine((p) => p.variants.every((v) => v.mrp >= v.price), { message: 'MRP can’t be lower than the price', path: ['variants'] })
  // The first photo is in every list, so it is never the one that is missing, and none is there twice.
  .transform((p) => {
    if (!p.images) return p
    const [image = null, ...images] = [...new Set([p.image, ...p.images].filter((x) => x !== null))]
    return { ...p, image, images }
  })

/** "2 hours", as the picker writes it, or nothing. Other words for a time, from an older page, become one; anything else is left out. */
function readEta(text: string) {
  if (/^instant/i.test(text.trim())) return 'Instant'
  const hit = /(\d+)\s*(min|h(?:ou)?rs?|days?)\w*\s*$/i.exec(text.trim())
  if (!hit) return ''
  const [unit, most] = /^m/i.test(hit[2]) ? ['min', 59] as const : /^h/i.test(hit[2]) ? ['hour', 48] as const : ['day', 30] as const
  const n = Math.min(most, Math.max(1, Number(hit[1])))
  return n + ' ' + unit + (unit !== 'min' && n > 1 ? 's' : '')
}

type ProductInput = z.infer<typeof productInput>

/** How many of the `of` units of a paid item go back to the buyer. */
export const refundInput = z.object({
  qty: z.number().int().min(1),
  of: z.number().int().min(1),
  reason: z.string().trim().min(3, 'Tell the buyer why').max(300),
})

/** Never infer the target of an operation when an account owns several stores. */
async function myStore(c: Context<AppEnv>, evenSuspended = false) {
  const userId = requireUser(c).id
  const id = c.req.query('store')
  if (id !== undefined && !z.uuid().safeParse(id).success) fail(400, 'Choose a valid store')
  const [store, other] = await db
    .select({ id: S.id, status: S.status, country: S.country, note: S.reviewNote })
    .from(S)
    .where(and(eq(S.ownerId, userId), id ? eq(S.id, id) : undefined))
    .limit(2)
  if (other) fail(400, 'Choose which store to manage')
  if (!store) fail(403, 'Store unavailable')
  if (evenSuspended && store.status === 'suspended') return store
  if (store.status === 'suspended') fail(403, `This store is suspended: ${store.note}`)
  if (store.status !== 'approved')
    fail(403, store.status === 'pending' ? 'Your store application is still being reviewed' : 'Your store application was not approved')
  return store
}

async function ownProduct(storeId: string, productId: string) {
  if (!z.uuid().safeParse(productId).success) fail(404, 'Listing not found')
  const [p] = await db
    .select()
    .from(P)
    .where(and(eq(P.id, productId), eq(P.storeId, storeId), eq(P.retired, false)))
  if (!p) fail(404, 'Listing not found')
  return p
}

async function uniqueSlug(base: string, table: typeof P | typeof S) {
  const root = slugify(base)
  for (let i = 0; i < 20; i++) {
    const slug = i ? `${root}-${randomBytes(2).toString('hex')}` : root
    const [hit] = await db.select({ id: table.id }).from(table).where(eq(table.slug, slug))
    if (!hit) return slug
  }
  return `${root}-${randomBytes(6).toString('hex')}`
}

const fields = (p: ProductInput) => ({
  title: p.title,
  brand: p.brand,
  category: p.category,
  region: p.region,
  platform: p.platform || null,
  delivery: p.delivery,
  eta: p.eta,
  variantLabel: p.variantLabel,
  description: p.description,
  highlights: p.highlights,
  redeem: p.redeem,
  specs: p.specs,
  image: p.image,
  ...(p.images && { images: p.images }),
})

/** Saves the option list: updates the ones sent back, adds new ones, removes or archives the rest. */
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
/** The seller's own view of their products: with the reason when one was declined. */
async function ownProducts(ids: string[]) {
  const [list, tickets] = await Promise.all([productsByIds(ids), latestTickets('listing', ids)])
  return list.map((p) => ({ ...p, reviewNote: p.reviewState === 'changes' ? (tickets.get(p.id)?.closeReason ?? '') : '' }))
}

async function saveVariants(tx: Tx, productId: string, input: ProductInput, was: ProductInput['delivery'] = input.delivery) {
  const list = input.variants
  const instant = input.delivery === 'instant'
  /** From now on only saved units count: the number the seller typed before has nothing behind it. */
  const recount = instant && was !== 'instant'
  const current = await tx
    .select({ id: V.id, label: V.label })
    .from(V)
    .where(and(eq(V.productId, productId), eq(V.archived, false)))
    .orderBy(V.position)
    .for('update')
  const currentIds = new Set(current.map((v) => v.id))
  const keptIds = list.flatMap((v) => (v.id && currentIds.has(v.id) ? [v.id] : []))
  if (keptIds.length !== list.filter((v) => v.id).length || new Set(keptIds).size !== keptIds.length) fail(409, 'Options changed. Reload this listing.')
  const changed = current.length !== list.length || current.some((v, i) => v.id !== list[i].id || v.label !== list[i].label)
  const dropped = current.map((v) => v.id).filter((id) => !keptIds.includes(id))
  if (dropped.length) {
    if ((instant && !recount) || (await hasUnits(tx, dropped)))
      fail(409, 'Keep options that have saved units, to protect them. Pause the listing instead.')
    const used = new Set((await tx.select({ id: OI.variantId }).from(OI).where(inArray(OI.variantId, dropped))).map((r) => r.id))
    const unused = dropped.filter((id) => !used.has(id))
    if (used.size)
      await tx
        .update(V)
        .set({ archived: true })
        .where(inArray(V.id, [...used]))
    if (unused.length) await tx.delete(V).where(inArray(V.id, unused))
  }
  // Always in the same order, like orders do, so the two never wait for each other. New options come last.
  const rows = list.map((v, position) => ({ ...v, position })).sort((a, b) => ((a.id ?? '~') < (b.id ?? '~') ? -1 : 1))
  for (const v of rows) {
    const row = { label: v.label, price: v.price, mrp: v.mrp, position: v.position, archived: false }
    // Only the seller's own change is added. Writing the number from their form would put units back on sale that
    // buyers reserved while it was open, and the same unit would be sold twice.
    const stock = v.stockWas === undefined ? v.stock : v.stock === v.stockWas ? undefined : sql`greatest(0, ${V.stock} + ${v.stock - v.stockWas}::int)`
    if (!instant && v.entries.length) fail(422, 'Choose instant delivery for saved units')
    const count = v.entries.length
    let id = v.id
    if (id)
      await tx
        .update(V)
        .set({ ...row, stock: instant ? sql`${V.stock} + ${count}::int` : stock })
        .where(eq(V.id, id))
    else
      id = (
        await tx
          .insert(V)
          .values({ ...row, stock: instant ? count : v.stock, productId })
          .returning({ id: V.id })
      )[0].id
    await deposit(tx, id, v.entries)
    if (recount) await countUnits(tx, id)
  }
  await refreshPriceCache(productId, tx)
  return changed
}

/** An uploaded photo that never got into an offer is removed after a day, so it may be gone when a form stayed open. */
async function checkImages(urls: (string | null)[]) {
  for (const url of urls) if (url && !(await stillStored(url))) fail(422, 'Upload the image again')
}
const photosOf = (p: { image: string | null; images?: string[] }) => [p.image, ...(p.images ?? [])]

export const seller = new Hono<AppEnv>()
  /* --------------------------------- Store -------------------------------- */
  /**
   * Applies for a store. It opens only after an admin approves it. A turned-down
   * application can be changed and sent again.
   */
  .post('/store', async (c) => {
    const user = requireVerified(c)
    limit('store-apply:' + user.id, 10, 60000)
    const input = await body(c, applicationInput)
    // Usernames are shared with people, so @name is never two things.
    if (await handleTaken(input.handle, { store: input.retryId })) fail(409, 'That store username is taken. Pick another')
    const values = {
      name: input.name,
      slug: input.handle,
      country: input.country,
      region: input.region,
      city: input.city,
      about: input.about,
      application: input.application,
      status: 'pending' as const,
      reviewNote: '',
      reviewedAt: null,
    }
    const [store] = input.retryId
      ? await db
          .update(S)
          .set({
            ...values,
            applicationMessages: sellerEntry('Changed the application and sent it again.'),
          })
          .where(and(eq(S.id, input.retryId), eq(S.ownerId, user.id), eq(S.status, 'rejected')))
          .returning()
          .catch((error: unknown) => {
            if ((error as { cause?: { code?: string } })?.cause?.code === '23505') fail(409, 'That store username is taken. Pick another')
            throw error
          })
      : await db
          .insert(S)
          .values({ ...values, ownerId: user.id })
          .onConflictDoNothing({ target: S.slug })
          .returning()
    if (!store) fail(409, input.retryId ? 'This application cannot be changed' : 'That store username is taken. Pick another')
    notifyAdminEvents({ kind: 'application', storeId: store.id, storeName: store.name, text: store.application })
    return c.json({ store }, 201)
  })

  .post('/store/:id/answer', sellerWrites)

  .patch('/store', async (c) => {
    const store = await myStore(c)
    const { place: where, ...input } = await body(c, storeInput.extend({ place: z.object(place).optional() }))
    // Stores from before this was asked can add it once. A later move goes through Support.
    if (where && store.country) fail(409, 'To change your country, write to Support')
    const [updated] = await db
      .update(S)
      .set({ ...input, ...where })
      .where(eq(S.id, store.id))
      .returning()
    return c.json({ store: updated })
  })

  /** Deletes one of your stores, open or still an application. Typing its username confirms it. */
  .delete('/store/:id', async (c) => {
    const user = requireUser(c)
    const id = z.uuid().safeParse(c.req.param('id'))
    const [store] = id.success
      ? await db
          .select({ id: S.id, slug: S.slug, status: S.status })
          .from(S)
          .where(and(eq(S.id, id.data), eq(S.ownerId, user.id)))
      : []
    if (!store || store.status === 'closed') fail(404, 'Store not found')
    if (store.status === 'suspended') fail(409, 'A suspended store can’t be deleted. You can appeal the suspension first.')
    const { confirm } = await body(c, z.object({ confirm: z.string().trim().max(60) }))
    if (confirm.replace(/^@/, '').toLowerCase() !== store.slug) fail(422, 'Type the store username exactly to delete it')
    const photos = await db.select({ image: P.image, images: P.images }).from(P).where(eq(P.storeId, store.id))
    const [own] = await db.select({ logo: S.logo, cover: S.cover }).from(S).where(eq(S.id, store.id))
    await db.transaction((tx) => removeStore(tx, store.id))
    for (const url of [...photos.flatMap(photosOf), own.logo, own.cover]) await dropPhoto(url)
    return c.json({ ok: true })
  })

  /* -------------------------- Category requests --------------------------- */
  .get('/category-requests', async (c) => c.json({ requests: await sellerRequests((await myStore(c)).id) }))
  .post('/category-requests', async (c) => {
    const store = await myStore(c)
    await requestCategory(store.id, requireVerified(c).id, await body(c, requestInput))
    return c.json({ requests: await sellerRequests(store.id) }, 201)
  })
  .delete('/category-requests/:id', async (c) => {
    const store = await myStore(c)
    await withdrawRequest(store.id, c.req.param('id'))
    return c.json({ requests: await sellerRequests(store.id) })
  })

  /* ------------------------------- Products ------------------------------- */
  .get('/products', async (c) => {
    const store = await myStore(c)
    const rows = await db
      .select({ id: P.id })
      .from(P)
      .where(and(eq(P.storeId, store.id), eq(P.retired, false)))
      .orderBy(desc(P.updatedAt))
    return c.json({ products: await ownProducts(rows.map((r) => r.id)) })
  })

  .get('/products/:id', async (c) => {
    const store = await myStore(c)
    const p = await ownProduct(store.id, c.req.param('id'))
    const [product] = await ownProducts([p.id])
    return c.json({ product })
  })

  .post('/products', async (c) => {
    const store = await myStore(c)
    const input = await body(c, productInput)
    if (!(await categoryExists(input.category))) fail(422, 'Pick a category')
    await checkImages(photosOf(input))
    const slug = await uniqueSlug(input.title, P)
    const p = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(P)
        .values({ ...fields(input), storeId: store.id, slug, status: 'draft' })
        .returning({ id: P.id })
      await saveVariants(tx, row.id, input)
      return row
    })
    const [product] = await productsByIds([p.id])
    return c.json({ product }, 201)
  })

  .put('/products/:id', async (c) => {
    const store = await myStore(c)
    const p = await ownProduct(store.id, c.req.param('id'))
    const input = await body(c, productInput)
    // A listing may keep a category that was since removed, but can only move into one that exists.
    if (input.category !== p.category && !(await categoryExists(input.category))) fail(422, 'Pick a category')
    const had = photosOf(p)
    await checkImages(photosOf(input).filter((url) => !had.includes(url)))
    await db.transaction(async (tx) => {
      const [old] = await tx
        .select()
        .from(P)
        .where(and(eq(P.id, p.id), eq(P.retired, false)))
        .for('update')
      if (!old || old.status === 'hidden') fail(409, 'Listing unavailable')
      const optionsChanged = await saveVariants(tx, p.id, input, old.delivery)
      const reset =
        optionsChanged ||
        old.category !== input.category ||
        old.title !== input.title ||
        old.brand !== input.brand ||
        old.platform !== (input.platform || null) ||
        old.region !== input.region
      if (!reset && old.reviewState === 'approved' && !input.description) fail(422, 'Describe your product')
      await tx
        .update(P)
        .set({ ...fields(input), reviewVersion: old.reviewVersion + 1, ...(reset ? { status: 'draft' as const, reviewState: 'new' as const } : {}) })
        .where(eq(P.id, p.id))
    })
    const [product] = await ownProducts([p.id])
    for (const url of had) if (!photosOf(product).includes(url)) await dropPhoto(url)
    return c.json({ product })
  })

  .post('/products/:id/status', async (c) => {
    const store = await myStore(c)
    const p = await ownProduct(store.id, c.req.param('id'))
    const { status } = await body(c, z.object({ status: z.enum(['draft', 'active']) }))
    if (p.status === 'hidden') fail(403, 'An admin took this listing down. Contact support to restore it.')
    if (status === 'active' && !(await categoryExists(p.category)))
      fail(422, 'Pick a category before publishing. This listing’s category no longer exists.')
    if (status === 'active' && !p.description.trim()) fail(422, 'Describe the product before submitting it')
    const submit = status === 'active' && p.reviewState !== 'approved'
    /** The seller takes a submission back before an admin has decided. */
    const withdraw = status === 'draft' && p.reviewState === 'pending'
    const from = submit ? await ticketFor(requireUser(c).id) : null
    const ticket = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(P)
        .set({
          status: submit ? 'draft' : status,
          reviewState: submit ? 'pending' : withdraw ? 'new' : p.reviewState,
          reviewVersion: p.reviewVersion + 1,
          updatedAt: new Date(),
        })
        .where(and(eq(P.id, p.id), eq(P.reviewVersion, p.reviewVersion), eq(P.retired, false), eq(P.status, p.status)))
        .returning({ id: P.id })
      if (!updated) fail(409, 'Listing changed. Reload it first.')
      if (withdraw) return closeTicket(tx, 'listing', p.id, '', 'The seller cancelled the review.')
      if (from) return sendTicket(tx, from, 'listing', p.id, 'Listing approval: ' + p.title, `Please review my listing “${p.title}”.`)
    })
    changed(ticket)
    const [product] = await ownProducts([p.id])
    return c.json({ product })
  })

  .delete('/products/:id', async (c) => {
    const store = await myStore(c)
    const p = await ownProduct(store.id, c.req.param('id'))
    const ticket = await db.transaction(async (tx) => {
      const ticket = await closeTicket(tx, 'listing', p.id, '', 'The seller deleted this listing.')
      await tx.update(P).set({ retired: true, status: 'draft', reviewState: 'new', image: null, images: [] }).where(eq(P.id, p.id))
      const [sold] = await tx.select({ id: OI.id }).from(OI).where(eq(OI.productId, p.id)).limit(1)
      if (!sold) await tx.delete(P).where(eq(P.id, p.id))
      else
        await tx.execute(sql`delete from delivery_units d where item_id is null and variant_id in (select id from variants where product_id=${p.id})
        and not exists(select 1 from order_items i where i.variant_id=d.variant_id and i.status='pending')`)
      return ticket
    })
    changed(ticket)
    for (const url of photosOf(p)) await dropPhoto(url)
    return c.json({ ok: true })
  })

  /** The store's own picture and its wide background. */
  .put('/photos/:kind{logo|cover}', uploadLimit, async (c) => {
    const { id } = await myStore(c)
    const kind = c.req.param('kind') as 'logo' | 'cover'
    limit('upload:' + requireUser(c).id, 60, 60 * 60_000)
    const url = await saveUpload(c, kind === 'logo' ? 'avatar' : 'cover', requireUser(c).id)
    await setStorePhoto(id, kind, url)
    return c.json({ url })
  })
  .delete('/photos/:kind{logo|cover}', async (c) => {
    await setStorePhoto((await myStore(c)).id, c.req.param('kind') as 'logo' | 'cover', null)
    return c.json({ url: null })
  })

  .post('/uploads', uploadLimit, async (c) => {
    await myStore(c)
    limit('upload:' + requireUser(c).id, 60, 60 * 60_000)
    return c.json({ url: await saveUpload(c, 'product', requireUser(c).id) }, 201)
  })

  /* -------------------------------- Orders -------------------------------- */
  // Buyers who already paid still get their items, so a suspended store keeps its order list.
  .get('/orders', async (c) => {
    const store = await myStore(c, true)
    const rows = await db
      .select({
        item: OI,
        code: O.code,
        mode: O.mode,
        checkNote: O.checkNote,
        paidAt: O.paidAt,
        buyer: U.name,
        buyerId: U.id,
        buyerUsername: U.username,
        buyerGone: U.deletedAt,
      })
      .from(OI)
      .innerJoin(O, eq(O.id, OI.orderId))
      .innerJoin(U, eq(U.id, O.buyerId))
      .where(and(eq(OI.storeId, store.id), or(notInArray(OI.status, ['pending', 'cancelled']), eq(OI.escrow, 'refunded'))))
      // what is still to deliver comes oldest first, everything else newest first
      .orderBy(sql`${OI.status} = 'to_deliver' desc`, sql`case when ${OI.status} = 'to_deliver' then ${O.paidAt} end asc`, desc(O.paidAt))
      .limit(200)
    const rated = await itemFeedback(
      rows.map((r) => ({ ...r.item, gone: Boolean(r.buyerGone) })),
      'buyer',
    )
    const [payouts, mail] = await Promise.all([
      itemPayouts(
        rows.map((r) => r.item.id),
        'seller',
      ),
      emailsOf(rows.map((r) => r.buyerId)),
    ])
    return c.json({
      items: rows.map((r) => ({
        id: r.item.id,
        code: r.code,
        title: r.item.title,
        variantLabel: r.item.variantLabel,
        qty: r.item.qty,
        price: r.item.price,
        status: r.item.status,
        deliveryNote: r.item.deliveryNote,
        deliveredAt: r.item.deliveredAt?.toISOString() ?? null,
        paidAt: r.paidAt?.toISOString() ?? null,
        mode: r.mode,
        checkNote: r.checkNote,
        /** the seller's half of the fees, and what is left for them */
        fee: r.item.fee + r.item.escrowFee,
        payout: r.item.price * r.item.qty - r.item.fee - r.item.escrowFee,
        escrow: r.item.escrow,
        releaseAt: r.item.releaseAt?.toISOString() ?? null,
        disputeReason: r.item.disputeReason,
        settleNote: r.item.settleNote,
        transfer: payouts.get(r.item.id) ?? null,
        buyer: r.buyer,
        buyerEmail: mail.email(r.buyerId),
        buyerUsername: r.buyerGone ? null : r.buyerUsername,
        feedback: rated.get(r.item.id)!,
      })),
    })
  })

  .post('/orders/items/:id/deliver', async (c) => {
    const store = await myStore(c, true)
    const { note } = await body(c, z.object({ note: z.string().trim().min(1, 'Add the code or handover details').max(4000) }))
    const id = z.uuid().safeParse(c.req.param('id'))
    if (!id.success) fail(404, 'Order item not found')
    const { releaseHours } = await getFees()
    const releaseAt = new Date(Date.now() + releaseHours * 3_600_000).toISOString()
    const [done] = await db
      .update(OI)
      // Held money waits for the buyer from now on; a disputed one waits for an admin.
      .set({
        status: 'delivered',
        deliveryNote: note,
        deliveredAt: new Date(),
        releaseAt: sql`case when ${OI.escrow} = 'held' then ${releaseAt}::timestamptz end`,
      })
      .where(and(eq(OI.id, id.data), eq(OI.storeId, store.id), eq(OI.status, 'to_deliver')))
      .returning({ id: OI.id })
    if (!done) fail(409, 'This item is not waiting for delivery')
    await recordPayouts() // a direct sale is owed to the seller from now on
    return c.json({ ok: true })
  })

  /** The seller doesn't have it, or not all of it: that much goes back to the buyer. */
  .post('/orders/items/:id/refund', async (c) => {
    const store = await myStore(c, true)
    const { qty, of, reason } = await body(c, refundInput)
    const id = z.uuid().safeParse(c.req.param('id'))
    if (!id.success) fail(404, 'Order item not found')
    const problem = await refundUndelivered(id.data, { qty, of, note: reason, storeId: store.id })
    if (problem) fail(409, problem)
    return c.json({ ok: true })
  })
