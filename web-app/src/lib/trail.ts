/* Which page each step of this tab's history belongs to, so Back leaves a page in one go
   instead of walking through the tabs, filters and options opened on it. */
import { useLayoutEffect } from 'react'
import { useLocation } from 'react-router'
import { sectionOf } from './sections'
import { noteStep, readTrail, saveTrail, step } from './steps'

const AUTH = 'auth'
/** Chats or the wallet, looked at in between and left with the switch. */
const ASIDE = 'aside'

/** One name for a page together with all its options. */
export function pageOf(path: string, search: string) {
  if (path === '/account' || path === '/profile' || path.startsWith('/profile/')) return 'profile'
  // the product editor is a page of its own; the rest of the seller center is one page
  if (path.startsWith('/sell/products/')) return path
  if (path === '/sell' || path.startsWith('/sell/')) return new URLSearchParams(search).get('store') === 'new' ? 'sell-new' : 'sell'
  if (path === '/search') return 'search ' + (new URLSearchParams(search).get('q') ?? '')
  if (path === '/login' || path === '/register' || path === '/verify') return AUTH
  return path
}

let started = false
export function useTrail() {
  const { pathname, search, key } = useLocation()
  useLayoutEffect(() => {
    // a freshly opened address starts a new trail
    noteStep(pageOf(pathname, search), !started && step() === 0)
    started = true
  }, [pathname, search, key])
}

/** How far to go for the last different page, as a negative number; 0 when there is none. */
export function stepsBack(path: string, search: string, signedIn: boolean) {
  const trail = readTrail()
  const here = pageOf(path, search)
  const skip = (page: string | null) =>
    page === here ||
    page === ASIDE ||
    // signed in, the sign-in page would only send them forward again
    (signedIn && page === AUTH)
  let i = step() - 1
  while (i >= 0 && skip(trail[i])) i--
  return i < 0 ? 0 : i - step()
}

/**
 * Called right before the switch goes back to the shop: a page's Back then leads through the shop, past the chats and the
 * wallet opened in between. A shop page opened from a chat still goes back to that chat.
 */
export function passOver() {
  const trail = readTrail()
  for (let i = step(); i >= 0; i--) {
    const page = trail[i]
    if (page && page !== ASIDE && sectionOf(page) === 'shop') break
    trail[i] = ASIDE
  }
  saveTrail(trail)
}
