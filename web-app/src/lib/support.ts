import { useEffect, useSyncExternalStore } from 'react'
import { call } from '../api'
import type { SupportStatus } from '../api/types'

/** 21:00 → 9 pm, 08:30 → 8:30 am. The numbers read the same in all three languages. */
export function clock(time: string) {
  const [h, m] = time.split(':').map(Number)
  return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}`
}

let status: SupportStatus | null = null
const watchers = new Set<() => void>()
export function setSupportStatus(next: SupportStatus) {
  status = next
  watchers.forEach((fn) => fn())
}
const watch = (fn: () => void) => {
  watchers.add(fn)
  return () => void watchers.delete(fn)
}

/** New answers in the Support chats, for the button in the top bar. */
let unread = 0
export function setSupportUnread(next: number) {
  unread = next
  watchers.forEach((fn) => fn())
}
export const useSupportUnread = () => useSyncExternalStore(watch, () => unread, () => 0)

/**
 * Is anyone at support right now? The server pushes it over the page's live stream
 * (state/locale.tsx) the moment it changes. Opening the panel reads it once more, in
 * case that stream can't get through.
 */
export function useSupportStatus(open = false) {
  useEffect(() => {
    if (open) call<SupportStatus>('GET', '/support/status').then(setSupportStatus, () => undefined)
  }, [open])
  return useSyncExternalStore(watch, () => status, () => null)
}
