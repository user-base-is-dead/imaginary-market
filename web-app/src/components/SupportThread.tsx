import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { call } from '../api'
import type { SupportMessage } from '../api/types'
import { shrink } from '../lib/shrink'
import { useLocale } from '../state/locale'
import { ChatBox, ChatPhoto, DraftPhoto, messageData, usePhotoDraft, Words } from './ChatParts'
import Icon from './Icon'
import './SupportThread.css'

export type Status = 'pending' | 'open' | 'closed'
export type Ticket = {
  id: string
  previousId: string | null
  subject: string
  /** a question, or something a seller wants approved */
  kind: 'support' | 'listing' | 'category'
  /** the product or category request */
  refId: string | null
  outcome: '' | 'approved' | 'declined'
  status: Status
  closeReason: string
  expiresAt: string | null
  unread: number
  lastAt?: string
  closedAt?: string | null
  createdAt?: string
  /** staff only: the name replies go out under in this chat */
  agentName?: string
  /** staff only: the person can see this chat */
  shared?: boolean
}
type Page = { thread: Ticket | null; messages: SupportMessage[]; more: boolean }

// No private data travels over the event stream. Read the current view again on
// updates, reconnection or focus. Back off polling when push is connected.
export function useSupportEvents(path: string | null, update: () => void) {
  const action = useRef(update)
  action.current = update
  useEffect(() => {
    if (!path) return
    let stream: EventSource | undefined
    let timer: number
    let batch: number | undefined
    const reset = (ms: number) => {
      clearInterval(timer)
      timer = window.setInterval(() => action.current(), ms)
    }
    function connect() {
      stream?.close()
      clearInterval(timer)
      if (document.hidden) return
      reset(4000)
      if (!window.EventSource) return
      stream = new EventSource('/api' + path + '/events')
      stream.onmessage = () => {
        // Bulk closures (and several replies in quick succession) only need one read.
        batch ??= window.setTimeout(() => {
          batch = undefined
          if (!document.hidden) action.current()
        }, 90)
      }
      stream.onopen = () => {
        reset(15000)
        action.current()
      }
      stream.onerror = () => reset(4000)
    }
    connect()
    document.addEventListener('visibilitychange', connect)
    return () => {
      document.removeEventListener('visibilitychange', connect)
      stream?.close()
      clearInterval(timer)
      clearTimeout(batch)
    }
  }, [path])
}

// Mounted per customer account or per selected admin conversation.
/** threadId: stay on that one chat (the shopper picked it); without it, the latest. */
export function useSupportThread(path: string, visible: boolean, threadId?: string) {
  const [thread, setThread] = useState<Ticket | null>()
  const [messages, setMessages] = useState<SupportMessage[]>([])
  const [more, setMore] = useState(false)
  const [error, setError] = useState('')
  const [paging, setPaging] = useState(false)
  const cursor = useRef({ id: threadId ?? '', last: 0 })
  /** Newest message there was when the chat opened. Only later ones move in. */
  const seen = useRef(Infinity)
  const request = useRef(0)
  const list = useRef<HTMLDivElement>(null)
  const anchor = useRef<number | null>(null)
  const sticky = useRef(true)
  const pull = useCallback(async () => {
    const n = ++request.current
    const { id, last } = cursor.current
    try {
      const r = await call<Page>('GET', path + (visible ? '?thread=' + (threadId ?? id) + '&after=' + (threadId && id !== threadId ? 0 : last) : '?summary=1'))
      if (n !== request.current) return
      setError('')
      setThread(r.thread)
      const same = r.thread?.id === id
      if (!visible) {
        if (!same && id) {
          cursor.current = { id: '', last: 0 }
          setMessages([])
          setMore(false)
        }
        return
      }
      if (!same) {
        sticky.current = true
        anchor.current = null
      }
      if (!same || !last) setMore(r.more)
      if (!same) seen.current = r.messages.at(-1)?.id ?? 0
      cursor.current = { id: r.thread?.id ?? '', last: r.messages.at(-1)?.id ?? (same ? last : 0) }
      if (!same || r.messages.length) setMessages((old) => (same ? [...old, ...r.messages] : r.messages))
      if (same && last && r.more) void pull()
    } catch (e) {
      if (n === request.current) setError((e as Error).message)
    }
  }, [path, visible, threadId])
  useEffect(() => {
    void pull()
    return () => {
      request.current++
    }
  }, [pull])
  const older = async () => {
    if (paging || !messages.length) return
    setPaging(true)
    const id = cursor.current.id
    try {
      const r = await call<Page>('GET', path + '?before=' + messages[0].id + '&thread=' + (threadId ?? id))
      if (id !== r.thread?.id || id !== cursor.current.id) return
      const el = list.current
      if (el) anchor.current = el.scrollHeight - el.scrollTop
      setMessages((old) => [...r.messages, ...old])
      setMore(r.more)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setPaging(false)
    }
  }
  useLayoutEffect(() => {
    const el = list.current
    if (!el) return
    if (anchor.current !== null) {
      el.scrollTop = el.scrollHeight - anchor.current
      anchor.current = null
    } else if (sticky.current) el.scrollTop = el.scrollHeight
  }, [visible, messages, thread?.status])
  return { thread, messages, seen, more, error, pull, older, paging, list, sticky, path }
}

export function TicketId({ id }: { id: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (copied) {
      const timer = window.setTimeout(() => setCopied(false), 1800)
      return () => clearTimeout(timer)
    }
  }, [copied])
  const { t } = useLocale()
  const [full, setFull] = useState(false)
  return (
    <button
      type="button"
      className="st-id"
      title={id}
      aria-label={t('Copy chat ID', 'चैट आईडी कॉपी करें', '复制会话编号') + ' ' + id}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(id)
          setCopied(true)
        } catch {
          setFull(true)
        }
      }}
    >
      {copied ? t('Copied', 'कॉपी किया', '已复制') : full ? id : 'ID ' + id.slice(0, 8).toUpperCase()}
      <Icon name={copied ? 'check' : 'copy'} size={13} />
    </button>
  )
}

export function History({
  feed,
  staff = false,
  children,
}: {
  feed: ReturnType<typeof useSupportThread>
  staff?: boolean
  children?: ReactNode
}) {
  const { t, date } = useLocale()
  const { list, sticky, messages, paging, older, more } = feed
  return (
    <div
      className="st-log"
      role="log"
      aria-live="polite"
      ref={list}
      onScroll={(e) => {
        const el = e.currentTarget
        sticky.current = el.scrollHeight - el.scrollTop - el.clientHeight < 55
      }}
    >
      {more && (
        <button className="st-older" type="button" onClick={older} disabled={paging}>
          {t('Load previous messages', 'पहले के संदेश दिखाएँ', '载入历史消息')}
        </button>
      )}
      {messages.map((m) => (
        <article className={'st-line' + (m.fromAdmin === staff ? ' st-line--sent' : '') + (m.id > feed.seen.current ? ' is-new' : '')} key={m.id}>
          {m.image && <ChatPhoto image={m.image} mine={m.fromAdmin === staff} />}
          {m.body && (
            <p>
              <Words text={m.body} tags={m.tags} out={staff} />
            </p>
          )}
          <small>
            {m.fromAdmin && m.author && <span>{m.author}</span>}
            <time dateTime={m.createdAt}>
              {date(m.createdAt, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
            </time>
          </small>
        </article>
      ))}
      {children}
    </div>
  )
}

export function Composer({ feed, staff = false }: { feed: ReturnType<typeof useSupportThread>; staff?: boolean }) {
  const { t } = useLocale()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const photo = usePhotoDraft()
  const send = async () => {
    if ((!text.trim() && !photo.file) || busy || !feed.thread) return
    setBusy(true)
    setError('')
    try {
      await call('POST', feed.path, messageData({ body: text.trim(), threadId: feed.thread.id }, photo.file && (await shrink(photo.file, 'chat'))))
      photo.clear()
      setText((value) => (value === text ? '' : value))
      feed.sticky.current = true
      void feed.pull()
    } catch (e) {
      setError((e as Error).message)
      void feed.pull()
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="st-compose"
      onSubmit={(e) => {
        e.preventDefault()
        void send()
      }}
    >
      {error && <p role="alert">{error}</p>}
      <DraftPhoto photo={photo} sending={busy} />
      <ChatBox
        value={text}
        onChange={setText}
        onSend={() => void send()}
        photo={photo}
        sending={busy}
        label={t('Message', 'संदेश', '消息')}
        placeholder={staff ? 'Write a reply…' : t('Write a message…', 'संदेश लिखें…', '输入消息…')}
      />
      <button type="submit" aria-label={t('Send', 'भेजें', '发送')} disabled={busy || (!text.trim() && !photo.file)}>
        {staff && 'Send'}
        <Icon name="send" className="ci-plain" size={18} />
      </button>
    </form>
  )
}
