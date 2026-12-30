import { useTitle } from '../lib/useTitle'
import { useLiveReload } from './live'
import { PageHead } from './Layout'
import { Chip, Empty, Failed, Loading, Search, type Tone } from './sections'
import Icon from '../components/Icon'
import Photo from '../components/Photo'
import { smallFirst } from '../components/ProductImage'
import { rupees } from '../lib/format'
import { useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { call } from '../api'
import { ReviewChat } from '../components/ListingTools'
import './ListingDesk.css'

type Listing = {
  id: string
  title: string
  category: string
  brand: string
  region: string
  platform: string
  image: string
  store: string
  slug: string
  username: string
  status: string
  review_state: string
  review_version: number
  description: string
  delivery: string
  eta: string
  options: { label: string; price: number; stock: number }[]
  last_staff: boolean | null
}
type Event = { moderator?: string; id: string; subject: string; detail: string; at: string; username: string; target: string }
function Decision({ row, refresh }: { row: Listing; refresh: () => void }) {
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function decide(approve: boolean) {
    setBusy(true)
    try {
      await call('POST', '/admin/listing-review/' + row.id, { approve, version: row.review_version, message })
      refresh()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="decision">
      <textarea
        placeholder="Decision note · required when requesting changes"
        aria-label="Decision note"
        maxLength={2000}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
      />
      <div>
        <button className="adm-btn adm-btn--primary" disabled={busy} onClick={() => decide(true)}>
          Approve & publish
        </button>
        <button className="adm-btn adm-btn--ghost" disabled={busy || !message.trim()} onClick={() => decide(false)}>
          Request changes
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
const reviewChip: Record<string, [Tone, string]> = { pending: ['wait', 'Waiting for you'], approved: ['good', 'Approved'], changes: ['mute', 'Changes requested'], new: ['mute', 'Not sent yet'] }
const liveAs: Record<string, string> = { active: 'on sale', draft: 'draft', hidden: 'taken down' }
const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })

export function ListingDesk({ history = false }: { history?: boolean }) {
  useTitle(history ? 'Admin · Action history' : 'Admin · Listing approvals')
  const search = useLocation().search
  const [q, setQ] = useState(() => new URLSearchParams(search).get('q') ?? '')
  const [rows, setRows] = useState<Listing[]>([])
  const [events, setEvents] = useState<Event[]>([])
  const [revision, reload] = useState(0)
  useLiveReload(() => reload((n) => n + 1))
  const [page, setPage] = useState(0)
  const [before, setBefore] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    const ctrl = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const suffix = history ? '/activity?before=' + before : '?offset=' + page * 50
        const path = '/admin/listing-review' + suffix + '&q=' + encodeURIComponent(q)
        if (history) setEvents((await call<{ rows: Event[] }>('GET', path, undefined, ctrl.signal)).rows)
        else setRows((await call<{ rows: Listing[] }>('GET', path, undefined, ctrl.signal)).rows)
        setError('')
      } catch (e) {
        if (!ctrl.signal.aborted) setError((e as Error).message)
      } finally {
        if (!ctrl.signal.aborted) setLoading(false)
      }
    }, 220)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [q, page, history, revision, before])
  const again = () => reload((n) => n + 1)
  const none = q ? 'Try another search.' : ''
  return (
    <main className="adm-page review-desk" id="main">
      <PageHead
        title={history ? 'Action history' : 'Listing approvals'}
        sub={history ? 'Account, badge, store and listing changes, newest first.' : 'New and changed listings wait here first. Your approval is for this one listing of this one seller.'}
        actions={
          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={again}>
            Refresh
          </button>
        }
      />
      {error && <Failed error={error} retry={again} />}
      {loading ? (
        <Loading />
      ) : (
        <section className="adm-card adm-card--flush">
          <div className="adm-toolbar">
            <Search
              placeholder={history ? 'Search user, action or reference' : 'Search seller, product, category or status'}
              value={q}
              onChange={(v) => {
                setQ(v)
                setPage(0)
                setBefore('')
              }}
            />
          </div>
          {history ? (
            events.length ? (
              <ul className="review-list">
                {events.map((e) => (
                  <li key={e.id} className="review-event">
                    <div>
                      <b>{e.subject}</b>
                      <p>{e.detail}</p>
                    </div>
                    <small>
                      {when.format(new Date(e.at))}
                      <br />@{e.username}
                      {e.moderator && ' · by admin @' + e.moderator}
                    </small>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty icon="clock" title={q ? 'Nothing matches' : 'No activity yet'} body={none || 'Changes to accounts, stores, badges and listings show up here.'} />
            )
          ) : rows.length ? (
            <ul className="review-list">
              {rows.map((row) => {
                const [tone, label] = reviewChip[row.review_state] ?? ['mute', row.review_state]
                return (
                  <li key={row.id}>
                    <details>
                      <summary>
                        <span className="review-pic">{row.image && <Photo sources={smallFirst(row.image)} width={48} height={48} />}</span>
                        <span className="review-what">
                          <b>{row.title}</b>
                          <small>
                            {row.store} · @{row.username} · {row.category} · {liveAs[row.status] ?? row.status}
                          </small>
                        </span>
                        {row.last_staff === false && <Chip tone="bad">Seller replied</Chip>}
                        <Chip tone={tone}>{label}</Chip>
                        <Icon name="chevronDown" size={16} />
                      </summary>
                      <div className="review-body">
                        <div>
                          <p>
                            {[row.brand, row.region, row.platform, row.delivery === 'instant' ? 'Instant delivery' : 'Manual delivery', row.eta].filter(Boolean).join(' · ')}
                          </p>
                          <p>{row.description || 'No description.'}</p>
                          {!!row.options?.length && (
                            <table className="review-options">
                              <tbody>
                                {row.options.map((v, i) => (
                                  <tr key={i}>
                                    <th scope="row">{v.label}</th>
                                    <td>{rupees(v.price)}</td>
                                    <td>{v.stock} in stock</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                          <a className="adm-back" href={'/store/' + row.slug} target="_blank" rel="noreferrer">
                            View store
                          </a>
                          {row.review_state === 'pending' && row.status === 'draft' && <Decision row={row} refresh={again} />}
                        </div>
                        <ThreadToggle id={row.id} />
                      </div>
                    </details>
                  </li>
                )
              })}
            </ul>
          ) : (
            <Empty icon="tag" title={q ? 'No listings match' : 'No listings to review'} body={none || 'When a seller sends a new listing, it waits here for your approval.'} />
          )}
          {(history ? before || events.length === 100 : page > 0 || rows.length === 50) && (
            <div className="review-pages">
              {(history ? !!before : page > 0) && (
                <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => (history ? setBefore('') : setPage(page - 1))}>
                  {history ? 'Latest' : 'Previous'}
                </button>
              )}
              {(history ? events.length === 100 : rows.length === 50) && (
                <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => (history ? setBefore(String(events.at(-1)!.id)) : setPage(page + 1))}>
                  {history ? 'Older actions' : 'Next'}
                </button>
              )}
            </div>
          )}
        </section>
      )}
    </main>
  )
}
function ThreadToggle({ id }: { id: string }) {
  const [open, setOpen] = useState(false)
  return open ? (
    <ReviewChat id={id} admin />
  ) : (
    <button className="adm-btn adm-btn--ghost" onClick={() => setOpen(true)}>
      Open review chat
    </button>
  )
}
