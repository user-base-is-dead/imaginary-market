import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { call } from '../api'
import { Composer, History, TicketId, useSupportEvents, useSupportThread, type Status } from '../components/SupportThread'
import Icon from '../components/Icon'
import { useTitle } from '../lib/useTitle'
import { useAdmin } from './AdminApp'
import { useInitial } from './seed'
import { AgentName, SupportAvailability } from './support-hours'
import './SupportInbox.css'

type Row = { id: string; subject: string; who: string; unread: number; lastAt: string; last: string }
type Queue = { counts: Record<Status, number>; more: boolean; threads: Row[] }
type Contact = { phone: string; contactEmail: string; name: string | null; username: string | null; email: string | null }
const labels = { pending: 'Requests', open: 'Open', closed: 'Closed' }
const when = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
})
const btn = 'adm-btn adm-btn--sm adm-btn--'

export function SupportInbox() {
  useTitle('Admin · Support chat')
  const { handle } = useAdmin()
  const [params, setParams] = useSearchParams()
  const active = params.get('thread')
  const [status, setStatus] = useState<Status>('pending')
  const [queue, setQueue] = useState(useInitial<Queue>())
  const [error, setError] = useState('')
  const [q, search] = useState('')
  const [term, setTerm] = useState('')
  const [offset, page] = useState(0)
  const [tick, refresh] = useState(0)
  const req = useRef(0)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setTerm(q)
      page(0)
    }, 220)
    return () => clearTimeout(timer)
  }, [q])
  const load = useCallback(async () => {
    const seq = ++req.current
    try {
      const result = await call<Queue>(
        'GET',
        '/admin/support?' + new URLSearchParams({ status, q: term, offset: String(offset) }),
      )
      if (seq !== req.current) return
      if (!result.threads.length && offset > 0) {
        page(offset - 50)
        return
      }
      setQueue(result)
      setError('')
    } catch (e) {
      if (seq === req.current) setError(handle(e))
    }
  }, [status, term, offset, handle])
  useEffect(() => {
    void load()
  }, [load])
  useSupportEvents('/admin/support', () => {
    void load()
    refresh((n) => n + 1)
  })
  const select = (id?: string) => setParams(id ? { thread: id } : {})
  const tab = (next: Status, reset = true) => {
    if (reset) select()
    setStatus(next)
    page(0)
    search('')
    setTerm('')
    setQueue(undefined)
  }
  return (
    <main className="adm-page helpdesk" id="main">
      <header className="helpdesk__head">
        <h1>Support chat</h1>
        <SupportAvailability />
        <div className="helpdesk__tabs">
          {(Object.keys(labels) as Status[]).map((key) => (
            <button type="button" key={key} aria-pressed={key === status} onClick={() => tab(key)}>
              {labels[key]} <span>{queue?.counts[key] ?? '…'}</span>
            </button>
          ))}
        </div>
      </header>
      <section className={'adm-card helpdesk__desk' + (active ? ' has-active' : '')}>
        <aside className="helpdesk__queue">
          <div className="helpdesk__search">
            <Icon name="search" size={16} />
            <input
              aria-label="Find conversations"
              type="search"
              placeholder="Search subject, user or chat ID"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
          </div>
          {error ? (
            <p className="helpdesk__error" role="alert">
              {error} <button onClick={load}>Retry</button>
            </p>
          ) : (
            <div className="helpdesk__rows">
              {queue?.threads.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  className="helpdesk__row"
                  onClick={() => select(row.id)}
                  aria-current={active === row.id}
                >
                  <div>
                    <span>{row.who}</span>
                    <time>{when.format(new Date(row.lastAt))}</time>
                  </div>
                  <div>
                    <strong>{row.subject}</strong>
                    {!!row.unread && <b>{row.unread}</b>}
                  </div>
                  <span>{row.last || 'Photo'}</span>
                </button>
              ))}
              {!queue?.threads.length && (
                <p className="helpdesk__empty">
                  {!queue
                    ? 'Loading…'
                    : term
                      ? 'No matching chats'
                      : status === 'pending'
                        ? 'No requests to review'
                        : 'No ' + status + ' chats'}
                </p>
              )}
            </div>
          )}
          {(!!offset || queue?.more) && (
            <div className="helpdesk__pages">
              <button disabled={!offset} onClick={() => page(offset - 50)} className={btn + 'ghost'}>
                Previous
              </button>
              <button disabled={!queue?.more} onClick={() => page(offset + 50)} className={btn + 'ghost'}>
                Next
              </button>
            </div>
          )}
        </aside>
        {active ? (
          <Conversation
            id={active}
            key={active}
            tick={tick}
            select={select}
            onStatus={(s) => {
              if (s !== status) tab(s, false)
            }}
            onRead={load}
          />
        ) : (
          <div className="helpdesk__blank">
            <Icon name="inbox" size={32} />
            <h2>
              {status === 'pending' ? 'Review chat requests' : status === 'open' ? 'Reply to customers' : 'Closed conversations'}
            </h2>
            <p>
              {status === 'pending'
                ? 'Choose a request to see contact details and approve or decline.'
                : status === 'open'
                  ? 'Select a conversation to read and reply.'
                  : 'Closed chats are read-only. Customers can reference them in a new request.'}
            </p>
            <small>Chats close after 7 days of inactivity.</small>
          </div>
        )}
      </section>
    </main>
  )
}

function Conversation({
  id,
  tick,
  select,
  onStatus,
  onRead,
}: {
  id: string
  tick: number
  select: (id?: string) => void
  onStatus: (s: Status) => void
  onRead: () => void
}) {
  const { handle } = useAdmin()
  const path = '/admin/support/' + encodeURIComponent(id)
  const feed = useSupportThread(path, true)
  const { thread, pull } = feed
  const [contact, setContact] = useState<Contact>()
  const [reason, setReason] = useState('')
  const [closing, setClosing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const initialTick = useRef(tick)
  useEffect(() => {
    if (initialTick.current !== tick) void pull()
  }, [pull, tick])
  useEffect(() => {
    if (thread) onStatus(thread.status)
  }, [thread?.status, onStatus])
  useEffect(() => {
    if (thread?.status === 'open') onRead()
  }, [thread?.status, feed.messages.length, onRead])
  useEffect(() => {
    void call<Contact>('GET', path + '/contact').then(setContact, (e) => setError(handle(e)))
  }, [path, handle])
  const decide = async (status: 'open' | 'closed') => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await call('POST', path + '/status', { status, reason: status === 'closed' ? reason.trim() : undefined })
      setClosing(false)
      await pull()
    } catch (e) {
      setError(handle(e))
      void pull()
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="helpdesk__thread">
      <header>
        <button className="helpdesk__back" type="button" aria-label="Back to queue" onClick={() => select()}>
          <Icon name="chevronLeft" size={20} />
        </button>
        <div>
          <h2 title={thread?.subject}>{thread?.subject ?? 'Conversation'}</h2>
          <TicketId id={id} />
        </div>
        {thread && <span data-status={thread.status}>{thread.status === 'pending' ? 'Pending' : labels[thread.status]}</span>}
        {thread?.status === 'open' && !closing && (
          <button type="button" className={btn + 'ghost'} onClick={() => setClosing(true)}>
            Close chat
          </button>
        )}
      </header>
      {(error || feed.error) && (
        <p className="helpdesk__error" role="alert">
          {error || feed.error}
        </p>
      )}
      {contact && (
        <details className="helpdesk__details" key={thread?.status} open={thread?.status === 'pending'}>
          <summary>{contact.username ? '@' + contact.username : 'Guest'} · Contact details</summary>
          <dl>
            {contact.email && (
              <>
                <dt>Account</dt>
                <dd>
                  {contact.name} · {contact.email}
                </dd>
              </>
            )}
            <dt>Contact email</dt>
            <dd>{contact.contactEmail || 'Unavailable'}</dd>
            <dt>Backup phone</dt>
            <dd>{contact.phone || 'Unavailable'}</dd>
            {thread?.expiresAt && (
              <>
                <dt>Idle expiry</dt>
                <dd>{when.format(new Date(thread.expiresAt))} IST</dd>
              </>
            )}
            {thread?.previousId && (
              <>
                <dt>Previous chat</dt>
                <dd>
                  <button type="button" onClick={() => select(thread.previousId!)}>
                    {thread.previousId}
                  </button>
                </dd>
              </>
            )}
          </dl>
        </details>
      )}
      <History feed={feed} staff>
        {thread?.status === 'closed' && <p className="helpdesk__closed">This chat has been closed. {thread.closeReason}</p>}
      </History>
      {thread?.status === 'closed' && (
        <div className="helpdesk__decide">
          <button type="button" className="adm-btn adm-btn--primary" disabled={busy} onClick={() => decide('open')}>
            <Icon name="refresh" size={15} /> Reopen chat
          </button>
        </div>
      )}
      {thread &&
        thread.status !== 'closed' &&
        (closing ? (
          <form
            className="helpdesk__decision"
            onSubmit={(e) => {
              e.preventDefault()
              if (reason.trim()) void decide('closed')
            }}
          >
            <label>
              Reason (the customer sees this)
              <textarea
                rows={2}
                required
                value={reason}
                maxLength={500}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Write why this chat is being closed"
              />
            </label>
            <div>
              <button type="button" className={btn + 'ghost'} disabled={busy} onClick={() => setClosing(false)}>
                Cancel
              </button>
              <button type="submit" className={btn + 'danger'} disabled={busy}>
                {thread.status === 'pending' ? 'Confirm decline' : 'Confirm closure'}
              </button>
            </div>
          </form>
        ) : thread.status === 'pending' ? (
          <div className="helpdesk__decide">
            <button type="button" className="adm-btn adm-btn--danger" disabled={busy} onClick={() => setClosing(true)}>
              Decline
            </button>
            <button type="button" className="adm-btn adm-btn--primary" disabled={busy} onClick={() => decide('open')}>
              Approve chat
            </button>
          </div>
        ) : (
          <>
            <AgentName id={thread.id} name={thread.agentName ?? ''} onSaved={pull} />
            <Composer feed={feed} staff />
          </>
        ))}
    </section>
  )
}
