import { eq } from 'drizzle-orm'
import { db, schema } from '../db/client.js'
import { createRateCache, createRateFeed } from './exchange-rates.js'

const table = schema.rateSettings
type Settings = Pick<typeof table.$inferSelect, 'paused' | 'message'>
let cached: { until: number; value: Promise<Settings> } | undefined
let quote = createRateCache()

export async function getSettings(): Promise<Settings> {
  const [row] = await db.select({ paused: table.paused, message: table.message }).from(table).where(eq(table.id, 1))
  return row ?? { paused: false, message: '' }
}

export async function currentRates() {
  if (!cached || cached.until <= Date.now()) {
    cached = { value: getSettings(), until: Date.now() + 2000 }
  }
  const config = cached
  const settings = await config.value
  if (settings.paused) return { paused: true as const, message: settings.message }
  const result = await quote()
  if (config !== cached) {
    const updated = await cached!.value
    if (updated.paused) return { paused: true as const, message: updated.message }
  }
  return result
}

export const feed = createRateFeed(currentRates)

export async function setSettings(settings: Settings) {
  await db.insert(table).values({ id: 1, ...settings }).onConflictDoUpdate({ target: table.id, set: settings })
  cached = { value: Promise.resolve(settings), until: Date.now() + 2000 }
  quote = createRateCache()
  feed.refresh()
}
