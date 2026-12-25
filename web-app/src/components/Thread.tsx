import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { adminApi } from '../api'
import type { OrderChatMessage } from '../api/types'
import { useAdmin } from '../admin/AdminApp'
import { useStore } from '../state/store'
import Icon from './Icon'

const time = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
/** How many messages the server sends in one go. */
const PAGE = 60

/** The messages of one order chat, kept up to date while the page is looked at. */
function useMessages(id: string) {
  const { handle } = useAdmin()
  const [messages, setMessages] = useState<OrderChatMessage[]>([])
  const [ready, setReady] = useState(false)
  const [earlier, setEarlier] = useState(false)
  const [error, setError] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const last = useRef('')
  const busy = useRef(false)
  const atEnd = useRef(true)
  /** height of the list before older messages came in above */
  const before = useRef<number | null>(null)

  const pull = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    try {
      const first = !last.current
      const { messages: rows } = await adminApi.orderChat(id, first ? {} : { after: last.current })
      setReady(true)
      setError('')
      if (!rows.length) return
      last.current = rows.at(-1)!.id
      if (first) setEarlier(rows.length === PAGE)
      setMessages((old) => (first ? rows : [...old, ...rows]))
    } catch (e) {
      setError(handle(e))
    } finally {
      busy.current = false
    }
  }, [id, handle])

  useEffect(() => {
    const look = () => {
      if (!document.hidden) void pull()
    }
    look()
    const timer = window.setInterval(look, 2500)
    document.addEventListener('visibilitychange', look)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', look)
    }
  }, [pull])

  const older = async () => {
    try {
      const { messages: rows } = await adminApi.orderChat(id, { before: messages[0].id })
      before.current = list.current?.scrollHeight ?? null
      setEarlier(rows.length === PAGE)
      setMessages((old) => [...rows, ...old])
    } catch (e) {
      setError(handle(e))
    }
  }

  useLayoutEffect(() => {
    const el = list.current
    if (!el) return
    if (before.current !== null) {
      el.scrollTop += el.scrollHeight - before.current
      before.current = null
    } else if (atEnd.current) el.scrollTop = el.scrollHeight
  }, [messages])

  const onScroll = () => {
    const el = list.current
    if (el) atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
  }
  const toEnd = () => void (atEnd.current = true)
  return { messages, ready, earlier, error, list, onScroll, pull, older, toEnd }
}

const from = (m: OrderChatMessage) => (m.role === 'admin' ? 'Imaginary Market' : (m.role === 'buyer' ? 'Buyer' : 'Seller') + (m.user ? ' @' + m.user : ' (deleted account)'))

/** The admin's side of an order chat: the same messages buyer and seller see in Chats. */
export default function Thread({ id }: { id: string }) {
  const { handle } = useAdmin()
  const { toast } = useStore()
  const feed = useMessages(id)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async (e?: FormEvent) => {
    e?.preventDefault()
    if (!text.trim() || busy) return
    setBusy(true)
    try {
      await adminApi.writeOrderChat(id, text.trim())
      setText('')
      feed.toEnd()
      void feed.pull()
    } catch (x) {
      toast({ title: handle(x), tone: 'error' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="othread">
      <div className="othread__list" ref={feed.list} onScroll={feed.onScroll} role="log">
        {feed.earlier && (
          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => void feed.older()}>
            Earlier messages
          </button>
        )}
        {feed.ready && !feed.messages.length && !feed.error && <p className="othread__none">Nobody has written yet. Buyer and seller both see what you write here.</p>}
        {feed.messages.map((m) => (
          <article key={m.id} className={m.role === 'admin' ? 'is-admin' : ''}>
            <small>
              <b>{from(m)}</b> {time.format(new Date(m.createdAt))}
            </small>
            <p>{m.body}</p>
          </article>
        ))}
      </div>
      {feed.error && <p role="alert">{feed.error}</p>}
      <form onSubmit={send}>
        <textarea
          rows={1}
          maxLength={4000}
          value={text}
          readOnly={busy}
          aria-label="Message to buyer and seller"
          placeholder="Write to buyer and seller as Imaginary Market…"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
            e.preventDefault()
            void send()
          }}
        />
        <button type="submit" className="adm-btn adm-btn--primary" disabled={busy || !text.trim()}>
          <Icon name="send" size={16} /> Send
        </button>
      </form>
    </div>
  )
}
