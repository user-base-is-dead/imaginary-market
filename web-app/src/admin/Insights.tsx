import { useContext } from 'react'
import { Initial, useInitial } from './seed'
import Select from '../components/Select'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { adminApi, categoryOf } from '../api'
import { countryName } from '../components/PlaceFields'
import { useStore } from '../state/store'
import type { AdminFeedback, Insights, AdminReview, AdminStore, AdminOrder, AdminUser, Product } from '../api/types'
import Thread from '../components/Thread'
import Icon from '../components/Icon'
import { ask } from '../components/confirm'
import { num, rupees } from '../lib/format'
import { useTitle } from '../lib/useTitle'
import { useAdmin } from './AdminApp'
import { useLiveReload } from './live'
import { PageHead } from './Layout'

export function useRecords<T>(load: (offset: number) => Promise<{ rows: T[]; more: boolean }>) {
  const { handle } = useAdmin()
  const [data, setData] = useState<T[] | null>(useInitial<T[]>() ?? null)
  const seededLoad = useRef(data === null ? undefined : load)
  const [more, setMore] = useState(useContext(Initial)?.more ?? false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef(0)
  const fetchPage = useCallback(
    async (offset = 0) => {
      const id = ++request.current
      setBusy(true)
      setError('')
      try {
        const page = await load(offset)
        if (request.current !== id) return
        setData((old) => (offset ? [...(old ?? []), ...page.rows] : page.rows))
        setMore(page.more)
      } catch (e) {
        if (request.current === id) setError(handle(e))
      } finally {
        if (request.current === id) setBusy(false)
      }
    },
    [handle, load],
  )
  useEffect(() => {
    if (seededLoad.current === load) return
    seededLoad.current = undefined
    setData(null)
    setMore(false)
    void fetchPage()
    return () => {
      request.current++
    }
  }, [fetchPage])
  const next = more && data && (
    <div className="adm-more">
      <span>Search and filters cover {num(data.length)} loaded records.</span>
      <button className="adm-btn adm-btn--ghost" disabled={busy} onClick={() => fetchPage(data.length)}>
        {busy ? 'Loading…' : 'Load more'}
      </button>
    </div>
  )
  // Live: pick up new rows. Skipped once "Load more" has been used, so those pages are not thrown away.
  useLiveReload(() => {
    if (data && !busy && data.length <= 100) void fetchPage()
  })
  return { data, error, reload: () => fetchPage(), next }
}

export const loadUsers = async (offset: number) => {
  const { users, more } = await adminApi.users(offset)
  return { rows: users, more }
}
export const loadOrders = async (offset: number) => {
  const { orders, more } = await adminApi.orders(offset)
  return { rows: orders, more }
}
const loadReviews = async (offset: number) => {
  const { reviews, more } = await adminApi.reviews(offset)
  return { rows: reviews, more }
}

const loadFeedback = async (offset: number) => {
  const { feedback, more } = await adminApi.feedback(offset)
  return { rows: feedback, more }
}
export function useInsights() {
  const { handle } = useAdmin()
  const [report, setReport] = useState<Insights | undefined>(useContext(Initial)?.report)
  const [error, setError] = useState('')
  const reload = useCallback(() => {
    setError('')
    return adminApi.insights().then(setReport, (e) => setError(handle(e)))
  }, [handle])
  useEffect(() => {
    if (!report) void reload()
  }, [reload])
  useLiveReload(reload)
  return { report, reload, error }
}

export function totals(data: Insights, category?: string, store?: string) {
  const match = (row: { category: string; storeId: string }) =>
    (!category || category === row.category) && (!store || store === row.storeId)
  const result = {
    listings: 0,
    active: 0,
    hidden: 0,
    soldOut: 0,
    units: 0,
    options: 0,
    stars: 0,
    reviews: 0,
    sold: 0,
    pending: 0,
    revenue: 0,
  }
  for (const row of data.catalog.filter(match)) {
    result.listings += row.listings
    result.active += row.active
    result.hidden += row.hidden
    result.soldOut += row.soldOut
    result.units += row.units
    result.options += row.options
    result.stars += row.stars
    result.reviews += row.reviews
  }
  for (const row of data.sales.filter(match)) {
    result.sold += row.sold
    result.pending += row.pending
    result.revenue += row.revenue
  }
  return result
}

const IST = 'Asia/Kolkata'
const stamp = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { timeZone: IST, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
const words = (s: string) => {
  const t = s.replaceAll('_', ' ')
  return t.charAt(0).toUpperCase() + t.slice(1)
}
const plural = (n: number, one: string, many = one + 's') => (n === 1 ? one : many)

function Metrics({ values }: { values: Record<string, ReactNode> }) {
  return (
    <dl className="adm-metrics">
      {Object.entries(values).map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Activity({ report }: { report: Insights }) {
  const all = totals(report)
  return (
    <div className="adm-grid adm-activity">
      <section className="adm-card">
        <header className="adm-card__head">
          <h2>Catalog & delivery</h2>
          <Link to="/admin/categories">All categories</Link>
        </header>
        <Metrics
          values={{
            'Live listings': all.active,
            Drafts: all.listings - all.active - all.hidden,
            'Taken down': all.hidden,
            'Sold out': all.soldOut,
            'Units in stock': num(all.units),
            'Awaiting delivery': all.pending,
          }}
        />
        <div className="adm-links">
          <Link to="/admin/listings?stock=out">Check stock</Link>
          <Link to="/admin/orders?f=delivery">Delivery queue</Link>
          <Link to="/admin/reviews">
            {all.reviews} {all.reviews === 1 ? 'review' : 'reviews'}
          </Link>
        </div>
      </section>
    </div>
  )
}

type ReviewTab = 'products' | 'people'
const REVIEW_TABS: [ReviewTab, string][] = [
  ['products', 'Product reviews'],
  ['people', 'People feedback'],
]

export function Reviews() {
  useTitle('Admin · Reviews')
  const [tab, setTab] = useState<ReviewTab>('products')
  const tabs = (
    <div className="adm-controls">
      <div className="adm-seg" role="tablist">
        {REVIEW_TABS.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'is-on' : ''} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  )
  return tab === 'products' ? <ProductReviews tabs={tabs} /> : <PeopleFeedback tabs={tabs} />
}

function ReviewsHead({ reload }: { reload: () => void }) {
  return (
    <PageHead
      title="Reviews"
      sub="Buyer feedback by product and store, and what buyers and sellers say about each other."
      actions={
        <button className="adm-btn adm-btn--ghost" onClick={reload}>
          <Icon name="refresh" size={16} />
          Refresh
        </button>
      }
    />
  )
}

function PeopleFeedback({ tabs }: { tabs: ReactNode }) {
  const { handle } = useAdmin()
  const { data, error, next, reload } = useRecords<AdminFeedback>(loadFeedback)
  const [failed, setFailed] = useState('')
  const remove = async (id: string) => {
    if (!(await ask({ title: 'Remove this feedback?', body: 'It leaves their profile and their counts.', confirm: 'Remove', danger: true }))) return
    setFailed('')
    try {
      await adminApi.removeFeedback(id)
      await reload()
    } catch (e) {
      setFailed(handle(e))
    }
  }
  const who = (name: string | null) => (name ? '@' + name : 'Deleted user')
  return (
    <main className="adm-page" id="main">
      <ReviewsHead reload={reload} />
      {tabs}
      {(error || failed) && <p role="alert">{error || failed}</p>}
      {!data && !error && <p>Loading feedback…</p>}
      {data?.map((f) => (
        <article className="adm-card adm-review" key={f.id}>
          <strong>
            {f.positive ? 'Like' : 'Dislike'}
            {f.title ? ' · ' + f.title : ''}
          </strong>
          <p>
            {who(f.by)} → {who(f.about)} as {f.side} · {stamp(f.createdAt)}
          </p>
          {f.body && <div>{f.body}</div>}
          <button type="button" className="adm-btn adm-btn--danger adm-btn--sm" onClick={() => remove(f.id)}>
            Remove
          </button>
        </article>
      ))}
      {data?.length === 0 && <p className="adm-card adm-review">No feedback between people yet.</p>}
      {next}
    </main>
  )
}

function ProductReviews({ tabs }: { tabs: ReactNode }) {
  const { data, error, next, reload } = useRecords<AdminReview>(loadReviews)
  const [q, setQ] = useState('')
  const [stars, setStars] = useState(0)
  const rows = data?.filter(
    (r) =>
      (!stars || stars === r.rating) &&
      [r.title, r.body, r.author, r.product, r.store].join(' ').toLowerCase().includes(q.trim().toLowerCase()),
  )
  return (
    <main className="adm-page" id="main">
      <ReviewsHead reload={reload} />
      {tabs}
      <div className="adm-controls">
        <input
          className="adm-select"
          type="search"
          aria-label="Search reviews"
          placeholder="Product, review or store"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Select
          className="adm-select"
          label="Filter by rating"
          value={String(stars)}
          options={['0', '5', '4', '3', '2', '1'].map((value) => ({
            value,
            label: value === '0' ? 'All ratings' : value + ' / 5',
          }))}
          onChange={(v) => setStars(Number(v))}
        />
      </div>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p>Loading reviews…</p>}
      {rows?.map((r) => (
        <article className="adm-card adm-review" key={r.id}>
          <strong>
            {r.rating} / 5 · {r.product}
          </strong>
          <p>
            {r.author} · {r.store} · {categoryOf(r.category).name} ·{' '}
            {new Date(r.createdAt).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' })}
          </p>
          <h3>{r.title}</h3>
          <div>{r.body}</div>
        </article>
      ))}
      {rows?.length === 0 && (
        <p className="adm-card adm-review">{data?.length ? 'No matching reviews.' : 'No reviews submitted yet.'}</p>
      )}
      {next}
    </main>
  )
}

export function Inspect({ title, children }: { title: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className="adm-btn adm-btn--ghost adm-btn--sm"
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true)
          dialog.current?.showModal()
        }}
      >
        Details
      </button>
      <dialog className="adm-detail" ref={dialog} aria-label={title} onClose={() => setOpen(false)}>
        <header className="adm-card__head">
          <h2>{title}</h2>
          <button aria-label="Close details" onClick={() => dialog.current?.close()}>
            <Icon name="x" />
          </button>
        </header>
        {open && children}
      </dialog>
    </>
  )
}

export function StoreDetails({ store, report }: { store: AdminStore; report?: Insights }) {
  const t = report && totals(report, undefined, store.id)
  return (
    <Inspect title={store.name}>
      <p>{store.about || store.application || 'No description provided.'}</p>
      <Metrics
        values={{
          Owner: store.owner,
          Email: store.ownerEmail,
          ...(store.about && store.application ? { Application: store.application } : {}),
          From: [store.city, store.region, countryName(store.country, 'en')].filter(Boolean).join(', ') || 'Not given',
          Status: { approved: 'Open', pending: 'Application', rejected: 'Rejected', suspended: 'Suspended: ' + store.reviewNote }[store.status],
          Badges: [store.verified && 'Verified', ...store.badges.map((b) => ({ admin: 'Admin store', official: 'Official seller', premium: 'Premium seller', best: 'Best seller' })[b])].filter(Boolean).join(', ') || 'None',
          Opened: new Date(store.createdAt).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' }),
          Listings: store.listings,
          ...(t && {
            Live: t.active,
            Drafts: t.listings - t.active - t.hidden,
            'Taken down': t.hidden,
            'Units in stock': t.units,
            'Sold out': t.soldOut,
            'Paid sales': rupees(t.revenue),
            'Units sold': t.sold,
            'To deliver': t.pending,
            Reviews: t.reviews,
          }),
        }}
      />
      <div className="adm-links">
        <Link to={'/admin/listings?store=' + store.id}>View store listings</Link>
      </div>
    </Inspect>
  )
}

export function ListingDetails({ p }: { p: Product }) {
  return (
    <Inspect title={p.title}>
      <p>{p.description || 'No description provided.'}</p>
      <Metrics
        values={{
          Category: categoryOf(p.category).name,
          Store: p.store.name,
          Brand: p.brand,
          Region: p.region,
          Platform: p.platform || 'Not specified',
          Delivery: p.delivery + ' · ' + p.eta,
          Status: { active: 'Live', draft: 'Draft', hidden: 'Taken down' }[p.status],
          Sold: p.sold,
          Rating: p.ratingCount ? p.rating.toFixed(1) + ' / 5' : 'No reviews',
          Created: new Date(p.createdAt).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' }),
        }}
      />
      <h3>
        {p.variantLabel} · {p.variants.length} {plural(p.variants.length, 'variant')}
      </h3>
      {p.variants.map((v) => (
        <p key={v.id}>
          <strong>{v.label}</strong> · {rupees(v.price)} · MRP {rupees(v.mrp)} · {v.stock} in stock
        </p>
      ))}
      {p.specs.map(([key, value], i) => (
        <p key={i}>
          {key} · {value}
        </p>
      ))}
    </Inspect>
  )
}

export function OrderDetails({ order }: { order: AdminOrder }) {
  return (
    <Inspect title={'Order ' + order.code}>
      <Metrics
        values={{
          Buyer: order.buyer,
          'Bought with': order.mode === 'escrow' ? 'Escrow' : 'Direct buy',
          Total: rupees(order.total),
          Status: order.status === 'pending_payment' ? 'Awaiting payment' : words(order.status),
          Placed: stamp(order.createdAt),
          Paid: order.paidAt ? stamp(order.paidAt) : 'Not paid',
        }}
      />
      {order.items.map((i) => (
        <div className="adm-detail__item" key={i.id}>
        <p>
          <strong>
            {i.title} · {i.variantLabel}
          </strong>
          <br />
          {i.store} · {i.qty} × {rupees(i.price)} · {rupees(i.price * i.qty)}
          <br />
          {words(i.status)}
          {i.deliveredAt && ` · ${stamp(i.deliveredAt)}`}
          {i.deliveryNote && (
            <>
              <br />
              Delivered: {i.deliveryNote}
            </>
          )}
        </p>
        {/* escrow orders keep their discussion next to the decision, under Escrow */}
        {order.mode === 'direct' && order.status === 'paid' && (
          <details>
            <summary>Chat with buyer and seller</summary>
            <Thread id={i.id} />
          </details>
        )}
        </div>
      ))}
    </Inspect>
  )
}

/** Opens a private chat with someone, in the panel's view of the main site. */
function MessageUser({ username }: { username: string }) {
  const navigate = useNavigate()
  const { me } = useStore()
  if (me?.user?.username === username) return null
  return (
    <div className="adm-links">
      <button
        type="button"
        className="adm-btn adm-btn--ghost adm-btn--sm"
        onClick={() => navigate('/admin/site?path=' + encodeURIComponent('/chats?to=' + username))}
      >
        <Icon name="chat" size={15} /> Message @{username}
      </button>
    </div>
  )
}

export function UserDetails({ user, children }: { user: AdminUser; children?: ReactNode }) {
  return (
    <Inspect title={user.name}>
      <Metrics
        values={{
          Email: user.email,
          Access: words(user.role),
          'Email status': user.emailVerified ? 'Confirmed' : 'Unconfirmed',
          Store: user.store || 'No store',
          Joined: stamp(user.createdAt),
          Orders: user.orders ?? 0,
          'Paid purchases': rupees(user.spent ?? 0),
        }}
      />
      {children}
      {user.username && <MessageUser username={user.username} />}
    </Inspect>
  )
}
