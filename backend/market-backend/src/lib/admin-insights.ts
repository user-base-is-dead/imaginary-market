import { and, desc, eq, sql } from 'drizzle-orm'
import { db, schema } from '../db/client.js'

const { products: p, orders: o, orderItems: i, variants: v, reviews: r, users: u, stores: s } = schema

// Aggregate each relation separately. Joining variants to order lines would multiply sales.
export async function insights() {
  const inventory = db
    .select({
      product: v.productId,
      units: sql<number>`sum(${v.stock})::int`.as('units'),
      options: sql<number>`count(*)::int`.as('options'),
    })
    .from(v)
    .where(eq(v.archived, false))
    .groupBy(v.productId)
    .as('inventory')
  const [catalog, sales, days] = await Promise.all([
    db
      .select({
        category: p.category,
        storeId: p.storeId,
        listings: sql<number>`count(*)::int`,
        active: sql<number>`count(*) filter(where ${p.status} = 'active')::int`,
        hidden: sql<number>`count(*) filter(where ${p.status} = 'hidden')::int`,
        soldOut: sql<number>`count(*) filter(where ${p.status} = 'active' and coalesce(${inventory.units},0) = 0)::int`,
        units: sql<number>`coalesce(sum(${inventory.units}) filter(where ${p.status} = 'active'),0)::float8`,
        options: sql<number>`coalesce(sum(${inventory.options}),0)::int`,
        reviews: sql<number>`sum(${p.ratingCount})::int`,
        stars: sql<number>`sum(${p.ratingSum})::int`,
      })
      .from(p)
      .leftJoin(inventory, eq(inventory.product, p.id))
      .groupBy(p.category, p.storeId),
    db
      .select({
        category: p.category,
        storeId: i.storeId,
        sold: sql<number>`sum(${i.qty})::int`,
        pending: sql<number>`count(*) filter(where ${i.status} = 'to_deliver')::int`,
        revenue: sql<number>`sum(${i.price}::bigint * ${i.qty})::float8`,
      })
      .from(i)
      .innerJoin(o, eq(o.id, i.orderId))
      .innerJoin(p, eq(p.id, i.productId))
      .where(eq(o.status, 'paid'))
      .groupBy(p.category, i.storeId),
    db
      .select({
        day: sql<string>`to_char(${o.paidAt} at time zone 'Asia/Kolkata','YYYY-MM-DD')`,
        orders: sql<number>`count(*)::int`,
        revenue: sql<number>`sum(${o.total})::float8`,
      })
      .from(o)
      .where(
        and(
          eq(o.status, 'paid'),
          sql`${o.paidAt} >= (date_trunc('day', now() at time zone 'Asia/Kolkata') - interval '29 days') at time zone 'Asia/Kolkata'`,
        ),
      )
      .groupBy(sql`1`)
      .orderBy(sql`1`),
  ])
  return { catalog, sales, days, today: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date()) }
}

export async function reviewPage(offset: number) {
  return db
    .select({
      id: r.id,
      rating: r.rating,
      title: r.title,
      body: r.body,
      createdAt: r.createdAt,
      author: u.name,
      product: p.title,
      category: p.category,
      store: s.name,
      storeId: s.id,
    })
    .from(r)
    .innerJoin(u, eq(r.userId, u.id))
    .innerJoin(p, eq(p.id, r.productId))
    .innerJoin(s, eq(p.storeId, s.id))
    .orderBy(desc(r.createdAt), r.id)
    .limit(51)
    .offset(offset)
}
