import { useEffect, useRef } from 'react'

const EVERY = 15_000

/** Asks again every few seconds while the page is on screen, and at once when it comes back to it. */
export function usePoll(ask: () => unknown, on: boolean) {
  const latest = useRef(ask)
  useEffect(() => {
    latest.current = ask
  })
  useEffect(() => {
    if (!on) return
    const run = () => {
      if (document.visibilityState === 'visible') latest.current()
    }
    const timer = window.setInterval(run, EVERY)
    document.addEventListener('visibilitychange', run)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', run)
    }
  }, [on])
}
