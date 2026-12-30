import type { MyStore, StoreEntry, StoreStatus } from '../api/types'

/*
 * Every store has one chat with the admins: its application, questions, decisions,
 * suspensions and appeals. The seller finds it in the Seller Center, admins under Store chats.
 */

type Chat = { status: StoreStatus; applicationMessages: StoreEntry[] }

/** The number a seller and an admin can both name a store's chat by. It never changes. */
export const chatId = (storeId: string) => 'ST-' + storeId.slice(0, 8).toUpperCase()

/** What was last decided about the suspension: nothing yet, an appeal that waits, or that it stays. */
export function suspension(store: Chat): 'new' | 'appealed' | 'kept' | null {
  if (store.status !== 'suspended') return null
  const last = store.applicationMessages.filter((m) => ['appeal', 'kept', 'suspended', 'reopened'].includes(m.kind ?? '')).at(-1)
  return last?.kind === 'appeal' ? 'appealed' : last?.kind === 'kept' ? 'kept' : 'new'
}

const READ = 'im.storeChatRead'
let read: Record<string, number> = {}
function load() {
  try {
    read = JSON.parse(localStorage.getItem(READ) ?? 'null') ?? read
  } catch {
    /* storage blocked: remembered until the page closes */
  }
  return read
}

/** An admin wrote last, and this browser hasn't shown it in the chat yet. */
export const unreadStoreChat = (store: MyStore) => store.applicationMessages.at(-1)?.by === 'admin' && (load()[store.id] ?? 0) < store.applicationMessages.length

/** Answers true when there was something new. */
export function readStoreChat(store: MyStore) {
  if (!unreadStoreChat(store)) return false
  read = { ...load(), [store.id]: store.applicationMessages.length }
  try {
    localStorage.setItem(READ, JSON.stringify(read))
  } catch {
    /* storage blocked */
  }
  return true
}
