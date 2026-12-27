import { getSetting, setSetting } from './settings.js'

/*
 * How far the chain has been read for buyers' payments. It is kept in the database, so a restart carries on where the
 * last look ended, and an unpaid order is never given up before the chain was read past its deadline.
 */
export interface Cursor {
  /** the last block that was read; 0 before the first look */
  block: number
  /** when that look began (ms) */
  at: number
  /** a stretch that could not be read any more, because the site was off for too long */
  missed: { from: string; to: string } | null
}
const KEY = 'usdt-scan'
const SAVE_EVERY = 20_000

let now: Cursor | null = null
let savedAt = 0

export const getCursor = async () => (now ??= await getSetting<Cursor>(KEY, { block: 0, at: 0, missed: null }))

/** Written down every 20 seconds, or at once when it matters. Reading the last blocks again does no harm. */
export async function setCursor(next: Cursor, atOnce = false) {
  now = next
  if (!atOnce && Date.now() - savedAt < SAVE_EVERY) return
  savedAt = Date.now()
  await setSetting(KEY, next)
}

export const forgetMissed = async () => setCursor({ ...(await getCursor()), missed: null }, true)
