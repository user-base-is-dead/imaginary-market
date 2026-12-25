import { getSupport } from './market-settings.js'
import { supportStatus } from './support-hours.js'

/*
 * Pushes the support status to open pages the moment it changes: when an admin
 * switches it, and when the daily schedule opens or closes. It travels on the
 * event stream every page already holds, so it costs no extra connection.
 */
type Send = (data: string) => void
const pages = new Set<Send>()
let last = ''
let timer: NodeJS.Timeout | undefined
let queue = Promise.resolve()

/** One check at a time, so an older read can never overwrite a newer one. */
function check(page?: Send) {
  queue = queue.then(async () => {
    try {
      const now = JSON.stringify(supportStatus(await getSupport()))
      if (now !== last) {
        last = now
        pages.forEach((send) => send(now))
      } else if (page && pages.has(page)) page(now)
    } catch (e) {
      console.error('[support] Could not read the support status.', e)
    }
  })
}

/** Schedules use whole minutes, so look just after each one, only while someone is listening. */
function tick() {
  timer = setTimeout(() => {
    check()
    tick()
  }, 60_000 - (Date.now() % 60_000) + 50)
  timer.unref()
}

export const supportChanged = () => check()

export function watchSupport(send: Send) {
  pages.add(send)
  if (!timer) tick()
  check(send)
  return () => {
    pages.delete(send)
    if (pages.size) return
    clearTimeout(timer)
    timer = undefined
  }
}
