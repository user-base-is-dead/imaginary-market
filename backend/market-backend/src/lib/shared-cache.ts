import type { Context, MiddlewareHandler } from 'hono'
import { env } from '../env.js'
import type { AppEnv } from './http.js'

/*
 * Answers that are the same for everybody are worked out once and kept for a moment, so a busy shop doesn't ask the
 * database the same question again and again. They are kept in Redis (REDIS_URL); without it, or while it is away, in
 * this process. Whatever changes the shop makes all of them old at once (lib/changes.ts); the time limit only covers
 * what changes the database from outside, like a script.
 */

const SECONDS = 30
const MOST_BYTES = 16 * 1024 * 1024
const PREFIX = 'im:'

/* ------------------------------- In this process ------------------------------ */

const near = new Map<string, { text: string; until: number }>()
let bytes = 0
const drop = (key: string) => {
  const old = near.get(key)
  if (old && near.delete(key)) bytes -= old.text.length + key.length
}
function keepNear(key: string, text: string, seconds: number) {
  drop(key)
  near.set(key, { text, until: Date.now() + seconds * 1000 })
  bytes += text.length + key.length
  // the one that was put in or asked for the longest ago goes first
  for (const oldest of near.keys()) {
    if (bytes <= MOST_BYTES) break
    drop(oldest)
  }
}
function getNear(key: string) {
  const hit = near.get(key)
  if (!hit) return null
  if (hit.until < Date.now()) {
    drop(key)
    return null
  }
  near.delete(key)
  near.set(key, hit)
  return hit.text
}

/* ------------------------------------ Redis ----------------------------------- */

interface Redis {
  isReady: boolean
  get(key: string): Promise<string | null>
  set(key: string, text: string, options: { expiration: { type: 'EX'; value: number } }): Promise<unknown>
  destroy(): void
}
let redis: Redis | null = null

export async function openCache() {
  if (!env.redisUrl) return
  const { createClient } = await import('redis')
  // Without a queue a question to a Redis that is away fails at once, and the visitor isn't kept waiting.
  const client = createClient({
    url: env.redisUrl,
    disableOfflineQueue: true,
    socket: { connectTimeout: 2000, reconnectStrategy: (tries) => Math.min(30_000, 500 * 2 ** Math.min(tries, 6)) },
  })
  let said = false
  client.on('error', (e: Error) => {
    if (!said) console.warn('[cache] Redis does not answer, so this process keeps the answers itself:', e.message || (e as { code?: string }).code)
    said = true
  })
  client.on('ready', () => {
    console.log('[cache] Redis is on')
    said = false
  })
  redis = client as unknown as Redis
  void client.connect().catch(() => undefined)
}
export function closeCache() {
  try {
    redis?.destroy()
  } catch {
    /* it was never open */
  }
  redis = null
}

const inTime = <T>(answer: Promise<T>) =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('too slow')), 300)
    answer.then(resolve, reject).finally(() => clearTimeout(timer))
  })

export async function getText(key: string) {
  if (redis?.isReady) {
    try {
      return await inTime(redis.get(PREFIX + key))
    } catch {
      /* this process may have it */
    }
  }
  return getNear(key)
}
export async function setText(key: string, text: string, seconds: number) {
  if (redis?.isReady) {
    try {
      await inTime(redis.set(PREFIX + key, text, { expiration: { type: 'EX', value: seconds } }))
      return
    } catch {
      /* kept here instead */
    }
  }
  keepNear(key, text, seconds)
}

/* ------------------------------- The shop's answers --------------------------- */

// The start is part of the name: what an earlier run left in Redis is never taken for today's.
const start = Date.now().toString(36)
let round = 0
/** Everything kept so far is old. An answer still being worked out is kept under the old name, where nobody looks again. */
export const forgetAnswers = () => void round++

// The tests change the database behind the site's back.
let on = process.env.NODE_ENV !== 'test'
export const cacheAnswers = (yes: boolean) => void (on = yes)

const busy = new Map<string, Promise<string>>()
async function textOf(name: string, make: () => Promise<unknown>) {
  const key = `a:${start}.${round}:${name}`
  // Many asking the same at once wait for one answer.
  const same = busy.get(key)
  if (same) return same
  const work = (async () => {
    const kept = await getText(key)
    if (kept !== null) return kept
    const text = JSON.stringify(await make())
    await setText(key, text, SECONDS)
    return text
  })()
  busy.set(key, work)
  try {
    return await work
  } finally {
    busy.delete(key)
  }
}

/** `make`'s answer, kept for everybody. Never for anything that depends on who is asking. */
export async function remember<T>(name: string, make: () => Promise<T>): Promise<T> {
  return on ? (JSON.parse(await textOf(name, make)) as T) : make()
}

class Refused extends Error {
  constructor(readonly answer: Response) {
    super()
  }
}
/** For a whole address whose answer is the same for everybody, or for everybody `when` says yes to. */
export const sameForAll =
  (when: (c: Context<AppEnv>) => boolean = () => true): MiddlewareHandler<AppEnv> =>
  async (c, next) => {
    const url = new URL(c.req.url)
    url.searchParams.sort()
    const name = url.pathname + url.search
    if (!on || name.length > 400 || !when(c)) return next()
    try {
      const text = await textOf(name, async () => {
        await next()
        if (c.res.status !== 200) throw new Refused(c.res)
        return c.res.clone().json()
      })
      c.res = undefined
      c.res = new Response(text, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
    } catch (e) {
      if (!(e instanceof Refused)) throw e
      // Those who waited along each need an answer of their own.
      c.res = undefined
      c.res = e.answer.clone()
    }
  }
