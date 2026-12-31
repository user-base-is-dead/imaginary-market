import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { adminApi } from '../api'
import { useNavigate } from 'react-router'
import { useStore } from '../state/store'
import { useAdmin } from './AdminApp'

/*
 * Live mode. One light request every few seconds asks the server for a handful of
 * counters. When any of them moves, `tick` goes up and every open page reloads its
 * own data; the nav badges show what is new since you last opened each section.
 */

export type Counts = Record<string, number>

const POLL_MS = 2500
const STORAGE = 'adm-seen'

/** Which section each badge belongs to, and which counter feeds it. */
export const BADGES: Record<string, { counter: string; mode: 'new' | 'now'; plus?: string }> = {
  '/admin/orders': { counter: 'orders', mode: 'new' },
  // applications where the seller wrote last: new ones, and replies to your questions
  '/admin/applications': { counter: 'store_waiting', mode: 'now' },
  // sellers who wrote last in their store's chat
  '/admin/store-chats': { counter: 'store_chats', mode: 'now' },
  // new listings and changed ones that wait for your approval
  '/admin/listing-review': { counter: 'listing_tickets', mode: 'now' },
  // conversations with unread messages
  '/admin/support': { counter: 'support_unread', mode: 'now' },
  '/admin/users': { counter: 'users', mode: 'new' },
  '/admin/listings': { counter: 'listings', mode: 'new' },
  '/admin/reviews': { counter: 'reviews', mode: 'new' },
  // problems still waiting for a decision
  '/admin/escrow': { counter: 'escrow_disputes', mode: 'now' },
  // messages from buyers and sellers you haven't read
  '/admin/order-chats': { counter: 'order_chats', mode: 'now' },
  // payouts to send, and payments that need a decision
  '/admin/payments': { counter: 'payments_due', mode: 'now' },
  // sellers asking for a new category
  '/admin/category-review': { counter: 'category_tickets', mode: 'now' },
  // Mail shows what is unread right now, not what arrived since the last visit.
  '/admin/mail': { counter: 'mail_unread', mode: 'now' },
}

interface LiveCtx {
  counts: Counts | null
  /** goes up every time any counter changes */
  tick: number
  /** badge number per section path, 0 when there is nothing new */
  badge: (path: string) => number
  /** paths whose badge went up in the last few seconds, for the extra blink */
  fresh: ReadonlySet<string>
  /** call when a section is opened, so its badge clears */
  markSeen: (path: string) => void
  online: boolean
  /** asks for the counters now, after something was done here that changes them */
  refresh: () => Promise<void>
}

const Ctx = createContext<LiveCtx>({
  counts: null,
  tick: 0,
  badge: () => 0,
  fresh: new Set(),
  markSeen: () => undefined,
  online: true,
  refresh: async () => undefined,
})

export const useLive = () => useContext(Ctx)

/** Runs `reload` whenever the server reports a change (not on first render). */
export function useLiveReload(reload: () => unknown, enabled = true) {
  const { tick } = useLive()
  const first = useRef(tick)
  const latest = useRef(reload)
  latest.current = reload
  useEffect(() => {
    if (!enabled || tick === first.current) return
    first.current = tick
    latest.current()
  }, [tick, enabled])
}

const readSeen = (): Counts => {
  try {
    return JSON.parse(localStorage.getItem(STORAGE) || '{}')
  } catch {
    return {}
  }
}

export function LiveProvider({ children }: { children: ReactNode }) {
  const { handle } = useAdmin()
  const { toast } = useStore()
  const navigate = useNavigate()
  const [counts, setCounts] = useState<Counts | null>(null)
  const [tick, setTick] = useState(0)
  const [seen, setSeen] = useState<Counts>({})
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set())
  const [online, setOnline] = useState(true)
  const last = useRef<Counts | null>(null)
  const timers = useRef<number[]>([])

  /** `news`: the server said that something changed, which the counters alone may not show. */
  const poll = useCallback(async (news = false) => {
    try {
      const next = await adminApi.live()
      setOnline(true)
      const prev = last.current
      last.current = next
      setCounts(next)
      if (!prev) {
        // First answer: anything already there counts as seen, so badges only show what is new from now on.
        const stored = readSeen()
        const baseline: Counts = {}
        for (const { counter, mode } of Object.values(BADGES))
          if (mode === 'new') baseline[counter] = stored[counter] ?? next[counter]
        setSeen(baseline)
        return
      }
      if (news) setTick((t) => t + 1)
      if (JSON.stringify(prev) === JSON.stringify(next)) return
      // A new support message updates its badge. It should not reload the catalog or charts.
      else if (Object.keys(next).some((key) => key !== 'support_last' && prev[key] !== next[key])) setTick((t) => t + 1)
      const up = Object.entries(BADGES)
        .filter(([, b]) => (next[b.counter] ?? 0) > (prev[b.counter] ?? 0) || (b.plus && (next[b.plus] ?? 0) > (prev[b.plus] ?? 0)))
        .map(([path]) => path)
      if (up.length) {
        setFresh((old) => new Set([...old, ...up]))
        const id = window.setTimeout(() => setFresh((old) => new Set([...old].filter((p) => !up.includes(p)))), 6000)
        timers.current.push(id)
      }
    } catch (e) {
      // A lapsed session sends you to sign in; any other failure just shows as offline.
      handle(e)
      setOnline(false)
    }
  }, [handle])

  useEffect(() => {
    void poll()
    const every = window.setInterval(() => {
      if (!document.hidden) void poll()
    }, POLL_MS)
    const wake = () => {
      if (!document.hidden) void poll()
    }
    let events: EventSource | undefined
    if (window.EventSource) {
      events = new EventSource('/api/admin/events')
      events.addEventListener('update', (e) => {
        const { kind, storeId, storeName, text } = JSON.parse((e as MessageEvent<string>).data)
        toast({
          title: { application: `New store application: ${storeName}`, reply: `${storeName} replied`, message: `${storeName} wrote to you`, appeal: `${storeName} appealed its suspension` }[kind as 'application' | 'reply' | 'message' | 'appeal'],
          body: text,
          action: { label: 'Open', run: () => void navigate((kind === 'application' || kind === 'reply' ? '/admin/applications?store=' : '/admin/store-chats?store=') + storeId) },
        })
        void poll(true)
      })
      let known = ''
      events.addEventListener('changed', (e) => {
        const { at } = JSON.parse((e as MessageEvent<string>).data) as { at: string }
        if (known && known !== at && !document.hidden) void poll(true)
        known = at
      })
    }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('focus', wake)
    window.addEventListener('online', wake)
    return () => {
      events?.close()
      window.clearInterval(every)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('focus', wake)
      window.removeEventListener('online', wake)
      timers.current.forEach(window.clearTimeout)
    }
    // navigate changes with every page; the stream must not start over for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poll, toast])

  const markSeen = useCallback((path: string) => {
    const b = BADGES[path]
    if (!b || b.mode !== 'new') return
    const now = last.current?.[b.counter]
    if (now === undefined) return
    setSeen((old) => {
      const next = { ...old, [b.counter]: now }
      try {
        localStorage.setItem(STORAGE, JSON.stringify({ ...readSeen(), [b.counter]: now }))
      } catch {
        /* storage is full or blocked: the badge just resets on reload */
      }
      return next
    })
    setFresh((old) => {
      if (!old.has(path)) return old
      const copy = new Set(old)
      copy.delete(path)
      return copy
    })
  }, [])

  const value = useMemo<LiveCtx>(
    () => ({
      counts,
      tick,
      fresh,
      online,
      markSeen,
      refresh: () => poll(),
      badge: (path) => {
        const b = BADGES[path]
        if (!b || !counts) return 0
        const now = counts[b.counter] ?? 0
        return (b.mode === 'now' ? now : Math.max(0, now - (seen[b.counter] ?? now))) + (b.plus ? (counts[b.plus] ?? 0) : 0)
      },
    }),
    [counts, tick, fresh, online, markSeen, poll, seen],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
