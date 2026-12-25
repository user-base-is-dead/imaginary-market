import { eq } from 'drizzle-orm'
import { db, schema } from '../db/client.js'

const T = schema.siteSettings

/** Reads one admin setting, or the fallback when it was never saved. */
export async function getSetting<V>(key: string, fallback: V): Promise<V> {
  const [row] = await db.select({ value: T.value }).from(T).where(eq(T.key, key))
  return row ? ({ ...fallback, ...(row.value as object) } as V) : fallback
}

export async function setSetting<V>(key: string, value: V) {
  await db
    .insert(T)
    .values({ key, value: value as object, updatedAt: new Date() })
    .onConflictDoUpdate({ target: T.key, set: { value: value as object, updatedAt: new Date() } })
  return value
}