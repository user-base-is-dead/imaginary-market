import './hoverLabel.css'

/*
 * No browser labels under the mouse, anywhere. Everything that has a `title` gets a label in the site's own look
 * instead, and none at all when the same words can already be read on it.
 * While the mouse is on something its `title` is empty, which keeps the browser quiet; it is put back afterwards.
 */
const WAIT = 350
const GAP = 8

const flat = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().toLowerCase()

/** Whether the words are already there to read, in full. */
function readable(el: Element, words: string) {
  if (el instanceof HTMLInputElement) return flat(el.value) === flat(words)
  const shown = el instanceof HTMLElement ? el.innerText : el.textContent
  if (!flat(shown).includes(flat(words))) return false
  return ![el, ...el.querySelectorAll('*')].some((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).textOverflow === 'ellipsis')
}

export function hoverLabels() {
  let quiet = new Map<Element, string>()
  let on: Element | null = null
  let timer = 0
  let box: HTMLDivElement | undefined

  const hide = () => {
    window.clearTimeout(timer)
    if (!box?.classList.contains('is-on')) return
    box.classList.remove('is-on')
    if (box.matches(':popover-open')) box.hidePopover()
  }

  const show = () => {
    const words = on && quiet.get(on)
    if (!on?.isConnected || !words || on instanceof HTMLIFrameElement || readable(on, words)) return hide()
    if (!box) {
      box = document.createElement('div')
      box.className = 'hover-label'
      box.setAttribute('aria-hidden', 'true')
      box.setAttribute('popover', 'manual')
      document.body.append(box)
    }
    box.textContent = words
    box.classList.add('is-on')
    // as a popover it is above open windows too
    if (box.showPopover && !box.matches(':popover-open')) box.showPopover()
    const at = on.getBoundingClientRect()
    const { offsetWidth: w, offsetHeight: h } = box
    const below = at.bottom + GAP
    const top = below + h > window.innerHeight - GAP ? Math.max(GAP, at.top - GAP - h) : below
    const left = Math.min(Math.max(GAP, at.left + at.width / 2 - w / 2), document.documentElement.clientWidth - w - GAP)
    box.style.top = `${Math.round(top)}px`
    box.style.left = `${Math.round(left)}px`
  }

  // The page may change a label, or take it away, while the mouse is on it.
  const watch = new MutationObserver((changes) => {
    for (const { target } of changes) {
      const el = target as Element
      const now = el.getAttribute('title')
      if (now) {
        quiet.set(el, now)
        el.setAttribute('title', '')
      } else if (now === null) quiet.delete(el)
      if (el === on && box?.classList.contains('is-on')) show()
    }
  })

  const leave = () => {
    hide()
    watch.disconnect()
    for (const [el, words] of quiet) if (el.getAttribute('title') === '') el.setAttribute('title', words)
    quiet = new Map()
    on = null
  }

  const enter = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    const next = e.target instanceof Element ? e.target.closest('[title]') : null
    if (next === on) return
    leave()
    if (!next) return
    on = next
    for (let el: Element | null = next; el; el = el.parentElement) {
      const words = el.getAttribute('title')
      if (!words) continue
      quiet.set(el, words)
      el.setAttribute('title', '')
      watch.observe(el, { attributes: true, attributeFilter: ['title'] })
    }
    timer = window.setTimeout(show, WAIT)
  }

  document.addEventListener('pointerover', enter, true)
  document.documentElement.addEventListener('pointerleave', leave)
  for (const name of ['pointerdown', 'keydown', 'wheel', 'scroll']) window.addEventListener(name, hide, { capture: true, passive: true })
}
