import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { db, schema } from '../db/client.js'
import { requireUser } from '../lib/auth.js'
import { categoryExists, listCategories } from '../lib/categories.js'
import { followedProducts, homeShelves, listProducts, productsByIds, publicUser, recommended, searchStores, searchUsers, suggest, visible, type SearchScope, type SortKey } from '../lib/catalog.js'
import { feedbackPage } from '../lib/feedback.js'
import { body, fail, type AppEnv } from '../lib/http.js'
import { remember, sameForAll } from '../lib/shared-cache.js'

const { products: P, reviews: R, users: U, orderItems: OI, orders: O } = schema

const SCOPES: SearchScope[] = ['all', 'products', 'stores', 'users']
const SORTS: SortKey[] = ['relevance', 'popular', 'price-asc', 'price-desc', 'newest', 'discount', 'rating']
const list = (v?: string) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 30) : undefined)
/** A number from the address bar. Anything that isn't one, or is negative, counts as not given. */
const num = (v: string | undefined, max: number) => {
  const n = v == null || v.trim() === '' ? NaN : Number(v)
  return Number.isFinite(n) && n >= 0 ? Math.min(max, n) : undefined
}
/** The same, as a whole number: the columns these are compared with are integers. */
const int = (v: string | undefined, max: number) => {
  const n = num(v, max)
  return n === undefined ? undefined : Math.round(n)
}
const MAX_PRICE = 2_000_000_000
const REVIEWS_A_PAGE = 10
/** One page of a product's reviews, newest first. */
async function reviewsOf(productId: string, page = 1) {
  const rows = await db
    .select({ id: R.id, rating: R.rating, title: R.title, body: R.body, createdAt: R.createdAt, author: U.name })
    .from(R)
    .innerJoin(U, eq(U.id, R.userId))
    .where(eq(R.productId, productId))
    .orderBy(desc(R.createdAt), desc(R.id))
    .limit(REVIEWS_A_PAGE)
    .offset((page - 1) * REVIEWS_A_PAGE)
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }))
}
async function bySlug(slug: string) {
  const [row] = await db.select({ id: P.id }).from(P).where(and(eq(P.slug, slug), visible()))
  return row ? (await productsByIds([row.id]))[0] : undefined
}

/** A buyer can review a product once something they bought from it has been delivered. */
async function hasDelivered(userId: string, productId: string) {
  const [row] = await db
    .select({ id: OI.id })
    .from(OI)
    .innerJoin(O, eq(O.id, OI.orderId))
    .where(and(eq(O.buyerId, userId), eq(OI.productId, productId), eq(OI.status, 'delivered')))
    .limit(1)
  return Boolean(row)
}

/** A product's page, without what only the visitor's own account decides. */
async function productPage(slug: string) {
  const product = await bySlug(slug)
  if (!product) fail(404, 'This listing doesn’t exist or was taken down')
  const [reviews, histogram, relatedIds] = await Promise.all([
    reviewsOf(product.id),
    db.select({ rating: R.rating, n: sql<number>`count(*)::int` }).from(R).where(eq(R.productId, product.id)).groupBy(R.rating),
    db
      .select({ id: P.id })
      .from(P)
      .where(and(visible(), sql`${P.id} <> ${product.id}`, sql`(${P.category} = ${product.category} or ${P.brand} = ${product.brand})`))
      .orderBy(desc(sql`${P.brand} = ${product.brand}`), desc(P.soldCount), desc(P.createdAt))
      .limit(14),
  ])
  const [seller] = await db.select({ logo: schema.stores.logo, since: schema.stores.createdAt }).from(schema.stores).where(eq(schema.stores.id, product.store.id))
  const breakdown = [5, 4, 3, 2, 1].map((stars) => histogram.find((h) => h.rating === stars)?.n ?? 0)
  return {
    product,
    seller: { logo: seller?.logo ?? null, since: seller?.since.toISOString() ?? product.createdAt },
    reviews,
    breakdown,
    related: await productsByIds(relatedIds.map((r) => r.id)),
  }
}

async function storePage(slug: string) {
  const S = schema.stores
  const [store] = await db
    .select({ id: S.id, name: S.name, slug: S.slug, about: S.about, logo: S.logo, cover: S.cover, verified: S.verified, badges: S.badges, country: S.country, status: S.status, createdAt: S.createdAt, allowContact: S.allowContact })
    .from(S)
    .where(and(eq(S.slug, slug), eq(S.status, 'approved')))
  if (!store) fail(404, 'This store doesn’t exist')
  const F = schema.storeFollows
  const [[stats], [delivered], [followers], [owner]] = await Promise.all([
    db
      .select({
        live: sql<number>`count(*) filter (where ${P.status} = 'active')::int`,
        sold: sql<number>`coalesce(sum(${P.soldCount}), 0)::int`,
        stars: sql<number>`coalesce(sum(${P.ratingSum}), 0)::int`,
        reviews: sql<number>`coalesce(sum(${P.ratingCount}), 0)::int`,
      })
      .from(P)
      .where(eq(P.storeId, store.id)),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(OI)
      .where(and(eq(OI.storeId, store.id), eq(OI.status, 'delivered'))),
    db.select({ n: sql<number>`count(*)::int` }).from(F).where(eq(F.storeId, store.id)),
    // the owner's public username: their profile and the store link to each other
    db.select({ username: U.username }).from(schema.stores).innerJoin(U, eq(U.id, schema.stores.ownerId)).where(eq(schema.stores.id, store.id)),
  ])
  return {
    store: { ...store, createdAt: store.createdAt.toISOString(), owner: owner?.username ?? null },
    stats: {
      followers: followers.n,
      live: stats.live,
      sold: stats.sold,
      delivered: delivered.n,
      reviews: stats.reviews,
      rating: stats.reviews ? Math.round((stats.stars / stats.reviews) * 10) / 10 : 0,
    },
  }
}

export const catalog = new Hono<AppEnv>()
  /** The categories admins have created, in their order. */
  .get('/categories', sameForAll(), async (c) => {
    c.header('Cache-Control', 'no-store')
    return c.json({ categories: (await listCategories()).map(({ position: _, ...cat }) => cat) })
  })

  .get('/products', sameForAll((c) => c.req.query('following') !== '1'), async (c) => {
    const q = c.req.query()
    const category = q.category ? q.category.slice(0, 60) : undefined
    if (category && !(await categoryExists(category))) fail(404, 'No such category')
    // A range typed the wrong way round means the same range.
    let minPrice = int(q.min, MAX_PRICE)
    let maxPrice = int(q.max, MAX_PRICE)
    if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) [minPrice, maxPrice] = [maxPrice, minPrice]
    return c.json(
      await listProducts({
        category,
        store: q.store || undefined,
        // the Following tab: a signed-out visitor follows no one, so nothing matches
        followedBy: q.following === '1' ? (c.get('user')?.id ?? '00000000-0000-0000-0000-000000000000') : undefined,
        q: q.q?.slice(0, 120) || undefined,
        deals: q.deals === '1',
        brands: list(q.brand),
        regions: list(q.region),
        delivery: q.delivery === 'instant' || q.delivery === 'manual' ? q.delivery : undefined,
        minPrice,
        maxPrice,
        minRating: num(q.rating, 5),
        minOff: int(q.off, 100),
        sort: SORTS.find((s) => s === q.sort),
        page: int(q.page, 100_000),
      }),
    )
  })

  .get('/products/:slug', async (c) => {
    const slug = c.req.param('slug').slice(0, 200)
    const user = c.get('user')
    const page = await remember('product:' + slug, () => productPage(slug))
    const [mine, delivered] = await Promise.all([
      user ? db.select({ rating: R.rating, title: R.title, body: R.body }).from(R).where(and(eq(R.productId, page.product.id), eq(R.userId, user.id))) : [],
      user ? hasDelivered(user.id, page.product.id) : false,
    ])
    return c.json({ ...page, review: { mine: mine[0] ?? null, canReview: delivered } })
  })

  .get('/products/:slug/reviews', sameForAll(), async (c) => {
    const [row] = await db.select({ id: P.id }).from(P).where(and(eq(P.slug, c.req.param('slug')), visible()))
    if (!row) fail(404, 'This listing doesn’t exist or was taken down')
    const total = await db.$count(R, eq(R.productId, row.id))
    const pages = Math.max(1, Math.ceil(total / REVIEWS_A_PAGE))
    const page = Math.min(pages, Math.max(1, int(c.req.query('page'), 100_000) ?? 1))
    return c.json({ reviews: await reviewsOf(row.id, page), total, page, pages })
  })

  .post('/products/:slug/reviews', async (c) => {
    const user = requireUser(c)
    const product = await bySlug(c.req.param('slug'))
    if (!product) fail(404, 'This listing doesn’t exist or was taken down')
    if (!(await hasDelivered(user.id, product.id))) fail(403, 'You can review this once an order of it has been delivered to you')
    const input = await body(
      c,
      z.object({
        rating: z.number().int().min(1).max(5),
        title: z.string().trim().min(1, 'Add a short title').max(120),
        body: z.string().trim().max(4000).default(''),
      }),
    )
    await db.transaction(async (tx) => {
      const [old] = await tx.select({ rating: R.rating }).from(R).where(and(eq(R.productId, product.id), eq(R.userId, user.id)))
      if (old) {
        await tx.update(R).set(input).where(and(eq(R.productId, product.id), eq(R.userId, user.id)))
        await tx.update(P).set({ ratingSum: sql`${P.ratingSum} + ${input.rating - old.rating}` }).where(eq(P.id, product.id))
      } else {
        await tx.insert(R).values({ ...input, productId: product.id, userId: user.id })
        await tx
          .update(P)
          .set({ ratingSum: sql`${P.ratingSum} + ${input.rating}`, ratingCount: sql`${P.ratingCount} + 1` })
          .where(eq(P.id, product.id))
      }
    })
    return c.json({ ok: true })
  })

  /** A store's public profile: who they are and how they have done, for the store page buyers see. */
  .get('/stores/:slug', async (c) => {
    const slug = c.req.param('slug').slice(0, 200)
    const page = await remember('store:' + slug, () => storePage(slug))
    const viewer = c.get('user')
    const F = schema.storeFollows
    const [mine] = viewer ? await db.select({ x: F.userId }).from(F).where(and(eq(F.storeId, page.store.id), eq(F.userId, viewer.id))) : []
    return c.json({ ...page, following: Boolean(mine) })
  })

  .get('/search/suggest', sameForAll(), async (c) => {
    const scope = SCOPES.find((s) => s === c.req.query('scope')) ?? 'all'
    return c.json(await suggest(c.req.query('q')?.slice(0, 120) ?? '', scope))
  })

  /** What the search box shows before anything is typed. */
  .get('/search/recommended', sameForAll((c) => !c.get('user')), async (c) => {
    const scope = SCOPES.find((s) => s === c.req.query('scope')) ?? 'all'
    return c.json(await recommended(scope, c.get('user')?.id))
  })

  /** Stores whose name matches, for the Stores tab of search. */
  .get('/search/stores', sameForAll(), async (c) =>
    c.json(await searchStores(c.req.query('q')?.slice(0, 120) ?? '', { page: Math.max(1, int(c.req.query('page'), 50) ?? 1) })),
  )

  /** People by username, for the Users tab of search. */
  .get('/search/users', sameForAll(), async (c) =>
    c.json(await searchUsers(c.req.query('q')?.slice(0, 120) ?? '', { page: Math.max(1, int(c.req.query('page'), 50) ?? 1) })),
  )

  /** Someone's public page. Only the username and public activity: never their name or email. */
  .get('/users/:username', sameForAll(), async (c) => {
    const user = await publicUser(c.req.param('username').slice(0, 40))
    if (!user) fail(404, 'No one has that username')
    return c.json({ user })
  })

  /** What others said about a person as a seller or as a buyer. */
  .get('/users/:username/feedback', sameForAll(), async (c) => {
    const [user] = await db
      .select({ id: U.id })
      .from(U)
      .where(and(eq(U.username, c.req.param('username').slice(0, 40).toLowerCase()), isNull(U.deletedAt)))
    if (!user) fail(404, 'No one has that username')
    const side = c.req.query('side')
    if (side !== 'seller' && side !== 'buyer') fail(400, 'Choose seller or buyer')
    return c.json(await feedbackPage(user.id, side, Math.max(1, int(c.req.query('page'), 100_000) ?? 1)))
  })

  .get('/home', async (c) => {
    c.header('Cache-Control', 'private, no-store')
    const user = c.get('user')
    const shelves = await remember('home', homeShelves)
    return c.json({ following: user ? await followedProducts(user.id) : [], ...shelves })
  })

  /** Follows or unfollows a store; its products then come first in the Following tab. */
  .post('/stores/:slug/follow', async (c) => {
    const user = requireUser(c)
    const { follow } = await body(c, z.object({ follow: z.boolean() }))
    const [store] = await db
      .select({ id: schema.stores.id, ownerId: schema.stores.ownerId })
      .from(schema.stores)
      .where(and(eq(schema.stores.slug, c.req.param('slug')), eq(schema.stores.status, 'approved')))
    if (!store) fail(404, 'This store doesn’t exist')
    if (store.ownerId === user.id) fail(400, 'You can’t follow your own store')
    const F = schema.storeFollows
    if (follow) await db.insert(F).values({ userId: user.id, storeId: store.id }).onConflictDoNothing()
    else await db.delete(F).where(and(eq(F.userId, user.id), eq(F.storeId, store.id)))
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(F).where(eq(F.storeId, store.id))
    return c.json({ following: follow, followers: n })
  })

  /** The stores the signed-in shopper follows. */
  .get('/following', async (c) => {
    const user = requireUser(c)
    const F = schema.storeFollows
    const S = schema.stores
    const stores = await db
      .select({ id: S.id, name: S.name, slug: S.slug, logo: S.logo, verified: S.verified, badges: S.badges, allowContact: S.allowContact, owner: U.username })
      .from(F)
      .innerJoin(S, eq(S.id, F.storeId))
      .innerJoin(U, eq(U.id, S.ownerId))
      .where(and(eq(F.userId, user.id), eq(S.status, 'approved')))
      .orderBy(desc(F.createdAt))
    return c.json({ stores })
  })

  /** Product and option details for checkout, signed in or not. */
  .post('/lookup/variants', async (c) => {
    const { ids } = await body(c, z.object({ ids: z.array(z.uuid()).max(100) }))
    if (!ids.length) return c.json({ items: [] })
    const rows = await db
      .select({ variantId: schema.variants.id, productId: schema.variants.productId, archived: schema.variants.archived })
      .from(schema.variants)
      .where(inArray(schema.variants.id, ids))
    const products = await productsByIds([...new Set(rows.map((r) => r.productId))])
    const byId = new Map(products.map((p) => [p.id, p]))
    return c.json({
      items: rows.flatMap((r) => {
        const product = byId.get(r.productId)
        const variant = product?.variants.find((v) => v.id === r.variantId)
        if (!product) return []
        // an option that was removed or a listing that was unpublished comes back as unavailable
        return [{ variantId: r.variantId, product, variant: variant ?? null, available: Boolean(variant) && product.status === 'active' }]
      }),
    })
  })
