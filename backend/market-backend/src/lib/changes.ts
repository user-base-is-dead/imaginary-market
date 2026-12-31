import type { MiddlewareHandler } from 'hono'
import type { AppEnv } from './http.js'
import { forgetAnswers } from './shared-cache.js'

/*
 * "Something in the shop is different now." Every open page of the site and of the admin panel hears it and asks again
 * for what it shows, so nobody has to reload. What exactly changed isn't said: each page asks for its own things, with
 * its own rights.
 */

type Listener = (data: string) => void
const listeners = new Set<Listener>()
const start = Date.now().toString(36)
let count = 0

const SOON = 150
const GAP = 2000
let timer: NodeJS.Timeout | undefined
let lastAt = 0

/** How long pages may spread their questions over: with many visitors they must not all come in the same moment. */
const spread = () => Math.min(15_000, listeners.size * 10)
/** Compared after a lost connection: another number means something was missed. */
export const stamp = () => JSON.stringify({ at: `${start}.${count}`, spread: spread() })

function tell() {
  timer = undefined
  lastAt = Date.now()
  count++
  // Once more: an answer may have been kept between the change being written and being seen by others.
  forgetAnswers()
  const data = stamp()
  for (const send of listeners) send(data)
}

export function changed() {
  forgetAnswers()
  timer ??= setTimeout(tell, Math.max(SOON, lastAt + GAP - Date.now())).unref()
}

export function watchChanges(send: Listener) {
  listeners.add(send)
  return () => void listeners.delete(send)
}

/** These change nothing anyone else sees, or have a live connection of their own. */
const quiet =
  /^\/api\/(visit|auth|security|support|notices|wishlist|lookup|admin\/(login|logout|security|support|mail|uploads|order-chats|photos\/check)|seller\/uploads|orders\/items\/[^/]+\/chat)(\/|$)/

export const noticeChanges: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next()
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && c.res.status < 400 && !quiet.test(c.req.path)) changed()
}
