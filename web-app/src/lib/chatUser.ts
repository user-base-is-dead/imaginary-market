import type { ChatUser } from '../chats/api/users.js'
import { tellApp } from './host'

const CHANGED = 'im-chat-user'

/** The bio was changed on the profile page: Chats, open behind it, and the Android app show the new one. */
export function chatUserChanged(user: ChatUser) {
  window.dispatchEvent(new CustomEvent(CHANGED, { detail: user }))
  tellApp({ event: 'account', account: JSON.stringify(user) })
}

export function onChatUser(heard: (user: ChatUser) => void) {
  const listen = (e: Event) => heard((e as CustomEvent<ChatUser>).detail)
  window.addEventListener(CHANGED, listen)
  return () => window.removeEventListener(CHANGED, listen)
}
