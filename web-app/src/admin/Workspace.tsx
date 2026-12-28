import { useState, useEffect } from 'react'
import { call } from '../api'
import { useTitle } from '../lib/useTitle'
import { useInitial } from './seed'
import { useAdmin } from './AdminApp'
import { useLiveReload } from './live'
import { PageHead } from './Layout'
import { Search } from './sections'
import { ask } from '../components/confirm'

function useWorkspace<T>(path: string) {
  const [data, set] = useState(useInitial<T>())
  const { handle } = useAdmin()
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [notice, say] = useState('')
  const refresh = async () => set(await call<T>('GET', '/admin/' + path))
  async function run(action: () => Promise<string>) {
    wait(true)
    fail('')
    say('')
    try {
      say(await action())
      await refresh()
    } catch (e) {
      fail(handle(e))
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    if (!data) void run(async () => '')
  }, [])
  // Live: refresh quietly, without touching notices or the busy state.
  useLiveReload(() => refresh().catch(() => undefined))
  return {
    data,
    busy,
    run,
    fail,
    info: (
      <>
        {error && (
          <p role="alert" className="adm-error">
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
      </>
    ),
  }
}
type Letter = {
  id: string
  sender: string
  recipient: string
  subject: string
  seen: boolean
  starred: boolean
  archived: boolean
  sent: boolean
  deleted: string | null
  createdAt: string
}
type Inbox = {
  rows: Letter[]
  hours: number
  lastCleanup: { at: string; removed: number; error: string | null } | null
  autoSync: boolean
  lastSync: { at: string; ok: boolean } | null
  smtp: boolean
  imap: boolean
  from: string
}
const folders = ['Inbox', 'Starred', 'Sent', 'Archive', 'Trash']
const blank = { to: '', subject: '', text: '', reply: '' }

const stamp = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
})
/** 19 Dec 2026, 2:05 pm */
const dateTime = (d: string | number | Date) => stamp.format(new Date(d))
/** "1 hour", "36 hours", "3 days" */
function span(hours: number) {
  if (hours % 24 === 0 && hours >= 48) return hours / 24 + ' days'
  if (hours === 24) return '24 hours (1 day)'
  return hours + (hours === 1 ? ' hour' : ' hours')
}
const PRESETS = [1, 6, 12, 24, 72, 168, 720]
/** When a message is deleted for good (counted from when it was sent or received), or null when auto-delete is off. */
const dueAt = (m: Letter, hours: number) => (hours ? new Date(m.createdAt).getTime() + hours * 3_600_000 : null)
/** Which folder a message sits in, for the list. */
const folderOf = (m: Letter) => (m.deleted ? 'Trash' : m.archived ? 'Archive' : m.sent ? 'Sent' : 'Inbox')

function Retention({
  data,
  busy,
  run,
  close,
}: {
  data: Inbox
  busy: boolean
  run: (action: () => Promise<string>) => Promise<void>
  close: () => void
}) {
  const custom = data.hours > 0 && !PRESETS.includes(data.hours)
  const [choice, pick] = useState<number | 'custom'>(custom ? 'custom' : data.hours)
  const [typed, type] = useState(custom ? String(data.hours) : '')
  const all = [...data.rows].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
  const hours = choice === 'custom' ? Number(typed) : choice
  const valid = Number.isInteger(hours) && hours >= (choice === 'custom' ? 1 : 0) && hours <= 8760
  const changed = valid && hours !== data.hours
  const overdue = valid && hours ? all.filter((m) => (dueAt(m, hours) ?? Infinity) <= Date.now()).length : 0
  const server = data.imap

  async function save() {
    if (!changed) return
    if (
      hours &&
      !(await ask({
        title: `Delete mail older than ${span(hours)}?`,
        body:
          `${overdue} message${overdue === 1 ? '' : 's'} qualify now. They are deleted from the panel` +
          (server ? ' and from the mailbox on the mail server' : '') +
          `. This can't be undone.`,
        confirm: 'Turn on auto-delete',
        danger: true,
      }))
    )
      return
    void run(async () => {
      const r = await call<{ hours: number; lastCleanup: Inbox['lastCleanup'] }>('POST', '/admin/mail/policy', { hours })
      return hours
        ? `Auto-delete set to ${span(hours)}` + (overdue && r.lastCleanup ? ` · ${r.lastCleanup.removed} deleted for good` : '')
        : 'Auto-delete turned off'
    })
  }

  return (
    <section className="adm-card work-editor retention">
      <div>
        <h2>Mail auto-delete</h2>
        <p className="retention__lead">
          Every message — <strong>Inbox, Sent, Starred, Archive and Trash</strong> — is deleted for good once it is older than the
          time you pick, counted from when it was sent or received. It doesn't go to Trash first and it can't be restored.
          {server
            ? ' Synced mail is also deleted from the mailbox on the mail server, without going to the server’s Trash.'
            : ' Incoming mail sync (IMAP) is off, so only the copies in this panel exist and are deleted.'}
        </p>
      </div>

      <div className="retention__group" role="radiogroup" aria-label="Delete all mail older than">
        <span className="retention__label">Delete all mail older than</span>
        <div className="retention__chips">
          {[0, ...PRESETS].map((h) => (
            <button
              key={h}
              type="button"
              role="radio"
              aria-checked={choice === h}
              className={choice === h ? 'is-on' : ''}
              onClick={() => pick(h)}
            >
              {h === 0 ? 'Never' : h < 48 ? h + (h === 1 ? ' hour' : ' hours') : h / 24 + ' days'}
            </button>
          ))}
          <button
            type="button"
            role="radio"
            aria-checked={choice === 'custom'}
            className={choice === 'custom' ? 'is-on' : ''}
            onClick={() => pick('custom')}
          >
            Custom
          </button>
        </div>
        {choice === 'custom' && (
          <label className="retention__custom">
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={8760}
              step={1}
              placeholder="e.g. 36"
              value={typed}
              onChange={(e) => type(e.target.value)}
              autoFocus
            />
            <span>hours</span>
            <small>{valid && hours ? '= ' + span(hours) : 'Whole hours, 1 to 8760 (1 year)'}</small>
          </label>
        )}
      </div>

      <div className="retention__summary" aria-live="polite">
        {!valid ? (
          <p>Enter a whole number of hours.</p>
        ) : !hours ? (
          <p>
            <strong>Auto-delete is off.</strong> Mail is kept until you delete it yourself.
          </p>
        ) : (
          <p>
            A message sent or received now will be deleted for good on <strong>{dateTime(Date.now() + hours * 3_600_000)}</strong>
            .
            {overdue ? (
              <>
                {' '}
                <span className="retention__warn">
                  {overdue} message{overdue === 1 ? ' is' : 's are'} already older than this and will be deleted as soon as you
                  save.
                </span>
              </>
            ) : null}
          </p>
        )}
      </div>

      <div className="work-actions">
        <button className="adm-btn adm-btn--primary" disabled={busy || !changed} onClick={save}>
          {changed ? 'Save' : 'Saved'}
        </button>
        <button className="adm-btn adm-btn--ghost" onClick={close}>
          Close
        </button>
      </div>

      <div className="retention__queue">
        <h3>
          All mail <span>{all.length}</span>
        </h3>
        {all.length ? (
          <ul>
            {all.map((m) => {
              // Preview the setting being picked, so you see what it will delete before saving.
              const due = dueAt(m, valid ? hours : data.hours)
              return (
                <li key={m.id}>
                  <span className="retention__subject">{m.subject}</span>
                  <span className="retention__from">
                    <em className="retention__folder">{folderOf(m)}</em> {m.sent ? 'To ' + m.recipient : m.sender}
                  </span>
                  <span className={'retention__due' + (due ? '' : ' is-kept')}>
                    {!due
                      ? 'Kept'
                      : due <= Date.now()
                        ? changed
                          ? 'Deleted when you save'
                          : 'Deleting now'
                        : 'Deletes ' + dateTime(due)}
                    <small>
                      {m.sent ? 'Sent' : 'Received'} {dateTime(m.createdAt)}
                    </small>
                  </span>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="retention__empty">No mail yet.</p>
        )}
        {data.lastCleanup && (
          <p className={data.lastCleanup.error ? 'retention__warn' : 'retention__note'}>
            Last automatic cleanup {dateTime(data.lastCleanup.at)}:{' '}
            {data.lastCleanup.error ?? data.lastCleanup.removed + ' deleted for good'}
          </p>
        )}
      </div>
    </section>
  )
}
export function Mail() {
  useTitle('Admin · Mail')
  const { data, busy, run, info } = useWorkspace<Inbox>('mail')
  const [folder, choose] = useState('Inbox')
  const [marked, mark] = useState<string[]>([])
  const [unread, filter] = useState(false)
  const [limit, show] = useState(50)
  const clear = () => {
    mark([])
    show(50)
  }
  function bulk(action: string) {
    void run(async () => {
      const r = await call<{ updated: number }>('POST', '/admin/mail/bulk', { action, ids: marked })
      clear()
      return r.updated + ' messages updated'
    })
  }
  const [q, search] = useState('')
  const [selected, select] = useState<Letter>()
  const [body, read] = useState('')
  const [draft, edit] = useState(blank)
  const [compose, write] = useState(false)
  const [settings, configure] = useState(false)
  const post = (path: string, value: unknown) => call('POST', '/admin/mail/' + path, value)
  const patch = (m: Letter, value: Partial<Record<'starred' | 'archived' | 'deleted' | 'seen', boolean>>) =>
    run(async () => {
      await post(m.id, value)
      select(undefined)
      return 'Message updated'
    })
  const rows = data?.rows.filter(
    (m) =>
      (!unread || !m.seen) &&
      (folder === 'Trash'
        ? m.deleted
        : !m.deleted &&
          (folder === 'Starred'
            ? m.starred
            : folder === 'Archive'
              ? m.archived
              : !m.archived && m.sent === (folder === 'Sent'))) &&
      [m.subject, m.sender, m.recipient].join(' ').toLowerCase().includes(q.toLowerCase()),
  )
  const close = () => {
    select(undefined)
    write(false)
    configure(false)
  }
  async function start(m?: Letter) {
    if (draft.text && !(await ask({ title: 'Discard the current draft?', confirm: 'Discard', danger: true }))) return
    edit(m ? { ...blank, to: m.sender, reply: m.id, subject: /^re:/i.test(m.subject) ? m.subject : 'Re: ' + m.subject } : blank)
    write(true)
    configure(false)
  }
  return (
    <main className="adm-page" id="main">
      <PageHead
        title="Mail"
        sub={
          data ? (
            <>
              {(data.from || 'Outgoing SMTP not configured') +
                ' · ' +
                (data.imap ? 'IMAP configured' : 'Incoming IMAP not configured')}
              {(!data.imap || !data.smtp) && (
                <span className="adm-action-req"> · Action required</span>
              )}
            </>
          ) : undefined
        }
        actions={
          <div className="work-actions">
            {!compose && (
              <button
                className="adm-btn adm-btn--ghost"
                onClick={() => {
                  close()
                  configure(true)
                }}
              >
                Auto-delete
              </button>
            )}
            <button
              className="adm-btn adm-btn--ghost"
              disabled={busy || !data?.imap}
              onClick={() =>
                run(async () => {
                  const r = await call<{ imported: number; skipped: number }>('POST', '/admin/mail/sync', {})
                  return r.imported + ' imported · ' + r.skipped + ' skipped'
                })
              }
            >
              Sync inbox
            </button>
            {!compose && (
              <button className="adm-btn adm-btn--primary" onClick={() => start()}>
                Compose
              </button>
            )}
          </div>
        }
      />
      {info}
      {settings && data ? (
        <Retention data={data} busy={busy} run={run} close={close} />
      ) : compose ? (
        <form
          className="adm-card work-editor"
          onSubmit={(e) => {
            e.preventDefault()
            void run(async () => {
              await post('send', { ...draft, reply: draft.reply || undefined })
              edit(blank)
              close()
              choose('Sent')
              filter(false)
              clear()
              search('')
              return 'Message accepted by SMTP'
            })
          }}
        >
          {draft.reply && (
            <details className="mail-quote">
              <summary>Original message from {draft.to}</summary>
              <p>{body}</p>
            </details>
          )}
          <h2>{draft.reply ? 'Reply' : 'New message'}</h2>
          <label className="adm-field">
            To
            <input
              required
              type="email"
              readOnly={!!draft.reply}
              value={draft.to}
              onChange={(e) => edit({ ...draft, to: e.target.value })}
            />
          </label>
          <label className="adm-field">
            Subject
            <input required maxLength={300} value={draft.subject} onChange={(e) => edit({ ...draft, subject: e.target.value })} />
          </label>
          <textarea
            rows={10}
            aria-label="Email body"
            required
            maxLength={30000}
            value={draft.text}
            onChange={(e) => edit({ ...draft, text: e.target.value })}
          />
          <div className="work-actions">
            <button className="adm-btn adm-btn--primary" disabled={busy || !data?.smtp || !draft.text.trim()}>
              Send email
            </button>
            <button
              type="button"
              disabled={busy}
              className="adm-btn adm-btn--ghost"
              onClick={async () => {
                if (!draft.text || (await ask({ title: 'Discard draft?', confirm: 'Discard', danger: true }))) {
                  edit(blank)
                  close()
                }
              }}
            >
              Discard
            </button>
          </div>
        </form>
      ) : selected ? (
        <article className="adm-card work-editor">
          <div className="work-actions">
            <button className="adm-btn adm-btn--ghost" onClick={close}>
              Back to {folder}
            </button>
            {!selected.sent && !selected.deleted && (
              <button className="adm-btn adm-btn--primary" onClick={() => start(selected)}>
                Reply
              </button>
            )}
            {!selected.deleted && (
              <>
                <button
                  className="adm-btn adm-btn--ghost"
                  disabled={busy}
                  onClick={() => patch(selected, { starred: !selected.starred })}
                >
                  {selected.starred ? 'Unstar' : 'Star'}
                </button>
                <button
                  className="adm-btn adm-btn--ghost"
                  disabled={busy}
                  onClick={() => patch(selected, { archived: !selected.archived })}
                >
                  {selected.archived ? 'Unarchive' : 'Archive'}
                </button>
                <button className="adm-btn adm-btn--ghost" disabled={busy} onClick={() => patch(selected, { seen: false })}>
                  Mark unread
                </button>
              </>
            )}
            <button
              className="adm-btn adm-btn--ghost"
              disabled={busy}
              onClick={() => patch(selected, { deleted: !selected.deleted })}
            >
              {selected.deleted ? 'Restore' : 'Move to Trash'}
            </button>
            {selected.deleted && (
              <button
                className="adm-btn adm-btn--danger"
                disabled={busy}
                onClick={async () => {
                  if (
                    !(await ask({
                      title: `Delete “${selected.subject}” for good?`,
                      body: (data?.imap ? 'It is also deleted from the mailbox on the server. ' : '') + "This can't be undone.",
                      confirm: 'Delete',
                      danger: true,
                    }))
                  )
                    return
                  void run(async () => {
                    const r = await call<{ removed: number }>('POST', '/admin/mail/trash/delete', { ids: [selected.id] })
                    select(undefined)
                    return r.removed ? 'Deleted for good' : 'Nothing was deleted'
                  })
                }}
              >
                Delete forever
              </button>
            )}
          </div>
          <p className="retention__note">
            {selected.sent ? 'Sent' : 'Received'} {dateTime(selected.createdAt)}
            {selected.deleted ? ' · in Trash since ' + dateTime(selected.deleted) : ''}
            {data?.hours ? ' · deletes for good on ' + dateTime(dueAt(selected, data.hours)!) : ''}
          </p>
          <h2>{selected.subject}</h2>
          <p>
            From {selected.sender} · To {selected.recipient}
          </p>
          <div style={{ whiteSpace: 'pre-wrap' }}>{body}</div>
        </article>
      ) : (
        <section className="adm-card mailbox">
          <div className="adm-toolbar">
            <div className="adm-seg">
              {folders.map((f) => (
                <button
                  key={f}
                  className={folder === f ? 'is-on' : ''}
                  onClick={() => {
                    choose(f)
                    filter(false)
                    clear()
                  }}
                >
                  {f}
                  {f === 'Inbox' && data && <span>{data.rows.filter((m) => !m.seen && folderOf(m) === f).length}</span>}
                </button>
              ))}
            </div>
            <Search
              placeholder="Search address or subject"
              value={q}
              onChange={(v) => {
                search(v)
                clear()
              }}
            />
          </div>
          {data && (
            <div className="retention__bar">
              <span>
                {data.hours
                  ? `All mail, in every folder, is deleted for good ${span(data.hours)} after it was sent or received.`
                  : 'Auto-delete is off. Mail is kept until you delete it.'}{' '}
                <button type="button" className="adm-linkbtn" onClick={() => (close(), configure(true))}>
                  Change
                </button>
              </span>
              {folder === 'Trash' && (
                <button
                  type="button"
                  className="adm-btn adm-btn--danger adm-btn--sm"
                  disabled={busy || !data.rows.some((m) => m.deleted)}
                  onClick={async () => {
                    const n = data.rows.filter((m) => m.deleted).length
                    if (
                      !(await ask({
                        title: `Empty Trash (${n} message${n === 1 ? '' : 's'})?`,
                        body: (data.imap ? 'They are also deleted from the mailbox on the server. ' : '') + "This can't be undone.",
                        confirm: 'Empty Trash',
                        danger: true,
                      }))
                    )
                      return
                    void run(async () => {
                      const r = await call<{ removed: number }>('POST', '/admin/mail/trash/delete', {})
                      return r.removed + ' deleted for good'
                    })
                  }}
                >
                  Empty Trash
                </button>
              )}
            </div>
          )}
          <div className="mail-tools">
            <label>
              <input
                type="checkbox"
                aria-label="Select up to 100 visible messages"
                checked={!!rows?.length && rows.slice(0, Math.min(100, limit)).every((m) => marked.includes(m.id))}
                onChange={(e) => mark(e.target.checked ? (rows?.slice(0, Math.min(limit, 100)).map((m) => m.id) ?? []) : [])}
              />{' '}
              {marked.length ? marked.length + ' selected' : rows?.length === 1 ? '1 message' : (rows?.length ?? 0) + ' messages'}
            </label>
            {marked.length ? (
              <>
                {folder === 'Trash' ? (
                  <button onClick={() => bulk('restore')} disabled={busy}>
                    Restore
                  </button>
                ) : (
                  <>
                    <button onClick={() => bulk('read')} disabled={busy}>
                      Mark read
                    </button>
                    <button onClick={() => bulk('unread')} disabled={busy}>
                      Mark unread
                    </button>
                    {folder !== 'Archive' && (
                      <button onClick={() => bulk('archive')} disabled={busy}>
                        Archive
                      </button>
                    )}
                    <button onClick={() => bulk('trash')} disabled={busy}>
                      Move to Trash
                    </button>
                  </>
                )}
                <button onClick={clear}>Clear</button>
              </>
            ) : (
              <>
                <label>
                  <input
                    type="checkbox"
                    checked={unread}
                    onChange={(e) => {
                      filter(e.target.checked)
                      clear()
                    }}
                  />
                  Unread only
                </label>
                {data?.imap && (
                  <label className="mail-sync">
                    <input
                      type="checkbox"
                      checked={data.autoSync}
                      disabled={busy}
                      onChange={async (e) => {
                        const enabled = e.target.checked
                        if (
                          enabled &&
                          data.hours &&
                          !(await ask({
                            title: 'Turn on automatic sync?',
                            body: 'Auto-delete will also apply to mail imported from your mail server.',
                            confirm: 'Turn on',
                          }))
                        )
                          return
                        void run(async () => {
                          await post('auto-sync', { enabled })
                          return enabled ? 'Syncing every minute' : 'Automatic sync off'
                        })
                      }}
                    />
                    Sync every minute
                  </label>
                )}
                {data?.lastSync && (
                  <small>
                    {data.lastSync.ok ? 'Last sync' : 'Sync failed'} · {dateTime(data.lastSync.at)}
                  </small>
                )}
              </>
            )}
          </div>
          {rows?.slice(0, limit).map((m) => (
            <div className={'mail-line' + (marked.includes(m.id) ? ' checked' : '')} key={m.id}>
              <input
                aria-label={'Select ' + m.subject}
                type="checkbox"
                checked={marked.includes(m.id)}
                disabled={busy || (!marked.includes(m.id) && marked.length >= 100)}
                onChange={(e) => mark(e.target.checked ? [...marked, m.id] : marked.filter((id) => id !== m.id))}
              />
              <button
                disabled={busy}
                className="work-row"
                onClick={() =>
                  run(async () => {
                    const r = await call<{ body: string }>('GET', '/admin/mail/' + m.id)
                    if (!m.seen) await post(m.id, { seen: true })
                    read(r.body)
                    select(m)
                    return ''
                  })
                }
              >
                <span>
                  {m.starred ? '★ ' : ''}
                  {m.sent ? m.recipient : m.sender}
                </span>
                <span style={{ fontWeight: m.seen ? 400 : 650 }}>{m.subject}</span>
                <small className="work-when">
                  {dateTime(m.createdAt)}
                  {data?.hours ? <em>Deletes {dateTime(dueAt(m, data.hours)!)}</em> : null}
                </small>
              </button>
            </div>
          ))}
          {rows && rows.length > limit && (
            <button className="adm-btn adm-btn--ghost mail-more" onClick={() => show(limit + 50)}>
              Load more
            </button>
          )}
          {!rows?.length && <p className="work-empty">{busy ? 'Loading…' : q ? 'No matches' : 'No messages in ' + folder}</p>}
        </section>
      )}
    </main>
  )
}
