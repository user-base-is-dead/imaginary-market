import { and, asc, desc, eq, gte, inArray, isNull, sql, type SQL } from 'drizzle-orm'
import { db, schema } from '../db/client.js'
import type { StoreBadge } from '../db/schema.js'
import { listCategories, type CategoryId } from './categories.js'
import { feedbackTotals, finished } from './feedback.js'
import { closeNames, closest, likeness, matches, matchesOnce, plan, TEXTS, type Plan } from './search.js'

const { products: P, variants: V, stores: S, storeFollows: F } = schema

export type SortKey = 'relevance' | 'popular' | 'price-asc' | 'price-desc' | 'newest' | 'discount' | 'rating'

export interface ProductQuery {
  category?: CategoryId
  store?: string
  /** only stores this user follows */
  followedBy?: string
  q?: string
  deals?: boolean
  brands?: string[]
  regions?: string[]
  delivery?: 'instant' | 'manual'
  minPrice?: number
  maxPrice?: number
  minRating?: number
  minOff?: number
  sort?: SortKey
  page?: number
  pageSize?: number
}

const NEW_DAYS = 14
const PAGE_SIZE = 24

/* ------------------------------- Shaping -------------------------------- */

type ProductRow = typeof P.$inferSelect
type StoreRow = Pick<typeof S.$inferSelect, 'id' | 'name' | 'slug' | 'verified' | 'badges'>
type VariantRow = typeof V.$inferSelect

export function shapeProduct(p: ProductRow, store: StoreRow, vs: VariantRow[]) {
  return {
    id: p.id,
    slug: p.slug,
    title: p.title,
    brand: p.brand,
    category: p.category as CategoryId,
    image: p.image,
    images: p.images,
    variantLabel: p.variantLabel,
    variants: vs
      .filter((v) => !v.archived)
      .sort((a, b) => a.position - b.position)
      .map((v) => ({ id: v.id, label: v.label, price: v.price, mrp: v.mrp, stock: v.stock })),
    rating: p.ratingCount ? Math.round((p.ratingSum / p.ratingCount) * 10) / 10 : 0,
    ratingCount: p.ratingCount,
    sold: p.soldCount,
    bestOff: p.bestOff,
    delivery: p.delivery,
    eta: p.eta,
    region: p.region,
    platform: p.platform,
    highlights: p.highlights,
    description: p.description,
    redeem: p.redeem,
    specs: p.specs,
    status: p.status,
    reviewState: p.reviewState,
    isNew: Date.now() - p.createdAt.getTime() < NEW_DAYS * 86_400_000,
    createdAt: p.createdAt.toISOString(),
    store: { id: store.id, name: store.name, slug: store.slug, verified: store.verified, badges: store.badges },
  }
}

export type ProductDto = ReturnType<typeof shapeProduct>

const storeCols = { id: S.id, name: S.name, slug: S.slug, verified: S.verified, badges: S.badges }

/** Loads full products for the given ids, keeping the ids' order. */
export async function productsByIds(ids: string[]): Promise<ProductDto[]> {
  if (!ids.length) return []
  const [rows, vs] = await Promise.all([
    db.select({ p: P, s: storeCols }).from(P).innerJoin(S, eq(S.id, P.storeId)).where(inArray(P.id, ids)),
    db.select().from(V).where(inArray(V.productId, ids)),
  ])
  const byProduct = new Map<string, VariantRow[]>()
  for (const v of vs) byProduct.set(v.productId, [...(byProduct.get(v.productId) ?? []), v])
  const byId = new Map(rows.map((r) => [r.p.id, shapeProduct(r.p, r.s, byProduct.get(r.p.id) ?? [])]))
  return ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []))
}

/** Only products a shopper may see: published, with at least one buyable option. */
export const visible = () =>
  and(
    eq(P.status, 'active'),
    sql`exists (select 1 from ${V} where ${V.productId} = ${P.id} and not ${V.archived})`,
    // a store still waiting for approval (or turned down) sells nothing
    sql`exists (select 1 from ${S} where ${S.id} = ${P.storeId} and ${S.status} = 'approved')`,
  )

/* -------------------------------- Search -------------------------------- */

export const terms = (q: string) =>
  q
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[\\%_]/g, (m) => `\\${m}`))
    .filter(Boolean)
    .slice(0, 8)

const matchAll = (p: Plan) => matches(p, sql`${P.id}`)
const relevance = (p: Plan) => closest(p, sql`${P.title}`, sql`${P.brand}`, sql`${P.soldCount}`)

/** Most bought first, then best known, then newest: what to show someone we know nothing about. */
const POPULAR = [desc(P.soldCount), desc(P.ratingCount), desc(P.createdAt)]

export interface Similar {
  /** 'similar' is close to what was searched; 'popular' has nothing to do with it and is there so the page isn't empty */
  kind: 'similar' | 'popular'
  products: ProductDto[]
}

/**
 * What to show next to the real matches: products with some of the words or
 * nearly the words, then more from the same brand and category. Popular ones
 * only when nothing is even close. `within` keeps them inside the filters.
 */
async function similarProducts(p: Plan, shown: ProductDto[], within: SQL | undefined, n: number): Promise<Similar> {
  const skip = shown.map((x) => x.id)
  const others = (ids: string[]) => (ids.length ? sql`${P.id} not in (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})` : undefined)
  const score = likeness(p)
  const cols = { id: P.id, brand: P.brand, category: P.category }
  const close = score
    ? await db
        .select(cols)
        .from(P)
        .innerJoin(sql`${TEXTS} x`, sql`x.id = ${P.id}`)
        .where(and(within, others(skip), sql`${score} > 0`))
        .orderBy(desc(score), desc(relevance(p)), ...POPULAR)
        .limit(n)
    : []
  const ids = close.map((r) => r.id)
  const like = [...shown.slice(0, 6), ...close.slice(0, 3)]
  if (like.length && ids.length < n) {
    const more = await db
      .select({ id: P.id })
      .from(P)
      .where(and(within, others([...skip, ...ids]), sql`(${inArray(P.brand, like.map((x) => x.brand))} or ${inArray(P.category, like.map((x) => x.category))})`))
      .orderBy(desc(inArray(P.brand, like.map((x) => x.brand))), ...POPULAR)
      .limit(n - ids.length)
    ids.push(...more.map((r) => r.id))
  }
  if (ids.length) return { kind: 'similar', products: await productsByIds(ids) }
  const popular = await db.select({ id: P.id }).from(P).where(and(within, others(skip))).orderBy(...POPULAR).limit(n)
  return { kind: 'popular', products: await productsByIds(popular.map((r) => r.id)) }
}

/**
 * Before anything is typed. Someone signed in sees products from the stores
 * they follow and the categories they buy from first; everyone else what sells.
 */
export async function recommended(scope: SearchScope = 'all', userId?: string) {
  const want = (s: SearchScope) => scope === 'all' || scope === s
  const taste = userId
    ? [
        desc(sql`(case when ${P.storeId} in (select ${F.storeId} from ${F} where ${F.userId} = ${userId}) then 2 else 0 end
          + case when ${P.category} in (select p2.category from products p2 join order_items i on i.product_id = p2.id join orders o on o.id = i.order_id where o.buyer_id = ${userId}) then 2 else 0 end
          + ln(1 + ${P.soldCount}) * 0.5)`),
      ]
    : []
  const [products, stores] = await Promise.all([
    want('products')
      ? db
          .select({ id: P.id })
          .from(P)
          .where(visible())
          .orderBy(...taste, ...POPULAR)
          .limit(6)
          .then((rows) => productsByIds(rows.map((r) => r.id)))
      : [],
    want('stores') ? storeHits(eq(S.status, 'approved'), [], scope === 'all' ? 3 : 8) : [],
  ])
  return { products, stores: stores.filter((s) => s.live > 0 || scope === 'stores') }
}

export type SearchScope = 'all' | 'products' | 'stores' | 'users'
export interface StoreHit {
  id: string
  name: string
  slug: string
  about: string
  logo: string | null
  verified: boolean
  badges: StoreBadge[]
  live: number
  sold: number
  reviews: number
  rating: number
  createdAt: string
}
export interface UserHit {
  username: string
  avatar: string | null
  createdAt: string
  store: { name: string; slug: string; verified: boolean; badges: StoreBadge[] } | null
}

/** What the search box shows while typing: products, stores and people, or only the one scope picked. */
export async function suggest(q: string, scope: SearchScope = 'all') {
  const empty = { products: [] as ProductDto[], stores: [] as StoreHit[], users: [] as UserHit[], similar: null as Similar | null, corrected: null as string | null }
  const want = (s: SearchScope) => scope === 'all' || scope === s
  const p = await plan(q)
  if (!p.words.length) return empty
  const most = scope === 'all' ? 5 : 8
  const [products, stores, users] = await Promise.all([
    want('products')
      ? db
          .select({ id: P.id })
          .from(P)
          .where(and(visible(), matchAll(p)))
          .orderBy(desc(relevance(p)), desc(P.createdAt))
          .limit(most)
          .then((rows) => productsByIds(rows.map((r) => r.id)))
      : empty.products,
    want('stores') ? searchStores(q, { limit: scope === 'all' ? 3 : 8 }).then((r) => r.items) : empty.stores,
    // among everything else, only people whose name really has it
    want('users') ? searchUsers(q, { limit: scope === 'all' ? 3 : 8 }).then((r) => (r.near && scope === 'all' ? [] : r.items)) : empty.users,
  ])
  const similar = want('products') && products.length < 4 ? await similarProducts(p, products, visible(), most - products.length) : null
  return { products, stores, users, similar, corrected: products.length ? p.corrected : null }
}

/* ------------------------------ Stores & users ------------------------------ */

const { users: U, orderItems: OI } = schema
const SIDE_PAGE = 24

const like = (col: SQL | typeof S.name, ts: string[]) => and(...ts.map((t) => sql`lower(${col}) like ${'%' + t + '%'}`))

async function storeHits(where: SQL | undefined, first: SQL[], limit: number, offset = 0): Promise<StoreHit[]> {
  // Column names are written out: drizzle drops the table name in a one-table select, and "id" would then be the product's.
  const theirs = sql.raw('products.store_id = stores.id')
  const live = sql<number>`(select count(*)::int from ${P} where ${theirs} and ${visible()})`
  const rows = await db
    .select({
      id: S.id,
      name: S.name,
      slug: S.slug,
      about: S.about,
      logo: S.logo,
      verified: S.verified,
      badges: S.badges,
      createdAt: S.createdAt,
      live,
      sold: sql<number>`(select coalesce(sum(products.sold_count), 0)::int from ${P} where ${theirs})`,
      stars: sql<number>`(select coalesce(sum(products.rating_sum), 0)::int from ${P} where ${theirs})`,
      reviews: sql<number>`(select coalesce(sum(products.rating_count), 0)::int from ${P} where ${theirs})`,
    })
    .from(S)
    .where(where)
    .orderBy(...first, desc(S.verified), desc(live), asc(S.name))
    .limit(limit)
    .offset(offset)
  return rows.map(({ stars, reviews, createdAt, about, ...s }) => ({
    ...s,
    about: about.slice(0, 160),
    reviews,
    rating: reviews ? Math.round((stars / reviews) * 10) / 10 : 0,
    createdAt: createdAt.toISOString(),
  }))
}

/** `near` says no name has it and these are only close to it. */
export async function searchStores(q: string, { page = 1, limit = SIDE_PAGE } = {}): Promise<{ items: StoreHit[]; total: number; near: boolean }> {
  const ts = terms(q)
  if (!ts.length) return { items: [], total: 0, near: false }
  const where = and(eq(S.status, 'approved'), like(sql`${S.name} || ' ' || ${S.slug}`, ts))
  const [items, [{ n }]] = await Promise.all([
    storeHits(where, [desc(sql`case when lower(${S.name}) like ${ts[0] + '%'} then 1 else 0 end`)], limit, (page - 1) * limit),
    db.select({ n: sql<number>`count(*)::int` }).from(S).where(where),
  ])
  if (n) return { items, total: n, near: false }
  const ids = await closeNames(q, sql`stores`, sql`name`, sql`status = 'approved'`, limit)
  const close = ids.length ? await storeHits(inArray(S.id, ids), [], limit) : []
  return { items: close.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)), total: close.length, near: close.length > 0 }
}

/** People, by their public username only. Names and emails are never searched or shown. */
export async function searchUsers(q: string, { page = 1, limit = SIDE_PAGE } = {}): Promise<{ items: UserHit[]; total: number; near: boolean }> {
  const ts = terms(q.replace(/^@/, ''))
  if (!ts.length) return { items: [], total: 0, near: false }
  const where = and(like(U.username as unknown as SQL, ts), isNull(U.deletedAt), sql`${U.id} not in (select user_id from guests)`)
  const find = (which: SQL | undefined, offset: number) =>
    db
      .select({ id: U.id, username: U.username, avatar: U.avatar, createdAt: U.createdAt, store: { name: S.name, slug: S.slug, verified: S.verified, badges: S.badges } })
      .from(U)
      .leftJoin(S, sql`${S.id} = (select id from stores where owner_id = ${U.id} and status = 'approved' order by created_at, id limit 1)`)
      .where(which)
      .orderBy(desc(sql`case when ${U.username} like ${ts[0] + '%'} then 1 else 0 end`), asc(U.username))
      .limit(limit)
      .offset(offset)
  let [rows, [{ n }]] = await Promise.all([find(where, (page - 1) * limit), db.select({ n: sql<number>`count(*)::int` }).from(U).where(where)])
  const near = !n
  if (near) {
    const ids = await closeNames(q, sql`users`, sql`username`, sql`deleted_at is null and id not in (select user_id from guests)`, limit)
    rows = ids.length ? (await find(inArray(U.id, ids), 0)).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)) : []
    n = rows.length
  }
  return {
    total: n,
    near: near && n > 0,
    items: rows.map((r) => ({ username: r.username, avatar: r.avatar, createdAt: r.createdAt.toISOString(), store: r.store?.slug ? (r.store as UserHit['store']) : null })),
  }
}

/** A person's public page: their handle, when they joined, their store and how their buying has gone. */
export async function publicUser(username: string) {
  const [row] = await db
    .select({ id: U.id, username: U.username, avatar: U.avatar, cover: U.cover, createdAt: U.createdAt })
    .from(U)
    .where(and(eq(U.username, username.toLowerCase()), isNull(U.deletedAt)))
  if (!row) return null
  const stores = await db.select({name:S.name,slug:S.slug,logo:S.logo,verified:S.verified,badges:S.badges,allowContact:S.allowContact})
    .from(S).where(and(eq(S.ownerId,row.id),eq(S.status,'approved')))
    .orderBy(asc(S.createdAt),asc(S.id))
  const [{ reviews }] = await db
    .select({ reviews: sql<number>`count(*)::int` })
    .from(schema.reviews)
    .where(eq(schema.reviews.userId, row.id))
  const [{ bought }] = await db
    .select({ bought: sql<number>`count(*)::int` })
    .from(OI)
    .innerJoin(schema.orders, eq(schema.orders.id, OI.orderId))
    .where(and(eq(schema.orders.buyerId, row.id), finished))
  // every store they own, closed ones included
  const [{ sold }] = await db
    .select({ sold: sql<number>`count(*)::int` })
    .from(OI)
    .innerJoin(S, eq(S.id, OI.storeId))
    .where(and(eq(S.ownerId, row.id), finished))
  return {
    username: row.username,
    avatar: row.avatar,
    cover: row.cover,
    createdAt: row.createdAt.toISOString(),
    store: stores[0] ?? null,
    stores,
    stats: { reviews, bought, sold },
    feedback: await feedbackTotals(row.id),
  }
}

/* ------------------------------- Listing -------------------------------- */

export async function listProducts(q: ProductQuery) {
  const p = await plan(q.q ?? '')
  const searched = p.words.length > 0
  const place = [
    visible(),
    q.category ? eq(P.category, q.category) : undefined,
    q.store ? sql`${P.storeId} = (select ${S.id} from ${S} where ${S.slug} = ${q.store})` : undefined,
    q.followedBy ? sql`${P.storeId} in (select ${F.storeId} from ${F} where ${F.userId} = ${q.followedBy})` : undefined,
  ]
  const base = [...place, await matchesOnce(p, sql`${P.id}`), q.deals ? gte(P.bestOff, 10) : undefined]

  const priced = q.minPrice != null || q.maxPrice != null
  const lo = q.minPrice ?? 0
  const hi = q.maxPrice ?? 2_000_000_000
  const inRange = sql`${V.productId} = ${P.id} and not ${V.archived} and ${V.price} between ${lo} and ${hi}`
  const fittedPrice = priced ? sql`(select max(${V.price}) from ${V} where ${inRange})` : sql`${P.basePrice}`

  const filters = and(
    q.brands?.length ? inArray(P.brand, q.brands) : undefined,
    q.regions?.length ? inArray(P.region, q.regions) : undefined,
    q.delivery ? eq(P.delivery, q.delivery) : undefined,
    q.minRating ? and(sql`${P.ratingCount} > 0`, sql`${P.ratingSum} >= ${q.minRating}::numeric * ${P.ratingCount}`) : undefined,
    q.minOff ? gte(P.bestOff, q.minOff) : undefined,
    priced ? sql`exists (select 1 from ${V} where ${inRange})` : undefined,
  )
  const where = and(...base, filters)

  const sort = q.sort ?? (q.deals ? 'discount' : searched ? 'relevance' : 'popular')
  const order: SQL[] = {
    relevance: searched ? [desc(relevance(p))] : [desc(P.soldCount)],
    popular: [desc(P.soldCount), desc(P.ratingCount)],
    'price-asc': [asc(fittedPrice)],
    'price-desc': [desc(fittedPrice)],
    newest: [desc(P.createdAt)],
    discount: [desc(P.bestOff)],
    rating: [sql`${P.ratingSum}::float / nullif(${P.ratingCount}, 0) desc nulls last`, desc(P.ratingCount)],
  }[sort]

  const pageSize = Math.min(48, Math.max(1, q.pageSize ?? PAGE_SIZE))
  const idsOn = (page: number) =>
    db
      .select({ id: P.id })
      .from(P)
      .where(where)
      .orderBy(...order, desc(P.createdAt), asc(P.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize)
  const asked = Math.max(1, q.page ?? 1)
  const [[{ total }], onAsked] = await Promise.all([db.select({ total: sql<number>`count(*)::int` }).from(P).where(where), idsOn(asked)])
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const page = Math.min(asked, pages)
  const rows = page === asked ? onAsked : await idsOn(page)
  const withPrice = (product: ProductDto) => {
    let vi = 0
    if (priced) {
      // show the richest option that fits the budget
      let best = -1
      product.variants.forEach((v, i) => {
        if (v.price >= lo && v.price <= hi && (best < 0 || v.price > product.variants[best].price)) best = i
      })
      vi = Math.max(0, best)
    }
    return { product, vi }
  }
  const found = await productsByIds(rows.map((r) => r.id))
  const items = found.map(withPrice)

  // facets come from the base set, so picking a brand never hides its siblings
  const baseWhere = and(...base)
  const [brands, regions, [extra], similar] = await Promise.all([
    db.select({ name: P.brand, count: sql<number>`count(*)::int` }).from(P).where(baseWhere).groupBy(P.brand).orderBy(desc(sql`count(*)`), asc(P.brand)),
    db.select({ name: P.region, count: sql<number>`count(*)::int` }).from(P).where(and(baseWhere, sql`${P.region} <> ''`)).groupBy(P.region).orderBy(desc(sql`count(*)`)),
    db
      .select({
        instant: sql<number>`count(*) filter (where ${P.delivery} = 'instant')::int`,
        priceMax: sql<number>`coalesce(max(${P.basePrice}), 0)::int`,
        priceMin: sql<number>`coalesce(min(${P.minPrice}), 0)::int`,
        listings: sql<number>`count(*)::int`,
      })
      .from(P)
      .where(baseWhere),
    // a search with few matches also shows what is close to them
    searched && total < 12 ? similarProducts(p, found, and(...place, filters), 12) : null,
  ])

  return {
    items,
    total,
    page,
    pages,
    facets: { brands, regions, ...extra },
    corrected: total ? p.corrected : null,
    similar: similar?.products.length ? { kind: similar.kind, items: similar.products.map(withPrice) } : null,
  }
}

/* ------------------------------ Home shelves ----------------------------- */

const BUDGETS = [99, 249, 499, 999]

async function idsWhere(where: SQL | undefined, order: SQL[], n: number) {
  const rows = await db.select({ id: P.id }).from(P).where(where).orderBy(...order).limit(n)
  return rows.map((r) => r.id)
}

export async function homeShelves(userId?: string) {
  const popular = [desc(P.soldCount), desc(P.ratingCount), desc(P.createdAt)]
  // One shelf per category an admin has created, in their order.
  const shelves = (await listCategories()).map((c) => c.id)
  const [following, mostBought, deals, newest, topups, ...perCategory] = await Promise.all([
    // newest first from the stores this shopper follows
    userId ? idsWhere(and(visible(), sql`${P.storeId} in (select ${F.storeId} from ${F} where ${F.userId} = ${userId})`), [desc(P.createdAt)], 16) : [],
    idsWhere(and(visible(), sql`${P.soldCount} > 0`), popular, 16),
    idsWhere(and(visible(), gte(P.bestOff, 10)), [desc(P.bestOff), ...popular], 16),
    idsWhere(visible(), [desc(P.createdAt)], 24),
    // Everything in the categories that carry the top-up icon.
    idsWhere(and(visible(), sql`${P.category} in (select id from categories where icon = 'top-ups')`), popular, 12),
    ...shelves.map((c) => idsWhere(and(visible(), eq(P.category, c)), popular, 14)),
  ])
  const budgets = await Promise.all(
    BUDGETS.map(async (max) => {
      const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(P).where(and(visible(), sql`${P.minPrice} <= ${max}`))
      return { max, count: n }
    }),
  )
  const all = await productsByIds([...new Set([following, mostBought, deals, newest, topups, ...perCategory].flat())])
  const byId = new Map(all.map((p) => [p.id, p]))
  const pick = (ids: string[]) => ids.map((id) => byId.get(id)!)
  return {
    following: pick(following),
    popular: pick(mostBought),
    deals: pick(deals),
    newest: pick(newest),
    topups: pick(topups),
    categories: Object.fromEntries(shelves.map((c, i) => [c, pick(perCategory[i])])) as Record<CategoryId, ProductDto[]>,
    budgets,
  }
}

/* ---------------------------- Cached columns ----------------------------- */

/** Recomputes the price columns a product keeps for fast sorting and filtering. */
export async function refreshPriceCache(productId: string, tx: Pick<typeof db, "select" | "update"> = db) {
  const vs = await tx
    .select()
    .from(V)
    .where(and(eq(V.productId, productId), eq(V.archived, false)))
    .orderBy(asc(V.position))
  const first = vs[0]
  await tx
    .update(P)
    .set({
      basePrice: first?.price ?? 0,
      minPrice: vs.length ? Math.min(...vs.map((v) => v.price)) : 0,
      bestOff: vs.length ? Math.max(...vs.map((v) => (v.mrp > v.price ? Math.round((1 - v.price / v.mrp) * 100) : 0))) : 0,
      updatedAt: new Date(),
    })
    .where(eq(P.id, productId))
}
