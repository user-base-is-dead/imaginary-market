import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useNavigationType, type Location } from 'react-router'
import { currentUser, type ChatUser } from '../chats/api/users.js'
import ChatPage from '../chats/pages/Chat/ChatPage.jsx'
import { StageWait } from '../components/Stage'
import { onChatUser } from '../lib/chatUser'
import { useTitle } from '../lib/useTitle'
import { useStore } from '../state/store'

const decode = (text: string) => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/** What an address asks for: an invitation, a message, a chat, or somebody to write to. */
function linkOf({ pathname, search, key }: Location) {
  const [, kind, first = '', second = ''] = pathname.split('/')
  const once = key + pathname + search
  if (kind === 'join' && first) return { key: once, kind: 'join', value: decode(first) }
  if (kind === 'm' && /^\d+$/.test(first) && /^\d+$/.test(second)) return { key: once, kind: 'message', chatId: first, messageId: second }
  const asked = new URLSearchParams(search)
  const chat = asked.get('chat')
  if (chat && /^\d+$/.test(chat)) return { key: once, kind: 'chat', value: chat }
  const to = asked.get('to')
  return to ? { key: once, kind: 'user', value: to } : null
}

function Title() {
  useTitle('Chats')
  return null
}

/** Chats. After the first visit it stays open behind the shop, so coming back finds everything as it was left. */
export default function Chats({ shown }: { shown: boolean }) {
  const { me } = useStore()
  const navigate = useNavigate()
  const location = useLocation()
  const arrival = useNavigationType()
  const [user, setUser] = useState<ChatUser>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const account = me?.user

  // The chat server's own view of the account: its bio, and the number it goes by there.
  useEffect(() => {
    let active = true
    let again = 0
    currentUser().then(
      (next) => {
        if (!active) return
        setUser(next)
        setError('')
      },
      (e: Error & { status?: number }) => {
        if (!active) return
        setError(e.status && e.status < 500 ? e.message : 'Chats can’t be reached right now. Trying again…')
        if (!e.status || e.status >= 500) again = window.setTimeout(() => setAttempt((n) => n + 1), 4000)
      },
    )
    return () => {
      active = false
      window.clearTimeout(again)
    }
  }, [account?.id, account?.name, account?.username, account?.avatar, account?.muted, attempt])

  useEffect(() => onChatUser(setUser), [])

  const link = useMemo(() => (shown ? linkOf(location) : null), [shown, location])
  const self = useMemo(() => user && account ? { ...user, displayName: account.name, photo: account.avatar ?? null } : user, [user, account?.name, account?.avatar])
  if (!self) return error ? <StageWait error={error} retry={() => setAttempt((n) => n + 1)} /> : <StageWait />
  return (
    <>
      {shown && <Title />}
      <ChatPage
        key={self.id}
        user={self}
        shown={shown}
        arrival={arrival}
        link={link}
        onLinkDone={() => navigate('/chats', { replace: true })}
        onOpenSite={(path: string) => navigate(path)}
      />
    </>
  )
}
