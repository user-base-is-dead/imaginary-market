import { useLive } from './live'
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { call } from '../api'
import { ReviewChat } from '../components/ListingTools'
import './ListingDesk.css'

const areas = [
  [
    'Shop',
    ['listing-review', 'Approvals'],
    ['products', 'Products'],
    ['listings', 'Listings'],
    ['applications', 'Applications'],
    ['stores', 'Stores'],
    ['orders', 'Orders'],
    ['categories', 'Categories'],
    ['layout', 'Layout'],
  ],
  ['Chats', ['chat', 'Groups & channels'], ['support', 'Customer support'], ['order-chats', 'Order chats'], ['mail', 'Mail']],
  ['Wallet', ['payments', 'USDT wallet & payouts'], ['escrow', 'Escrow & disputes'], ['settings', 'Fees & currencies']],
  ['Users', ['users', 'Accounts'], ['activity', 'Action history'], ['reviews', 'Reviews'], ['photos', 'Photos']],
] as const
export function AdminAreas() {
  const waiting = useLive().counts?.pending_listings
  const path = useLocation().pathname.split('/')[2]
  const active = areas.find(([, ...links]) => links.some(([url]) => url === path)) ?? areas[0]
  const [, ...links] = active
  return (
    <nav className="area-switch" aria-label="Administration">
      <div>
        {areas.map((area) => (
          <Link key={area[0]} className={area === active ? 'selected' : ''} to={'/admin/' + area[1][0]}>
            {area[0]}
            {area[0] === 'Shop' && waiting ? ` (${waiting})` : null}
          </Link>
        ))}
      </div>
      <div>
        {links.map(([url, label]) => (
          <Link key={url} aria-current={url === path ? 'page' : undefined} to={'/admin/' + url}>
            {label}
          </Link>
        ))}
      </div>
    </nav>
  )
}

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
export function ListingDesk({ history = false }: { history?: boolean }) {
  const search = useLocation().search
  const [q, setQ] = useState(() => new URLSearchParams(search).get('q') ?? '')
  const [rows, setRows] = useState<Listing[]>([])
  const [events, setEvents] = useState<Event[]>([])
  const [revision, reload] = useState(0)
  const [page, setPage] = useState(0)
  const [before, setBefore] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    const ctrl = new AbortController()
    setLoading(true)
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
  return (
    <section className="review-desk">
      <h1>{history ? 'Action history' : 'Listing approvals'}</h1>
      <p>
        {history
          ? 'Account, badge, store and listing changes, newest first.'
          : 'Pending listings appear first. Approval applies only to this seller and listing.'}
      </p>
      <div className="review-filter">
        <input
          type="search"
          aria-label="Search"
          placeholder={history ? 'User, action or reference' : 'Seller, product, category or status'}
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setPage(0)
            setBefore('')
          }}
        />
        <button className="adm-btn adm-btn--ghost" onClick={() => reload((n) => n + 1)}>
          Refresh
        </button>
      </div>
      {loading ? (
        <p>Loading…</p>
      ) : error ? (
        <p role="alert">{error}</p>
      ) : history ? (
        <>
          {!events.length && <p>No activity found.</p>}
          {events.map((e) => (
            <article key={e.id}>
              <small>
                #{e.id} · {new Date(e.at).toLocaleString()} · @{e.username}
                {e.moderator && ' · Admin @' + e.moderator}
              </small>
              <h3>{e.subject}</h3>
              <p>{e.detail}</p>
              <small>Reference {e.target}</small>
            </article>
          ))}
          {before && (
            <button className="adm-btn" onClick={() => setBefore('')}>
              Latest
            </button>
          )}
          {events.length === 100 && (
            <button className="adm-btn" onClick={() => setBefore(String(events.at(-1)!.id))}>
              Older actions
            </button>
          )}
        </>
      ) : (
        <>
          {!rows.length && <p>No listings found.</p>}
          {rows.map((row) => (
            <details key={row.id}>
              <summary>
                <b>{row.title}</b> · {row.store} (@{row.username}){' '}
                <strong>
                  {row.review_state} · {row.status}
                </strong>
                {row.last_staff === false && ' · Seller replied'}
              </summary>
              <div className="review-body">
                <div>
                  <Link to={'/store/' + row.slug}>{row.store}</Link> · {row.category} · {row.brand} · {row.region} {row.platform}
                  <p>
                    {row.delivery} · {row.eta}
                  </p>
                  {row.image && <img width="100" alt="" src={row.image} />}
                  <p>{row.description}</p>
                  {row.options?.map((v, i) => (
                    <p key={i}>
                      <b>{v.label}</b> · ₹{v.price} · {v.stock} in stock
                    </p>
                  ))}
                  {row.review_state === 'pending' && row.status === 'draft' && <Decision row={row} refresh={() => reload((n) => n + 1)} />}
                </div>
                <ThreadToggle id={row.id} />
              </div>
            </details>
          ))}
          <div>
            {page > 0 && (
              <button className="adm-btn" onClick={() => setPage(page - 1)}>
                Previous
              </button>
            )}
            {rows.length === 50 && (
              <button className="adm-btn" onClick={() => setPage(page + 1)}>
                Next
              </button>
            )}
          </div>
        </>
      )}
    </section>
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
