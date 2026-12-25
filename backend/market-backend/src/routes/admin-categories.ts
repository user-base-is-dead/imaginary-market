import { eq, inArray, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { db, schema } from '../db/client.js'
import { ICONS, listCategories } from '../lib/categories.js'
import { body, fail, slugify, type AppEnv } from '../lib/http.js'

/*
 * Categories, as the admin manages them. The shop starts with none: every
 * category here was made by an admin. Listings point at a category by its id.
 */

const { categories: C, products: P } = schema

export const categoryFields = z.object({
  name: z.string().trim().min(2, 'Name needs at least 2 characters').max(40),
  short: z.string().trim().max(24).default(''),
  blurb: z.string().trim().max(200).default(''),
  icon: z.enum(ICONS).default('box'),
  tint: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Pick a colour')
    .transform((s) => s.toLowerCase())
    .default('#64748b'),
})

/** How many listings sit in each category id, including ids no category has any more. */
async function usage() {
  const rows = await db
    .select({ id: P.category, listings: sql<number>`count(*)::int`, live: sql<number>`count(*) filter (where ${P.status} = 'active')::int` })
    .from(P)
    .groupBy(P.category)
  return new Map(rows.map((r) => [r.id, r]))
}

async function everything() {
  const [list, used] = await Promise.all([listCategories(), usage()])
  const known = new Set(list.map((c) => c.id))
  return {
    categories: list.map((c) => ({ ...c, listings: used.get(c.id)?.listings ?? 0, live: used.get(c.id)?.live ?? 0 })),
    // Listings whose category was never created here (or was removed): the admin can create it to bring them back.
    orphans: [...used.values()].filter((u) => !known.has(u.id)),
  }
}

export const adminCategories = new Hono<AppEnv>()
  .get('/', async (c) => {
    c.header('Cache-Control', 'no-store')
    return c.json(await everything())
  })

  .post('/', async (c) => {
    const input = await body(c, categoryFields.extend({ id: z.string().trim().max(60).default('') }))
    const id = slugify(input.id || input.name)
    const [taken] = await db.select({ id: C.id }).from(C).where(eq(C.id, id))
    if (taken) fail(409, `A category with the address “${id}” already exists`)
    const [{ next }] = await db.select({ next: sql<number>`coalesce(max(${C.position}), -1)::int + 1` }).from(C)
    await db.insert(C).values({ ...input, id, short: input.short || input.name, position: next })
    return c.json(await everything(), 201)
  })

  /** Sets the order: the ids in the order they should appear. */
  .put('/order', async (c) => {
    const { ids } = await body(c, z.object({ ids: z.array(z.string().max(60)).max(200) }))
    await db.transaction(async (tx) => {
      for (const [position, id] of ids.entries()) await tx.update(C).set({ position }).where(eq(C.id, id))
    })
    return c.json(await everything())
  })

  .patch('/:id', async (c) => {
    const input = await body(c, categoryFields)
    const [row] = await db
      .update(C)
      .set({ ...input, short: input.short || input.name })
      .where(eq(C.id, c.req.param('id')))
      .returning({ id: C.id })
    if (!row) fail(404, 'Category not found')
    return c.json(await everything())
  })

  .delete('/:id', async (c) => {
    const id = c.req.param('id')
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(P).where(inArray(P.category, [id]))
    if (n) fail(409, `${n} ${n === 1 ? 'listing is' : 'listings are'} in this category. Move ${n === 1 ? 'it' : 'them'} to another category first.`)
    const [row] = await db.delete(C).where(eq(C.id, id)).returning({ id: C.id })
    if (!row) fail(404, 'Category not found')
    return c.json(await everything())
  })
