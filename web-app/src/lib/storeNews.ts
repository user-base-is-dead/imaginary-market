import type { MyStore } from '../api/types'
import { unreadStoreChat } from './storeChat'

export interface StoreNews {
  kind: 'question' | 'message' | 'approved' | 'rejected' | 'suspended'
  store: MyStore
  text: string
}

const SEEN = 'im.storeNews'
type Seen = Record<string, { status: MyStore['status']; messages: number }>

/** The store whose application waits for its owner's answer, or whose chat has something new. */
export const needsReply = (stores: MyStore[] | undefined) =>
  stores?.find((s) => s.status === 'pending' && s.applicationMessages.at(-1)?.by === 'admin') ?? stores?.find((s) => s.status !== 'rejected' && unreadStoreChat(s))

/** Where the seller reads and answers a store's chat: on its own page once the store is open. */
export const storeChatPath = (store: MyStore) => (store.status === 'approved' ? '/sell/chat?store=' : '/sell?store=') + store.id

let seen: Seen = {}
function load(): Seen {
  try {
    return JSON.parse(localStorage.getItem(SEEN) ?? 'null') ?? seen
  } catch {
    return seen
  }
}

/** What happened to my stores since this browser last looked, also while the page was closed or hidden. */
export function takeStoreNews(stores: MyStore[]): StoreNews[] {
  const before = load()
  const news: StoreNews[] = []
  for (const store of stores) {
    const old = before[store.id]
    const last = store.applicationMessages.at(-1)
    if (store.status === 'pending') {
      if (last?.by === 'admin' && store.applicationMessages.length > (old?.messages ?? 0)) news.push({ kind: 'question', store, text: last.text })
    } else if (old && old.status !== store.status) {
      news.push({ kind: store.status, store, text: store.reviewNote })
    } else if (old && last?.by === 'admin' && store.applicationMessages.length > old.messages) news.push({ kind: 'message', store, text: last.text })
  }
  seen = { ...before, ...Object.fromEntries(stores.map((s) => [s.id, { status: s.status, messages: s.applicationMessages.length }])) }
  try {
    localStorage.setItem(SEEN, JSON.stringify(seen))
  } catch {
    /* storage blocked: remembered until the page closes */
  }
  return news
}
