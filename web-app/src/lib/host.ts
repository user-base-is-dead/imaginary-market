/*
 * In the Android app the shop is this page, and Chats and Wallet are the app's own screens. Here the two talk: tellApp()
 * goes out, and the app calls window.marketApp (components/AppHost). In a browser there is no app, and nothing here acts.
 */
import { step } from './steps'

type Message =
  | { event: 'inbox' }
  | { event: 'identity'; name: string; username: string; photo: string }
  /** The page is up: the app may call it now. */
  | { event: 'ready' }
  /** The first page has its contents: the app takes its logo away. */
  | { event: 'shown' }
  /** A page has come up: the app shows the shop once the page it asked for is there. */
  | { event: 'page' }
  /** Open Chats or Wallet at this address. */
  | { event: 'open'; path: string }
  /** Go back to the part of the app this page was opened from. */
  | { event: 'back' }
  /** Who is signed in, as one text that changes with anything the app shows about them. */
  | { event: 'account'; account: string | null }
  /** What the app's Settings show beyond the account: the background, my store ('' when there is none), its chat with the admins and whether that has something new. */
  | { event: 'profile'; cover: string; store: string; storeStatus: string; storeChat: string; storeChatNew: boolean }
  /** An admin wrote about a store or decided something about it: the phone's notification opens `path`. */
  | { event: 'storeAlert'; title: string; body: string; storeId: string; path: string }
  /** The Support button of the app's own screens looks like the page's. */
  | { event: 'support'; online: boolean; unread: number }
  /** The three parts' names in the chosen language. */
  | { event: 'labels'; labels: string[] }
  /** Light or dark was chosen on the page. */
  | { event: 'theme'; choice: string }
  | { event: 'copy'; text: string }

/** What the app asks of the page. */
export interface AppCommands {
  inbox: (count: number) => void
  back: () => 'handled' | 'leave'
  go: (path: string, aside: boolean) => void
  /** Opens Support over Chats or Wallet: the page shows nothing else then. False once the app has put the page away again. */
  support: (over: boolean) => void
  /** The app's theme: the page takes the same one. */
  theme: (choice: string, dark: boolean) => void
  unread: (count: number) => void
  session: () => void
  leave: () => void
}

declare global {
  interface Window {
    marketInboxCount?: number
    MarketHost?: { postMessage: (text: string) => void }
    marketApp?: AppCommands
  }
}

/** Inside the app, and not in a frame of the page (the admin panel shows the shop in one). */
export const inApp = typeof window !== 'undefined' && Boolean(window.MarketHost) && window === window.top

export function tellApp(message: Message) {
  window.MarketHost?.postMessage(JSON.stringify(message))
}

// The app copies by itself: a page may only do that on a secure address.
if (inApp) {
  const writeText = async (text: string) => tellApp({ event: 'copy', text })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
} else if (typeof window !== 'undefined' && !navigator.clipboard) {
  // A browser at an address without https has no clipboard of its own; the old way still works there.
  const writeText = async (text: string) => {
    const field = document.createElement('textarea')
    field.value = text
    field.style.cssText = 'position:fixed;opacity:0'
    // with a dialog open, nothing outside it can be selected
    ;([...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body).append(field)
    field.select()
    const copied = document.execCommand('copy')
    field.remove()
    if (!copied) throw new Error('Copying was refused')
  }
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
}

/** The step at which the app opened a page from Chats or Wallet: going back past it returns there. */
let aside: number | null = null

/**
 * A profile page opened from the app's own Settings shows without the shop's header, like one more page of those. The mark
 * stays a little longer than the page: the app is still fading it out.
 */
let clearing = 0
const PLAIN = /^\/(profile|account|wishlist|orders)(\/|$)/
export function markAside(path: string) {
  window.clearTimeout(clearing)
  const root = document.documentElement.classList
  if (aside !== null && PLAIN.test(path)) root.add('is-aside')
  else if (aside !== null) root.remove('is-aside')
  else clearing = window.setTimeout(() => root.remove('is-aside'), 400)
}

/** Called right before the page the app asked for is opened, which will be the next step. */
export const noteAside = (on: boolean) => void (aside = on ? step() + 1 : null)

/** Going back this far leaves the page the app opened: how far to go instead, so that the shop is as it was before. */
export function leavesAside(steps: number) {
  if (aside === null || (steps && step() + steps >= aside)) return null
  const far = aside - 1 - step()
  aside = null
  return far
}

const escape = (at: Element) => at.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
const supportPanel = () => document.querySelector('#support-panel:not([hidden])')

/** Support was opened over Chats or Wallet: closing it returns there. */
let visiting = false
const pressedOutside = (e: PointerEvent) => {
  if ((e.target as Element).closest('.schat, .support-trigger')) return
  const panel = supportPanel()
  if (panel) escape(panel)
}
export function visitSupport(on: boolean) {
  visiting = on
  document.documentElement.classList.toggle('support-over', on)
  if (on) return document.addEventListener('pointerdown', pressedOutside)
  document.removeEventListener('pointerdown', pressedOutside)
  const panel = supportPanel()
  if (panel) escape(panel)
}
export function supportClosed() {
  if (visiting) tellApp({ event: 'back' })
  visiting = false
}

/** Closes what lies over the page, the topmost first. False when nothing does. */
export function closeTop() {
  const list = document.querySelector(':is(.sel-sheet, .sel-pop) [role="listbox"]')
  if (list) {
    escape(list)
    return true
  }
  const dialog = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].at(-1)
  if (dialog) {
    if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close()
    return true
  }
  const panel = supportPanel()
  if (panel) {
    const inner = panel.querySelector<HTMLElement>('[data-back]')
    if (inner) inner.click()
    else escape(panel)
    return true
  }
  const open = document.querySelector('textarea[aria-expanded="true"], :is(.hdr, .catnav) [aria-expanded="true"]')
  if (open) escape(open)
  return Boolean(open)
}
