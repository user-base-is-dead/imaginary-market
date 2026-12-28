/*
 * Signing out loads the home page afresh, which drops every bit of the signed-in state at once.
 * When another device signs this one out, the server says so over the event stream and the page follows.
 */
let leaving = false
export const leave = () => void (leaving = true)
export const stay = () => void (leaving = false)

export function goodbye() {
  leaving = true
  localStorage.removeItem('im.cart')
  localStorage.removeItem('im.searches')
  window.location.assign('/')
}

/** This device was signed out from elsewhere. The admin panel has its own sign-in and notices by itself. */
export function signedOutElsewhere() {
  if (leaving || /^\/admin(\/|$)/.test(location.pathname)) return
  leaving = true
  localStorage.removeItem('im.cart')
  localStorage.removeItem('im.searches')
  window.location.reload()
}

/** Fired when somebody signs in or out in this tab. */
export const SESSION_CHANGED = 'im:session'

/** Fired when the account was asked for again: something about it may be new. */
export const ME_CHANGED = 'im:me'

/** Fired when the list of signed-in devices changed. */
export const DEVICES_CHANGED = 'im:devices'

/** Fired when a seller's store application gets a question, approval, or rejection in real time. */
export const STORE_CHANGED = 'im:store-update'
