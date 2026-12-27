import { useSyncExternalStore } from 'react'
import { loadCategories } from './categories'

/*
 * Is the API answering? The api module reports what it sees; while the server is
 * away this asks again every few seconds. When it is back, `useReconnects()`
 * changes, and every loader that lists it as a dependency fetches again, so
 * nobody has to reload the page.
 */

let down = false
let reconnects = 0
let wait = 0
let timer: number | undefined
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((f) => f())

async function check() {
  window.clearTimeout(timer)
  // The category list is the cheapest public answer, and one the shop may have missed.
  if (await loadCategories(true)) reportUp()
  else if (down) {
    wait = Math.min(10_000, wait * 1.5)
    timer = window.setTimeout(check, wait)
  }
}

export function reportDown() {
  if (down) return
  down = true
  wait = 2000
  timer = window.setTimeout(check, wait)
  emit()
}

export function reportUp() {
  if (!down) return
  down = false
  reconnects++
  window.clearTimeout(timer)
  emit()
}

export const isDown = () => down

/** "Try again": asks the server right now, and runs the page's loaders again. */
export function retry() {
  if (down) {
    void check()
    return
  }
  reconnects++
  emit()
}

let asking = 0
/** The api module counts its requests here, so that a refresh knows when the page has its answers. */
export async function track<T>(request: Promise<T>): Promise<T> {
  asking++
  try {
    return await request
  } finally {
    asking--
  }
}

const sleep = (ms: number) => new Promise((done) => window.setTimeout(done, ms))
/** Asks for everything on the page again. Done once the answers are here, or after ten seconds. */
export async function refreshPage() {
  retry()
  const until = Date.now() + 10_000
  do await sleep(400)
  while (asking > 0 && Date.now() < until)
}

if (typeof window !== 'undefined') window.addEventListener('online', () => down && void check())

const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => listeners.delete(f)
}
export const useDown = () => useSyncExternalStore(subscribe, isDown, () => false)
/** Goes up by one each time the server comes back (or on "Try again"). A dependency for effects that load data. */
export const useReconnects = () =>
  useSyncExternalStore(
    subscribe,
    () => reconnects,
    () => 0,
  )
