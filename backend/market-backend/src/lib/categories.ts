import { asc, eq } from 'drizzle-orm'
import { db, schema } from '../db/client.js'

const { categories: C } = schema

/** A category's address name. Categories are created by admins, so any slug can be one. */
export type CategoryId = string

/** The drawn icons a category can use. Must match the shapes in web-app/src/components/art/CategoryIcon.tsx. */
export const ICONS = ['box', 'gift-cards', 'top-ups', 'accounts', 'game-keys', 'subscriptions', 'items', 'software', 'services', 'creative'] as const

export const listCategories = () =>
  db
    .select({ id: C.id, name: C.name, short: C.short, blurb: C.blurb, icon: C.icon, tint: C.tint, position: C.position })
    .from(C)
    .orderBy(asc(C.position), asc(C.createdAt))

export async function categoryExists(id: string) {
  const [row] = await db.select({ id: C.id }).from(C).where(eq(C.id, id))
  return Boolean(row)
}
