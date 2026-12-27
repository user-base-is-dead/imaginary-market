/** The three parts of the site, in the order they are shown. */
export type Section = 'shop' | 'chats' | 'wallet'

export function sectionOf(path: string): Section {
  // An invitation to a group and a link to a message open in chats too.
  if (/^\/(chats\/*$|(join|m)\/)/.test(path)) return 'chats'
  return /^\/wallet\/*$/.test(path) ? 'wallet' : 'shop'
}

/** The part someone is on the way to: signing in to open Chats or Wallet already counts as being there. */
export function headedFor(path: string, search: string): Section {
  if (!/^\/(login|register|verify)\/*$/.test(path)) return sectionOf(path)
  return sectionOf((new URLSearchParams(search).get('next') ?? '').split(/[?#]/)[0])
}
