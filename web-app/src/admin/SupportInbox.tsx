import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { adminApi, call } from '../api'
import { setCategories } from '../lib/categories'
import { Composer, History, TicketId, useSupportEvents, useSupportThread, type Status } from '../components/SupportThread'
import Icon from '../components/Icon'
import { useTitle } from '../lib/useTitle'
import { useAdmin } from './AdminApp'
import { useInitial } from './seed'
import { ApprovalItem, useApproval } from './ApprovalItem'
import { blank, Editor } from './categories'
import { useLive } from './live'
import { useStore } from '../state/store'
import { AgentName, SupportAvailability } from './support-hours'
import './SupportInbox.css'

type Kind = 'support' | 'listing' | 'category'
type Row = { id: string; subject: string; outcome: '' | 'approved' | 'declined'; who: string; unread: number; lastAt: string; last: string }
type Queue = { counts: Record<Status, number>; more: boolean; threads: Row[] }
type Contact = { phone: string; contactEmail: string; name: string | null; username: string | null; email: string | null }
const labels = { pending: 'Requests', open: 'Open', closed: 'Closed' }
/* Approvals are chats like any other. Each kind has its own page, so customers' questions don't get lost between them. */
const pages: Record<Kind, { title: string; first: string; intro: string; none: string }> = {
  support: { title: 'Support chat', first: 'Requests', intro: 'Choose a request to see contact details and approve or decline.', none: 'No requests to review' },
  listing: { title: 'Listing approvals', first: 'Waiting', intro: 'Choose a listing to check it, open a ticket to ask the seller something, and approve or decline it.', none: 'No listings waiting' },
  category: { title: 'Category approvals', first: 'Waiting', intro: 'Choose a request to read why the seller wants the category, and approve or decline it.', none: 'No category requests waiting' },
}
const when = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
})
const btn = 'adm-btn adm-btn--sm adm-btn--'

export function SupportInbox({ kind }: { kind: Kind }) {
  const texts = pages[kind]
  useTitle('Admin · ' + texts.title)
  const { handle } = useAdmin()
  const [params, setParams] = useSearchParams()
  const active = params.get('thread')
  const [status, setStatus] = useState<Status>('pending')
  const first = useInitial<Queue>()
  const [queue, setQueue] = useState(kind === 'support' ? first : undefined)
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
        '/admin/support?' + new URLSearchParams({ kind, status, q: term, offset: String(offset) }),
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
  }, [kind, status, term, offset, handle])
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
        <h1>{texts.title}</h1>
        {kind === 'support' && <SupportAvailability />}
        <div className="helpdesk__tabs">
          {(Object.keys(labels) as Status[]).map((key) => (
            <button type="button" key={key} aria-pressed={key === status} onClick={() => tab(key)}>
              {key === 'pending' ? texts.first : labels[key]} <span>{queue?.counts[key] ?? '…'}</span>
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
                  <span>
                    {row.outcome && <i data-outcome={row.outcome}>{row.outcome === 'approved' ? 'Approved' : 'Declined'}</i>}
                    {row.last || 'Photo'}
                  </span>
                </button>
              ))}
              {!queue?.threads.length && (
                <p className="helpdesk__empty">
                  {!queue
                    ? 'Loading…'
                    : term
                      ? 'No matching chats'
                      : status === 'pending'
                        ? texts.none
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
              {kind !== 'support' ? texts.title : status === 'pending' ? 'Review chat requests' : status === 'open' ? 'Reply to customers' : 'Closed conversations'}
            </h2>
            <p>
              {kind !== 'support' || status === 'pending'
                ? texts.intro
                : status === 'open'
                  ? 'Select a conversation to read and reply.'
                  : 'Closed chats are read-only. Customers can reference them in a new request.'}
            </p>
            <small>{kind === 'support' ? 'Chats close after 7 days of inactivity.' : 'The seller sees a ticket in Support only if you open one. It closes when you decide.'}</small>
          </div>
        )}
      </section>
    </main>
  )
}

type Form = 'ticket' | 'close' | 'decline' | 'reopen' | 'mail'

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
  const { toast } = useStore()
  const { refresh } = useLive()
  const path = '/admin/support/' + encodeURIComponent(id)
  const feed = useSupportThread(path, true)
  const { thread, pull } = feed
  const [contact, setContact] = useState<Contact>()
  const [text, setText] = useState('')
  const [form, setForm] = useState<Form | null>(null)
  const [approving, setApproving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const initialTick = useRef(tick)
  const approval = useApproval(thread?.kind, thread?.refId, tick + (thread?.status ?? ''))
  const { item, waiting } = approval
  const approvals = Boolean(thread && thread.kind !== 'support')
  const request = item && 'request' in item ? item.request : null
  useEffect(() => {
    if (initialTick.current !== tick) void pull()
  }, [pull, tick])
  useEffect(() => {
    if (thread) onStatus(thread.status)
  }, [thread?.status, onStatus])
  useEffect(() => {
    if (thread && (thread.status === 'open' || thread.kind !== 'support')) onRead()
  }, [thread?.status, thread?.kind, feed.messages.length, onRead])
  useEffect(() => {
    void call<Contact>('GET', path + '/contact').then(setContact, (e) => setError(handle(e)))
  }, [path, handle])
  const open = (next: Form | null) => {
    setForm(next)
    setText('')
    setError('')
  }
  const run = async (work: () => Promise<unknown>, done?: string) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await work()
      setForm(null)
      setText('')
      if (done) toast({ title: done, tone: 'success' })
      await pull()
      void refresh()
    } catch (e) {
      setError(handle(e))
      approval.reload()
      void pull()
    } finally {
      setBusy(false)
    }
  }
  /** An empty reason is left out, so the other side sees none. */
  const status = (next: 'open' | 'closed') => call('POST', path + '/status', { status: next, reason: text.trim() || undefined })
  const decide = (approve: boolean) => {
    if (item && 'listing' in item && item.listing)
      return call('POST', '/admin/listing-review/' + item.listing.id, { approve, version: item.listing.review_version, message: text.trim() })
    return adminApi.declineCategory(request!.id, text.trim())
  }
  const words: Record<Form, { label: string; hint: string; send: string; danger?: boolean; needed?: boolean; run: () => Promise<unknown>; done?: string }> = {
    ticket: { label: 'Message to the seller', hint: 'What do you need from them?', send: 'Open ticket', needed: true, run: () => call('POST', path, { body: text.trim() }), done: 'Ticket opened with the seller' },
    close: { label: 'Reason (optional)', hint: 'Left empty, no reason is sent', send: thread?.status === 'pending' ? 'Decline' : approvals ? 'Close ticket' : 'Close chat', danger: true, run: () => status('closed') },
    decline: { label: 'Reason (optional)', hint: 'Left empty, no reason is sent', send: 'Decline', danger: true, run: () => decide(false), done: 'Declined' },
    reopen: { label: 'Message (optional)', hint: 'Left empty, no message is sent', send: 'Reopen', run: () => status('open') },
    mail: { label: 'Email to the seller', hint: 'What would you like to know?', send: 'Send email', needed: true, run: () => adminApi.mailAboutCategory(request!.id, `Your category request: ${request!.name}`, text.trim()), done: 'Email sent' },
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
        {thread && (
          <span data-status={thread.outcome || thread.status}>
            {thread.outcome === 'approved' ? 'Approved' : thread.outcome === 'declined' ? 'Declined' : thread.status === 'pending' ? 'Pending' : labels[thread.status]}
          </span>
        )}
        {thread && thread.status !== 'closed' && (thread.status === 'open' || approvals) && !waiting && !form && (
          <button type="button" className={btn + 'ghost'} onClick={() => open('close')}>
            {approvals ? 'Close ticket' : 'Close chat'}
          </button>
        )}
      </header>
      {(error || feed.error || approval.error) && (
        <p className="helpdesk__error" role="alert">
          {error || feed.error || approval.error}
        </p>
      )}
      {approvals && item && (
        <details className="helpdesk__details helpdesk__details--item" key={thread!.kind + waiting} open={waiting && !request}>
          <summary>{thread!.kind === 'listing' ? 'Listing' : 'Category request'} · Details</summary>
          <ApprovalItem item={item} />
        </details>
      )}
      {contact && (
        <details className="helpdesk__details" key={thread?.status} open={thread?.status === 'pending' && !approvals}>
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
                <dt>{approvals ? 'Previous ticket' : 'Previous chat'}</dt>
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
        {thread?.status === 'closed' && (
          <p className="helpdesk__closed">
            {thread.outcome === 'approved' ? 'Approved. ' : thread.outcome === 'declined' ? 'Declined. ' : ''}
            {approvals ? 'This ticket is closed.' : 'This chat has been closed.'} {thread.closeReason}
          </p>
        )}
      </History>
      {form ? (
        <form
          className="helpdesk__decision"
          onSubmit={(e) => {
            e.preventDefault()
            void run(words[form].run, words[form].done)
          }}
        >
          <label>
            {words[form].label}
            <textarea rows={2} autoFocus required={words[form].needed} minLength={words[form].needed ? 2 : undefined} value={text} maxLength={form === 'mail' ? 2000 : 500} onChange={(e) => setText(e.target.value)} placeholder={words[form].hint} />
          </label>
          <div>
            <button type="button" className={btn + 'ghost'} disabled={busy} onClick={() => open(null)}>
              Cancel
            </button>
            <button type="submit" className={btn + (words[form].danger ? 'danger' : 'primary')} disabled={busy}>
              {words[form].send}
            </button>
          </div>
        </form>
      ) : thread?.status === 'closed' ? (
        <div className="helpdesk__decide">
          {thread.outcome === 'declined' && item && !waiting && <small>Reopening puts it back in line for your decision.</small>}
          <button type="button" className="adm-btn adm-btn--primary" disabled={busy} onClick={() => open('reopen')}>
            <Icon name="refresh" size={15} /> {approvals ? 'Reopen ticket' : 'Reopen chat'}
          </button>
        </div>
      ) : thread && !approvals && thread.status === 'pending' ? (
        <div className="helpdesk__decide">
          <button type="button" className="adm-btn adm-btn--danger" disabled={busy} onClick={() => open('close')}>
            Decline
          </button>
          <button type="button" className="adm-btn adm-btn--primary" disabled={busy} onClick={() => run(() => status('open'))}>
            Approve chat
          </button>
        </div>
      ) : (
        waiting && (
          <div className="helpdesk__decide">
            {request && item && 'request' in item && item.smtp && (
              <button type="button" className="adm-btn adm-btn--ghost" disabled={busy} onClick={() => open('mail')}>
                <Icon name="mail" size={16} /> Email
              </button>
            )}
            {!thread?.shared && (
              <button type="button" className="adm-btn adm-btn--ghost" disabled={busy} onClick={() => open('ticket')}>
                <Icon name="chat" size={16} /> Open ticket
              </button>
            )}
            <button type="button" className="adm-btn adm-btn--danger" disabled={busy} onClick={() => open('decline')}>
              Decline
            </button>
            <button type="button" className="adm-btn adm-btn--primary" disabled={busy} onClick={() => (request ? setApproving(true) : run(() => decide(true), 'Published'))}>
              <Icon name="check" size={16} /> {request ? 'Approve' : 'Approve & publish'}
            </button>
          </div>
        )
      )}
      {thread && thread.status !== 'closed' && !form && (approvals ? thread.shared : thread.status === 'open') && (
        <>
          {!approvals && <AgentName id={thread.id} name={thread.agentName ?? ''} onSaved={pull} />}
          <Composer feed={feed} staff />
        </>
      )}
      {request && (
        <Editor
          open={approving}
          request={request}
          initial={{ ...blank, name: request.name }}
          onClose={() => setApproving(false)}
          onSaved={(d, name) => {
            setCategories(d.categories)
            setApproving(false)
            toast({ title: `${name} is open to everyone`, tone: 'success' })
            void pull()
            void refresh()
          }}
        />
      )}
    </section>
  )
}
