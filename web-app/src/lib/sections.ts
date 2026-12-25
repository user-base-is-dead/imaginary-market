/** The three parts of the site, in the order they are shown. */
export type Section = 'shop' | 'chats' | 'wallet'

export function sectionOf(path: string): Section {
  // An invitation to a group and a link to a message open in chats too.
  if (/^\/(chats\/*$|(join|m)\/)/.test(path)) return 'chats'
  return /^\/wallet\/*$/.test(path) ? 'wallet' : 'shop'
}
