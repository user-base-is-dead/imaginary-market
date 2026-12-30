/*
 * Most pages scroll as a whole. Product lists on a wide screen hold still and scroll
 * their results on their own; that part is marked with data-page-scroll.
 */

/** The part of the page that scrolls instead of the page, if there is one right now. */
function ownScroller() {
  const el = document.querySelector<HTMLElement>('[data-page-scroll]')
  return el && /auto|scroll/.test(getComputedStyle(el).overflowY) ? el : null
}

/** What moves when the shopper scrolls. */
export const pageScroller = () => ownScroller() ?? document.documentElement

/** True for a scroll of the page itself, not of a menu or a list on it. */
export const isPageScroll = (e: Event) => e.target === document || (e.target instanceof HTMLElement && e.target.hasAttribute('data-page-scroll'))

export function scrollPage(y: number) {
  const own = ownScroller()
  if (own) own.scrollTop = y
  window.scrollTo(0, own ? 0 : y)
}
