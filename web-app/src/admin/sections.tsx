import Select from '../components/Select'
import { useInitial } from './seed'
import {
  Activity,
  StoreDetails,
  ListingDetails,
  OrderDetails,
  UserDetails,
  useInsights,
  useRecords,
  loadOrders,
  loadUsers,
} from './Insights'
import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useSearchParams } from 'react-router'
import { adminApi, categories, categoryOf, modApi, type RateSettings } from '../api'
import type { AdminOrder, AdminOverview, AdminStore, AdminUser, OrderStatus, Product, SetupTask } from '../api/types'
import Icon, { type IconName } from '../components/Icon'
import Photo, { Face } from '../components/Photo'
import { smallFirst } from '../components/ProductImage'
import { num, rupees } from '../lib/format'
import { useTitle } from '../lib/useTitle'
import { useStore } from '../state/store'
import { useAdmin } from './AdminApp'
import { Analytics } from './analytics'
import { useLive, useLiveReload } from './live'
import { AccountDialog } from './accounts'
import { initials, PageHead } from './Layout'
import { AdminUserActions, BadgeDialog, suspendStore, useAct } from '../components/AdminTools'
import { countryName } from '../components/PlaceFields'
import StoreBadges, { BadgeList } from '../components/StoreBadges'
import { ask, askReason } from '../components/confirm'
import { FeeSettings } from './market'
import { WalletCard } from './payments'
import { SupportAvailability } from './support-hours'
import { chatId, suspension } from '../lib/storeChat'

/* ------------------------------- Helpers -------------------------------- */

const whenTime = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  timeZoneName: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})
/** 19 Dec 2026, 2:05 pm */
const dayTime = (iso: string) => whenTime.format(new Date(iso))

/**
 * Loads one admin resource; a lapsed admin session sends you to sign in.
 * `own`: a card beside the page's main data. The data that came with the page isn't for it.
 */
export function useLoad<T>(load: () => Promise<T>, live = true, own = false) {
  const { handle } = useAdmin()
  const initial = useInitial<T>()
  const [data, setData] = useState<T | null>((own ? null : initial) ?? null)
  const [error, setError] = useState('')
  const reload = useCallback(
    () =>
      load().then(
        (d) => {
          setData(d)
          setError('')
        },
        (e) => setError(handle(e)),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
  useEffect(() => {
    if (data === null) reload()
  }, [reload])
  useLiveReload(reload, live)
  return { data, error, reload }
}

/** Runs an action, shows the outcome as a toast, then reloads. */
export function useAction(reload: () => unknown) {
  const { handle } = useAdmin()
  const { toast } = useStore()
  const [busy, setBusy] = useState<string | null>(null)
  const run = async (key: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(key)
    try {
      await fn()
      toast({ title: done, tone: 'success' })
      await reload()
    } catch (e) {
      toast({ title: handle(e), tone: 'error' })
    } finally {
      setBusy(null)
    }
  }
  return { busy, run }
}

export type Tone = 'good' | 'wait' | 'bad' | 'info' | 'mute'

export function Chip({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`adm-chip adm-chip--${tone}`}>{children}</span>
}

const orderChip: Record<OrderStatus, [Tone, string]> = {
  paid: ['good', 'Paid'],
  pending_payment: ['wait', 'Awaiting payment'],
  cancelled: ['bad', 'Cancelled'],
}

export function Filters<K extends string>({
  value,
  onChange,
  options,
}: {
  value: K
  onChange: (k: K) => void
  options: [K, string, number][]
}) {
  return (
    <div className="adm-seg" role="tablist">
      {options.map(([k, label, n]) => (
        <button
          key={k}
          type="button"
          role="tab"
          aria-selected={value === k}
          className={value === k ? 'is-on' : ''}
          onClick={() => onChange(k)}
        >
          {label}
          <span>{num(n)}</span>
        </button>
      ))}
    </div>
  )
}

export function Search({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="adm-search">
      <Icon name="search" size={17} />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
    </label>
  )
}

export function Empty({ icon, title, body }: { icon: IconName; title: string; body: string }) {
  return (
    <div className="adm-empty">
      <span>
        <Icon name={icon} size={22} />
      </span>
      <b>{title}</b>
      <p>{body}</p>
    </div>
  )
}

export function Loading() {
  return (
    <div className="adm-card adm-loading" aria-busy="true">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="adm-skel" />
      ))}
    </div>
  )
}

export function Failed({ error, retry }: { error: string; retry: () => void }) {
  return (
    <div className="adm-card adm-failed" role="alert">
      <Icon name="info" size={18} />
      <span>{error}</span>
      <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={retry}>
        Try again
      </button>
    </div>
  )
}

const has = (q: string, ...fields: (string | null | undefined)[]) => {
  const s = q.trim().toLowerCase()
  return !s || fields.some((f) => f?.toLowerCase().includes(s))
}

function Person({ name, email, photo }: { name: string; email: string; photo?: string | null }) {
  return (
    <span className="adm-person">
      <span className="adm-avatar adm-avatar--sm">
        <Face src={photo}>{initials(name)}</Face>
      </span>
      <span>
        <b>{name}</b>
        <small>{email}</small>
      </span>
    </span>
  )
}

/* ------------------------------- Overview ------------------------------- */

function Kpi({ icon, label, value, note, to }: { icon: IconName; label: string; value: string; note: ReactNode; to: string }) {
  return (
    <Link to={to} className="adm-kpi">
      <span className="adm-kpi__label">
        {label}
        <Icon name={icon} size={17} />
      </span>
      <b className="adm-kpi__value">{value}</b>
      <span className="adm-kpi__note">{note}</span>
    </Link>
  )
}

export function Overview() {
  useTitle('Admin · Overview')
  const { data, error, reload } = useLoad<AdminOverview>(adminApi.overview)
  const insights = useInsights()
  const { counts } = useLive()

  return (
    <main className="adm-page" id="main">
      <PageHead
        title="Overview"
        sub="What needs you today, and how the shop is doing."
        actions={
          <button
            className="adm-btn adm-btn--ghost"
            onClick={() => {
              reload()
              insights.reload()
            }}
          >
            <Icon name="refresh" size={16} />
            Refresh
          </button>
        }
      />
      {error && <Failed error={error} retry={reload} />}
      {!data ? (
        !error && <Loading />
      ) : (
        <>
          <SetupLine tasks={data.setup} />
          <div className="adm-kpis">
            <a className="adm-kpi" href="#traffic">
              <span className="adm-kpi__label">Visitors<Icon name="globe" size={17} /></span>
              <b className="adm-kpi__value">{num(data.visitors)}</b>
              <span className="adm-kpi__note">Unique browsers in 7 days</span>
            </a>
            <Kpi icon="user" label="Users" value={num(data.users.n)} note={num(data.users.newThisWeek) + ' new in 7 days'} to="/admin/users" />
            <Kpi
              icon="wallet"
              label="Paid sales"
              value={rupees(data.orders.revenue)}
              note={<>{rupees(data.orders.revenueWeek)} in the last 7 days</>}
              to="/admin/orders"
            />
            <Kpi
              icon="bag"
              label="Orders"
              value={num(data.orders.n)}
              note={
                <>
                  {num(data.orders.paid)} paid · {num(data.orders.pending)} awaiting payment
                </>
              }
              to="/admin/orders"
            />
            <Kpi
              icon="store"
              label="Stores"
              value={num(data.stores.n)}
              note={data.stores.suspended ? <>{num(data.stores.suspended)} suspended</> : <>{num(counts?.store_applications ?? 0)} waiting for approval</>}
              to="/admin/stores"
            />
          </div>

          <div className="adm-grid">
            <section className="adm-card">
              <header className="adm-card__head">
                <h2>Needs you</h2>
              </header>
              <ul className="adm-todo">
                <Todo n={counts?.support_unread ?? 0} to="/admin/support" icon="headset" text="support chats waiting for a reply" done="Every support chat is answered" />
                <Todo n={counts?.escrow_disputes ?? 0} to="/admin/escrow?f=disputed" icon="shieldCheck" text="escrow problems to decide" done="No escrow problems" />
                <Todo n={counts?.payments_due ?? 0} to="/admin/payments" icon="wallet" text="payments to send or check" done="No payments to send" />
                <Todo n={counts?.listing_tickets ?? 0} to="/admin/listing-review" icon="tag" text="listings to review" done="No listings waiting for review" />
                <Todo n={counts?.store_waiting ?? 0} to="/admin/applications" icon="store" text="store applications waiting for you" done="Every store application is answered" />
                <Todo n={counts?.store_appeals ?? 0} to="/admin/store-chats" icon="shield" text="store appeals to decide" done="No store appeals" />
                <Todo n={counts?.store_chats ?? 0} to="/admin/store-chats" icon="chat" text="store chats waiting for a reply" done="Every store chat is answered" />
                <Todo n={counts?.category_tickets ?? 0} to="/admin/category-review" icon="layers" text="category requests to review" done="Every category request is answered" />
                <Todo
                  n={data.orders.pending}
                  to="/admin/orders?f=pending_payment"
                  icon="clock"
                  text="orders awaiting payment"
                  done="No orders waiting for payment"
                />
                <Todo
                  n={data.users.unverified}
                  to="/admin/users?f=unverified"
                  icon="mail"
                  text="accounts with an unconfirmed email"
                  done="Every account has confirmed its email"
                />
                <Todo
                  n={data.products.hidden}
                  to="/admin/listings?f=hidden"
                  icon="eye"
                  text="listings you’ve taken down"
                  done="No listings taken down"
                  quiet
                />
              </ul>
            </section>

            <section className="adm-card">
              <header className="adm-card__head">
                <h2>Recent accounts</h2>
                <Link to="/admin/users">View all</Link>
              </header>
              {data.recentUsers.length ? (
                <ul className="adm-list">
                  {data.recentUsers.map((u) => (
                    <li key={u.id}>
                      <Person name={u.name} email={u.email} photo={u.avatar} />
                      <span className="adm-list__meta">
                        {u.role === 'admin' ? (
                          <Chip tone="info">Admin</Chip>
                        ) : !u.emailVerified ? (
                          <Chip tone="wait">Unconfirmed</Chip>
                        ) : null}
                        <small>{dayTime(u.createdAt)}</small>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty icon="user" title="No accounts yet" body="New sign-ups appear here." />
              )}
            </section>
          </div>

          <section className="adm-card">
            <header className="adm-card__head">
              <h2>Latest orders</h2>
              <Link to="/admin/orders">View all</Link>
            </header>
            {data.recentOrders.length ? (
              <OrderTable orders={data.recentOrders} compact />
            ) : (
              <Empty icon="bag" title="No orders yet" body="Orders show up here the moment a buyer checks out." />
            )}
          </section>

          <Analytics />
          {insights.report && <Activity report={insights.report} />}
          {insights.error && <Failed error={insights.error} retry={insights.reload} />}
        </>
      )}
    </main>
  )
}

/** What each setup step says, and where it is done. Without a place, it is a line in the server's own settings file. */
const SETUP: Record<SetupTask['id'], { icon: IconName; title: string; why: string; to?: string }> = {
  'pay-wallet': { icon: 'wallet', title: 'Add your wallet address', why: 'Buyers can’t pay for any order, escrow or direct, until you set where their USDT goes.', to: '/admin/settings?open=where' },
  'pay-off': { icon: 'wallet', title: 'Turn USDT payments on', why: 'Your wallet is saved, but payments are switched off, so nobody can pay.', to: '/admin/settings?open=where' },
  'rates-paused': { icon: 'percent', title: 'Turn live rates back on', why: 'While rates are paused there is no USDT price, so new orders can’t be paid.', to: '/admin/settings#rates' },
  categories: { icon: 'layers', title: 'Add your first category', why: 'Sellers can’t publish a product without one.', to: '/admin/categories' },
  mail: { icon: 'mail', title: 'Connect email', why: 'New accounts can’t get their code. Fill in SMTP_HOST, SMTP_USER and SMTP_PASS in backend/.env, then restart the API.' },
  'key-backup': { icon: 'lock', title: 'Save the backup key of the site’s wallet', why: 'If the server is lost, this key is the only way to the money in it.', to: '/admin/settings?open=key' },
  'bnb-none': { icon: 'boltLine', title: 'Send a little BNB to the site’s wallet', why: 'It has none, so it can’t pay sellers or refund buyers.', to: '/admin/settings#wallet' },
  'bnb-low': { icon: 'boltLine', title: 'Top up BNB in the site’s wallet', why: 'It is enough for fewer than about 20 more transfers.', to: '/admin/settings#wallet' },
  'wallet-secret': { icon: 'lock', title: 'Set WALLET_SECRET', why: 'Needed before the site can have its own wallet: 32 or more random characters in backend/.env, then restart the API.' },
  'site-wallet': { icon: 'send', title: 'Let the site send money by itself', why: 'Then paying a seller or refunding a buyer is one press. Without it you send each payment from your phone.', to: '/admin/settings?open=make' },
  'wallets-apart': { icon: 'wallet', title: 'Let buyers pay into the site’s wallet', why: 'They pay into another wallet now, so you have to move USDT over before the site can send.', to: '/admin/settings?open=where' },
  fees: { icon: 'percent', title: 'Check your fees', why: 'The standard fees are used until you save your own.', to: '/admin/settings#fees' },
  'support-hours': { icon: 'headset', title: 'Set your support hours', why: 'Customers then see when someone answers.', to: '/admin/settings#support' },
  'backup-password': { icon: 'shieldCheck', title: 'Set a password for backups', why: 'Database backups can’t be made without it. Set BACKUP_PASSWORD in backend/.env, 16 characters or more.' },
}

/** On the Overview: how much of the setup is left, and the way to the one page where it is done. */
function SetupLine({ tasks }: { tasks: SetupTask[] }) {
  if (!tasks.length) return null
  const must = tasks.filter((x) => x.must)
  return (
    <Link to="/admin/settings" className="adm-card adm-setupline">
      <Icon name="settings" size={19} />
      <span>
        <b>{must.length ? `${must.length} setup ${must.length === 1 ? 'step' : 'steps'} needed before the shop works fully` : 'The shop is ready. A few optional setup steps are left'}</b>
        <small>{(must.length ? must : tasks).slice(0, 3).map((x) => SETUP[x.id].title).join(' · ')}</small>
      </span>
      <Icon name="chevronRight" size={16} />
    </Link>
  )
}

/** Everything the admin still has to set up. Gone once it is all done. */
function TakeAction({ tasks }: { tasks: SetupTask[] }) {
  if (!tasks.length) return null
  const must = tasks.filter((x) => x.must).length
  return (
    <section className="adm-card adm-act" aria-labelledby="take-action">
      <header className="adm-card__head">
        <h2 id="take-action">Still to do</h2>
        <span>{must ? `${must} needed before the shop works fully` : 'Nothing urgent, but worth doing'}</span>
      </header>
      <ul className="adm-todo">
        {tasks.map(({ id, must }) => {
          const { icon, title, why, to } = SETUP[id]
          const row = (
            <>
              <span className="adm-todo__icon">
                <Icon name={icon} size={17} />
              </span>
              <span className="adm-act__text">
                <b>{title}</b>
                <small>{why}</small>
              </span>
              <Chip tone={must ? 'bad' : 'mute'}>{must ? 'Needed' : 'Optional'}</Chip>
              {to ? <Icon name="chevronRight" size={16} /> : <span />}
            </>
          )
          return (
            <li key={id}>
              {to ? (
                <Link to={to} className={must ? '' : 'is-quiet'}>
                  {row}
                </Link>
              ) : (
                <div className={'adm-act__row' + (must ? '' : ' is-quiet')}>{row}</div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Todo({
  n,
  to,
  icon,
  text,
  done,
  quiet,
}: {
  n: number
  to: string
  icon: IconName
  text: string
  done: string
  quiet?: boolean
}) {
  if (!n)
    return (
      <li className="adm-todo__done">
        <span className="adm-todo__icon">
          <Icon name="check" size={17} strokeWidth={2.2} />
        </span>
        <span>{done}</span>
      </li>
    )
  return (
    <li>
      <Link to={to} className={quiet ? 'is-quiet' : ''}>
        <span className="adm-todo__icon">
          <Icon name={icon} size={17} />
        </span>
        <span>
          <b>{num(n)}</b> {n === 1 ? text.replace(/^(store appeal|store chat|order|account|listing|support chat|escrow problem|payment|store application|category request)s /, '$1 ') : text}
        </span>
        <Icon name="chevronRight" size={16} />
      </Link>
    </li>
  )
}

/* -------------------------------- Stores -------------------------------- */

/** Writes one value into the address bar (without adding history entries), so it is still there when you come back. */
function useUrlValue(name: string, fallback: string) {
  const [params, setParams] = useSearchParams()
  const value = params.get(name) ?? fallback
  const set = useCallback(
    (next: string) =>
      setParams(
        (old) => {
          const q = new URLSearchParams(old)
          if (next && next !== fallback) q.set(name, next)
          else q.delete(name)
          return q
        },
        { replace: true },
      ),
    [name, fallback, setParams],
  )
  return [value, set] as const
}

const useFilter = <K extends string>(keys: readonly K[], fallback: K) => {
  const [value, set] = useUrlValue('f', fallback)
  return [keys.includes(value as K) ? (value as K) : fallback, set as (k: K) => void] as const
}

/** The search box, kept in the address bar as ?q= */
const useSearchBox = () => useUrlValue('q', '')

const isApplication = (s: AdminStore) => s.status === 'pending' || s.status === 'rejected'
/** The seller wrote last, or nobody has written yet: the application waits for an admin. */
const waitsForAdmin = (s: AdminStore) => s.status === 'pending' && s.applicationMessages.at(-1)?.by !== 'admin'
const placeOf = (s: AdminStore) => [s.city, s.region, countryName(s.country, 'en')].filter(Boolean).join(', ') || 'Not given'
const findsStore = (q: string, s: AdminStore) => has(q, s.name, countryName(s.country, 'en'), s.region, s.city, s.slug, s.owner, s.ownerUsername, s.ownerEmail)

function ExpandButton({ open, name, onClick }: { open: boolean; name: string; onClick: () => void }) {
  return (
    <button type="button" className="adm-expand-btn" aria-expanded={open} aria-label={(open ? 'Close ' : 'Open ') + name} onClick={onClick}>
      <Icon name={open ? 'chevronDown' : 'chevronRight'} size={15} />
    </button>
  )
}

/** What the seller wrote when applying, and everything said since. */
function StoreStory({ store: s, approved }: { store: AdminStore; approved: number }) {
  return (
    <>
      <div className="adm-apps__who">
        <small>
          /store/{s.slug} · Location: {placeOf(s)} · Approved stores: {approved} ·{' '}
          <a href={`/u/${s.ownerUsername}`} target="_blank" rel="noreferrer">
            View seller profile
          </a>
        </small>
      </div>
      <Link className="adm-back adm-apps__chat" to={'/admin/store-chats?store=' + s.id}>
        <Icon name="chat" size={15} /> Store chat {chatId(s.id)}
      </Link>
      {s.application && <p className="adm-apps__text">{s.application}</p>}
      {s.about && <p className="adm-apps__about">About: {s.about}</p>}
      {/* An open store's history is in its chat; here it is only needed to decide on an application. */}
      {isApplication(s) && s.applicationMessages.filter((m) => m.by !== 'event').map((m, i, all) => (
        <div key={i} className={'adm-apps__text' + (waitsForAdmin(s) && i === all.length - 1 ? ' is-new' : '')}>
          <strong>{m.by === 'admin' ? 'Admin' : '@' + s.ownerUsername}</strong> · {dayTime(m.at)}
          <p>{m.text}</p>
        </div>
      ))}
      {s.reviewNote && s.status !== 'pending' && <p className="adm-apps__about">Review note: {s.reviewNote}</p>}
    </>
  )
}

const approvedStores = (stores: AdminStore[], owner: string) => stores.filter((s) => s.status === 'approved' && s.ownerUsername === owner).length

/** Sellers who want to open a store. Those that wait for an answer come first. */
export function Applications() {
  useTitle('Admin · Store applications')
  const { handle } = useAdmin()
  const { toast } = useStore()
  const { data, error, reload } = useLoad(adminApi.stores)
  const { refresh } = useLive()
  const [f, setF] = useFilter(['all', 'you', 'seller', 'rejected'] as const, 'all')
  const [q, setQ] = useSearchBox()
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState('')
  const [draft, setDraft] = useState<{ id: string; kind: 'reject' | 'ask' } | null>(null)
  const [note, setNote] = useState('')
  const [params] = useSearchParams()
  const storeId = params.get('store')
  const stores = data?.stores ?? []
  const picked = stores.find((s) => s.id === storeId)
  if (picked && !isApplication(picked)) return <Navigate replace to={'/admin/stores?store=' + picked.id} />
  const pending = stores.filter((s) => s.status === 'pending')
  const rejected = stores.filter((s) => s.status === 'rejected')
  const forYou = pending.filter(waitsForAdmin)
  const forSeller = pending.filter((s) => !waitsForAdmin(s))
  const shown = (picked ? [picked] : f === 'rejected' ? rejected : f === 'you' ? forYou : f === 'seller' ? forSeller : [...forYou, ...forSeller]).filter((s) => findsStore(q, s))
  const isOpen = (s: AdminStore) => expanded[s.id] ?? (waitsForAdmin(s) || s === picked)

  const decide = async (s: AdminStore, decision: 'approve' | 'reject' | 'reopen' | 'ask') => {
    setBusy(s.id)
    try {
      if (decision === 'ask') await adminApi.askStore(s.id, note, s.applicationMessages.length)
      else await adminApi.reviewStore(s.id, decision, decision === 'reject' ? note : '', s.applicationMessages.length)
      toast({
        title: decision === 'ask' ? 'Question sent' : decision === 'approve' ? `${s.name} is open` : decision === 'reopen' ? `${s.name} is waiting for you again` : `${s.name} was turned down`,
        tone: 'success',
      })
      setDraft(null)
      setNote('')
      reload()
      void refresh()
    } catch (e) {
      toast({ title: handle(e), tone: 'error' })
    } finally {
      setBusy('')
    }
  }

  return (
    <main className="adm-page" id="main">
      {storeId && (
        <Link className="adm-back" to="/admin/applications">
          View all applications
        </Link>
      )}
      <PageHead
        title="Store applications"
        sub="Approve a seller, ask them something first, or turn them down. Once approved, the store moves to Stores."
        actions={
          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={reload}>
            Refresh
          </button>
        }
      />
      {error && <Failed error={error} retry={reload} />}
      {!data ? (
        !error && <Loading />
      ) : (
        <section className="adm-card adm-card--flush">
          <div className="adm-toolbar">
            <Filters
              value={f}
              onChange={setF}
              options={[
                ['all', 'Open', pending.length],
                ['you', 'Waiting for you', forYou.length],
                ['seller', 'Waiting for seller', forSeller.length],
                ['rejected', 'Rejected', rejected.length],
              ]}
            />
            <Search value={q} onChange={setQ} placeholder="Search stores, owners or places" />
          </div>
          {shown.length ? (
            <div className="adm-table-wrap">
              <table className="adm-table" data-view="applications">
                <thead>
                  <tr>
                    <th>Store</th>
                    <th>Owner</th>
                    <th>Country</th>
                    <th>Sent</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((s) => {
                    const open = isOpen(s)
                    return (
                      <Fragment key={s.id}>
                        <tr className={waitsForAdmin(s) ? 'is-waiting' : undefined}>
                          <td>
                            <ExpandButton open={open} name={s.name} onClick={() => setExpanded((old) => ({ ...old, [s.id]: !open }))} />
                            <span className="adm-strong">{s.name}</span>
                          </td>
                          <td>
                            <Person name={s.owner} email={`@${s.ownerUsername} · ${s.ownerEmail}`} />
                          </td>
                          <td>{s.country ? <span title={placeOf(s)}>{countryName(s.country, 'en')}</span> : <span className="adm-no-store">Not given</span>}</td>
                          <td>{dayTime(s.createdAt)}</td>
                          <td>
                            {s.status === 'rejected' ? (
                              <Chip tone="bad">Rejected</Chip>
                            ) : !waitsForAdmin(s) ? (
                              <Chip tone="mute">Waiting for seller</Chip>
                            ) : s.applicationMessages.length ? (
                              <Chip tone="bad">New reply</Chip>
                            ) : (
                              <Chip tone="wait">New application</Chip>
                            )}
                          </td>
                        </tr>
                        {open && (
                          <tr className="adm-expand-row">
                            <td colSpan={5}>
                              <div className="adm-expand-box">
                                <StoreStory store={s} approved={approvedStores(stores, s.ownerUsername)} />
                                {s.status === 'rejected' && (
                                  <div className="adm-apps__actions">
                                    <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" disabled={!!busy} onClick={() => decide(s, 'reopen')}>
                                      <Icon name="refresh" size={15} /> Reopen
                                    </button>
                                  </div>
                                )}
                                {s.status === 'pending' &&
                                  (draft?.id === s.id ? (
                                <form
                                  className="adm-apps__reject"
                                  onSubmit={(e) => {
                                    e.preventDefault()
                                    void decide(s, draft.kind)
                                  }}
                                >
                                  <input
                                    value={note}
                                    onChange={(e) => setNote(e.target.value)}
                                    required={draft.kind === 'ask'}
                                    maxLength={draft.kind === 'ask' ? 1000 : 500}
                                    aria-label={draft.kind === 'ask' ? 'Question for the seller' : 'Reason for rejection'}
                                    placeholder={draft.kind === 'ask' ? 'What else would you like to know?' : 'Reason (optional)'}
                                    autoFocus
                                  />
                                  <button
                                    type="submit"
                                    className={`adm-btn adm-btn--${draft.kind === 'ask' ? 'primary' : 'danger'} adm-btn--sm`}
                                    disabled={!!busy || (draft.kind === 'ask' && !note.trim())}
                                  >
                                    {draft.kind === 'ask' ? 'Send question' : 'Reject'}
                                  </button>
                                  <button
                                    type="button"
                                    className="adm-btn adm-btn--ghost adm-btn--sm"
                                    disabled={!!busy}
                                    onClick={() => setDraft(null)}
                                  >
                                    Cancel
                                  </button>
                                </form>
                              ) : (
                                <div className="adm-apps__actions">
                                  <button
                                    type="button"
                                    className="adm-btn adm-btn--primary adm-btn--sm"
                                    disabled={!!busy}
                                    onClick={() => decide(s, 'approve')}
                                  >
                                    <Icon name="check" size={15} /> Approve
                                  </button>
                                  <button
                                    type="button"
                                    className="adm-btn adm-btn--ghost adm-btn--sm"
                                    disabled={!!busy}
                                    onClick={() => {
                                      setDraft({ id: s.id, kind: 'ask' })
                                      setNote('')
                                    }}
                                  >
                                    Ask a question
                                  </button>
                                  <button
                                    type="button"
                                    disabled={!!busy}
                                    className="adm-btn adm-btn--ghost adm-btn--sm"
                                    onClick={() => {
                                      setDraft({ id: s.id, kind: 'reject' })
                                      setNote('')
                                    }}
                                  >
                                    Reject…
                                  </button>
                                </div>
                              ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              icon="inbox"
              title={q || f !== 'all' ? 'No applications match' : 'No open applications'}
              body={q || f !== 'all' ? 'Try another filter or search.' : 'When a seller applies for a store, it shows up here.'}
            />
          )}
        </section>
      )}
    </main>
  )
}

/** Stores that were approved. */
export function Stores() {
  useTitle('Admin · Stores')
  const { data, error, reload } = useLoad(adminApi.stores)
  const [f, setF] = useFilter(['all', 'verified', 'official', 'premium', 'best', 'none', 'suspended', 'appeals'] as const, 'all')
  const [q, setQ] = useSearchBox()
  const { report } = useInsights()
  const act = useAct()
  const [badges, setBadges] = useState<AdminStore>()
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [params] = useSearchParams()
  const storeId = params.get('store')
  const picked = data?.stores.find((s) => s.id === storeId)
  if (picked && isApplication(picked)) return <Navigate replace to={'/admin/applications?store=' + picked.id} />
  const stores = (data?.stores ?? []).filter((s) => !isApplication(s))
  const inFilter: Record<typeof f, (s: AdminStore) => boolean> = {
    all: () => true,
    verified: (s) => s.verified,
    official: (s) => s.badges.includes('official'),
    premium: (s) => s.badges.includes('premium'),
    best: (s) => s.badges.includes('best'),
    none: (s) => !s.verified && !s.badges.length,
    suspended: (s) => s.status === 'suspended',
    appeals: (s) => suspension(s) === 'appealed',
  }
  const option = (k: typeof f, label: string): [typeof f, string, number] => [k, label, stores.filter(inFilter[k]).length]
  const shown = stores.filter((s) => (!storeId || s.id === storeId) && inFilter[f](s) && findsStore(q, s))

  return (
    <main className="adm-page" id="main">
      {storeId && (
        <Link className="adm-back" to="/admin/stores">
          View all stores
        </Link>
      )}
      <PageHead
        title="Stores"
        sub="Every approved store. Give the Verified tick and the other badges only to stores that earned them."
        actions={
          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={reload}>
            Refresh
          </button>
        }
      />
      {error && <Failed error={error} retry={reload} />}
      {!data ? (
        !error && <Loading />
      ) : (
        <section className="adm-card adm-card--flush">
          <div className="adm-toolbar">
            <Filters
              value={f}
              onChange={setF}
              options={[
                option('all', 'All'),
                option('verified', 'Verified'),
                option('official', 'Official seller'),
                option('premium', 'Premium seller'),
                option('best', 'Best seller'),
                option('none', 'No badge'),
                option('suspended', 'Suspended'),
                option('appeals', 'Appeals'),
              ]}
            />
            <Search value={q} onChange={setQ} placeholder="Search stores, owners or places" />
          </div>
          {shown.length ? (
            <div className="adm-table-wrap">
              <table className="adm-table" data-view="stores">
                <thead>
                  <tr>
                    <th>Store</th>
                    <th>Owner</th>
                    <th>Country</th>
                    <th className="num">Listings</th>
                    <th>Opened</th>
                    <th>Status</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((s) => {
                    const open = expanded[s.id] ?? false
                    return (
                      <Fragment key={s.id}>
                        <tr>
                          <td>
                            <ExpandButton open={open} name={s.name} onClick={() => setExpanded((old) => ({ ...old, [s.id]: !open }))} />
                            <a className="adm-strong" href={`/store/${encodeURIComponent(s.slug)}`} target="_blank" rel="noreferrer">
                              {s.name}
                            </a>{' '}
                            <StoreBadges store={s} />
                          </td>
                          <td>
                            <Person name={s.owner} email={`@${s.ownerUsername} · ${s.ownerEmail}`} />
                          </td>
                          <td>{s.country ? <span title={placeOf(s)}>{countryName(s.country, 'en')}</span> : <span className="adm-no-store">Not given</span>}</td>
                          <td className="num">{num(s.listings)}</td>
                          <td>{dayTime(s.createdAt)}</td>
                          <td>{suspension(s) === 'appealed' ? <Chip tone="wait">Appealed</Chip> : s.status === 'suspended' ? <Chip tone="bad">Suspended</Chip> : <Chip tone="good">Open</Chip>}</td>
                          <td className="actions">
                          <Link className={'adm-btn adm-btn--sm ' + (suspension(s) === 'appealed' ? 'adm-btn--primary' : 'adm-btn--ghost')} to={'/admin/store-chats?store=' + s.id}>
                            {suspension(s) === 'appealed' ? 'Review appeal' : 'Chat'}
                            {s.waiting && suspension(s) !== 'appealed' && <i className="adm-newdot" role="img" aria-label="New message" />}
                          </Link>
                          <button
                            type="button"
                            className={'adm-btn adm-btn--sm ' + (s.verified ? 'adm-btn--primary' : 'adm-btn--ghost')}
                            disabled={act.busy}
                            onClick={async () =>
                              (await act.act(
                                () => modApi.panel.badges(s.id, { verified: !s.verified, badges: s.badges }),
                                s.verified ? `Removed Verified from ${s.name}` : `${s.name} is now Verified`,
                              )) && reload()
                            }
                          >
                            <Icon name="verified" size={14} />
                            {s.verified ? 'Verified' : 'Verify'}
                          </button>
                          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => setBadges(s)}>
                            Badges
                          </button>
                          <button
                            type="button"
                            className={'adm-btn adm-btn--sm ' + (s.status === 'suspended' ? 'adm-btn--primary' : 'adm-btn--danger')}
                            disabled={act.busy}
                            onClick={async () => (await suspendStore(modApi.panel, act.act, s)) && reload()}
                          >
                            {s.status === 'suspended' ? 'Open again' : 'Suspend'}
                          </button>
                          </td>
                        </tr>
                        {open && (
                          <tr className="adm-expand-row">
                            <td colSpan={7}>
                              <div className="adm-expand-box">
                                <BadgeList store={s} />
                                <StoreStory store={s} approved={approvedStores(stores, s.ownerUsername)} />
                                <div>
                                  <StoreDetails store={s} report={report} />
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              icon="store"
              title={stores.length ? 'No stores match' : 'No stores yet'}
              body={stores.length ? 'Try another filter or search.' : 'A store shows up here once you approve its application.'}
            />
          )}
        </section>
      )}
      {badges && <BadgeDialog store={badges} mod={modApi.panel} onClose={() => setBadges(undefined)} onSaved={reload} />}
    </main>
  )
}

/* ------------------------------- Listings ------------------------------- */

const productChip: Record<Product['status'], [Tone, string]> = {
  active: ['good', 'Live'],
  draft: ['mute', 'Draft'],
  hidden: ['bad', 'Taken down'],
}

export function Listings() {
  useTitle('Admin · Listings')
  const [params, setParams] = useSearchParams()
  const category = params.get('category') || ''
  const store = params.get('store') || ''
  const out = params.get('stock') === 'out'
  const load = useCallback(
    async (offset: number) => {
      const { products, more } = await adminApi.products(offset, category, store)
      return { rows: products, more }
    },
    [category, store],
  )
  const { data, error, reload, next } = useRecords(load)
  const { busy, run } = useAction(reload)
  const [f, setF] = useFilter(['all', 'active', 'draft', 'hidden'] as const, 'all')
  const [q, setQ] = useSearchBox()
  const products = data ?? []
  const count = (s: Product['status']) => products.filter((p) => p.status === s).length
  const shown = products.filter(
    (p) =>
      (!out || (p.status === 'active' && !p.variants.some((v) => v.stock > 0))) &&
      (f === 'all' || p.status === f) &&
      has(q, p.title, p.brand, p.store.name),
  )

  return (
    <main className="adm-page" id="main">
      <PageHead
        title="Listings"
        sub="Review pricing, inventory and publication status. Restoring a listing returns it to draft."
      />
      {error && <Failed error={error} retry={reload} />}
      {!data ? (
        !error && <Loading />
      ) : (
        <section className="adm-card adm-card--flush">
          <div className="adm-toolbar">
            <Filters
              value={f}
              onChange={setF}
              options={[
                ['all', 'All', products.length],
                ['active', 'Live', count('active')],
                ['draft', 'Drafts', count('draft')],
                ['hidden', 'Taken down', count('hidden')],
              ]}
            />
            <Select
              label="Category"
              className="adm-select"
              value={category}
              options={[{ value: '', label: 'All categories' }, ...categories.map((c) => ({ value: c.id, label: c.name }))]}
              onChange={(v) => {
                const query = new URLSearchParams(params)
                if (v) query.set('category', v)
                else query.delete('category')
                setParams(query)
              }}
            />
            <label>
              <input
                type="checkbox"
                checked={out}
                onChange={() => {
                  const query = new URLSearchParams(params)
                  if (out) query.delete('stock')
                  else query.set('stock', 'out')
                  setParams(query)
                }}
              />{' '}
              Sold out
            </label>
            {store && (
              <Link className="adm-back" to="/admin/listings">
                Clear store filter
              </Link>
            )}
            <Search value={q} onChange={setQ} placeholder="Search listings, brands or stores" />
          </div>
          {shown.length ? (
            <div className="adm-table-wrap">
              <table className="adm-table" data-view="listings">
                <thead>
                  <tr>
                    <th>Listing</th>
                    <th>Store</th>
                    <th className="num">From</th>
                    <th className="num">Stock</th>
                    <th className="num">Sold</th>
                    <th>Status</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((p) => {
                    const [tone, label] = productChip[p.status]
                    const from = p.variants.length ? Math.min(...p.variants.map((v) => v.price)) : null
                    return (
                      <tr key={p.id}>
                        <td>
                          <span className="adm-product">
                            <span className="adm-thumb">{p.image ? <Photo sources={smallFirst(p.image)} /> : p.brand.slice(0, 1)}</span>
                            <span>
                              {p.status === 'active' ? (
                                <a className="adm-strong" href={`/p/${p.slug}`} target="_blank" rel="noreferrer">
                                  {p.title}
                                </a>
                              ) : (
                                <b className="adm-strong">{p.title}</b>
                              )}
                              <small>
                                {categoryOf(p.category).name} · {p.brand}
                              </small>
                            </span>
                          </span>
                        </td>
                        <td>
                          {p.store.name} <StoreBadges store={p.store} />
                        </td>
                        <td className="num">{from === null ? 'Not priced' : rupees(from)}</td>
                        <td className="num">{num(p.variants.reduce((n, v) => n + v.stock, 0))}</td>
                        <td className="num">{num(p.sold)}</td>
                        <td>
                          <Chip tone={tone}>{label}</Chip>
                        </td>
                        <td className="actions">
                          <ListingDetails p={p} />
                          {p.status === 'hidden' ? (
                            <button
                              type="button"
                              className="adm-btn adm-btn--ghost adm-btn--sm"
                              disabled={busy === p.id}
                              onClick={() => run(p.id, () => adminApi.hide(p.id, false), 'Listing restored as a draft')}
                            >
                              Restore
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="adm-btn adm-btn--danger adm-btn--sm"
                              disabled={busy === p.id}
                              onClick={async () => {
                                if (
                                  await ask({
                                    title: `Take down “${p.title}”?`,
                                    body: 'The seller can’t republish it until you restore it.',
                                    confirm: 'Take down',
                                    danger: true,
                                  })
                                )
                                  run(p.id, () => adminApi.hide(p.id, true), 'Listing taken down')
                              }}
                            >
                              Take down
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              icon="tag"
              title={products.length ? 'No listings match' : 'No listings yet'}
              body={products.length ? 'Try another filter or search.' : 'Products appear here once sellers create them.'}
            />
          )}
        </section>
      )}
      {next}
    </main>
  )
}

/* -------------------------------- Orders -------------------------------- */

function OrderTable({ orders, compact, onRefund }: { orders: AdminOrder[]; compact?: boolean; onRefund?: (o: AdminOrder, item: AdminOrder['items'][number]) => void }) {
  return (
    <div className="adm-table-wrap">
      <table className="adm-table" data-view={compact ? 'recent' : 'orders'}>
        <thead>
          <tr>
            <th>Order</th>
            <th>Buyer</th>
            {!compact && <th>Items</th>}
            <th>Placed</th>
            <th className="num">Total</th>
            <th>Status</th>
            {!compact && <th>Details</th>}
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => {
            const [tone, label] = orderChip[o.status]
            const items = o.items.reduce((n, it) => n + it.qty, 0)
            return (
              <tr key={o.code}>
                <td>
                  <span className="adm-mono">{o.code}</span>
                  {!compact && <small className="adm-sub">{o.mode === 'escrow' ? 'Escrow' : 'Direct buy'}</small>}
                  {compact && <small className="adm-sub">{items === 1 ? '1 item' : `${items} items`}</small>}
                </td>
                <td>{o.buyer}</td>
                {!compact && (
                  <td>
                    <ul className="adm-items">
                      {o.items.map((it) => (
                        <li key={it.id}>
                          {it.title}{' '}
                          <small>
                            · {it.variantLabel} × {it.qty} · {it.store}
                            {it.escrow === 'refunded' && ' · refunded'}
                          </small>
                          {onRefund && it.status === 'to_deliver' && (
                            <>
                              {' '}
                              <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => onRefund(o, it)}>
                                Refund
                              </button>
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                  </td>
                )}
                <td>{dayTime(o.createdAt)}</td>
                <td className="num adm-strong">{rupees(o.total)}</td>
                <td>
                  <Chip tone={tone}>{label}</Chip>
                </td>
                {!compact && (
                  <td>
                    <OrderDetails order={o} />
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function Orders() {
  useTitle('Admin · Orders')
  const { data, error, reload, next } = useRecords(loadOrders)
  const [f, setF] = useFilter(['all', 'paid', 'pending_payment', 'cancelled', 'delivery'] as const, 'all')
  const [q, setQ] = useSearchBox()
  const [mode, setMode] = useUrlValue('mode', 'all')
  const every = data ?? []
  const orders = every.filter((o) => (mode !== 'escrow' && mode !== 'direct') || o.mode === mode)
  const count = (s: OrderStatus) => orders.filter((o) => o.status === s).length
  const shown = orders.filter(
    (o) =>
      (f === 'delivery' ? o.items.some((i) => i.status === 'to_deliver') : f === 'all' || o.status === f) &&
      has(q, o.code, o.buyer, ...o.items.map((i) => i.title)),
  )
  const { run } = useAction(reload)
  const refund = async (o: AdminOrder, it: AdminOrder['items'][number]) => {
    const reason = await askReason({
      title: `Refund ${it.title} × ${it.qty}?`,
      body: `The seller hasn’t delivered it. ${o.buyer} gets the price and their fees back, and the seller isn’t paid. This can’t be undone.`,
      reason: 'Why? Buyer and seller both see it',
      confirm: 'Refund the buyer',
      danger: true,
    })
    if (reason) await run(it.id, () => adminApi.refundItem(it.id, { qty: it.qty, of: it.qty, reason }), 'Refund added to Payments')
  }
  const paidTotal = useMemo(() => orders.filter((o) => o.status === 'paid').reduce((n, o) => n + o.total, 0), [orders])

  return (
    <main className="adm-page" id="main">
      <PageHead
        title="Orders"
        sub={
          data ? (
            <>
              {num(orders.length)} loaded orders · {rupees(paidTotal)} paid
            </>
          ) : (
            'Every order placed on the marketplace.'
          )
        }
      />
      {error && <Failed error={error} retry={reload} />}
      {!data ? (
        !error && <Loading />
      ) : (
        <section className="adm-card adm-card--flush">
          <div className="adm-toolbar adm-toolbar--main">
            <Filters
              value={mode}
              onChange={setMode}
              options={[
                ['all', 'All orders', every.length],
                ['escrow', 'Escrow', every.filter((o) => o.mode === 'escrow').length],
                ['direct', 'Direct buy', every.filter((o) => o.mode === 'direct').length],
              ]}
            />
            <Search value={q} onChange={setQ} placeholder="Search order code, buyer or item" />
          </div>
          <div className="adm-toolbar">
            <Filters
              value={f}
              onChange={setF}
              options={[
                ['all', 'Any status', orders.length],
                ['delivery', 'To deliver', orders.filter((o) => o.items.some((i) => i.status === 'to_deliver')).length],
                ['paid', 'Paid', count('paid')],
                ['pending_payment', 'Awaiting payment', count('pending_payment')],
                ['cancelled', 'Cancelled', count('cancelled')],
              ]}
            />
          </div>
          {shown.length ? (
            <OrderTable orders={shown} onRefund={refund} />
          ) : (
            <Empty
              icon="bag"
              title={every.length ? 'No orders match' : 'No orders yet'}
              body={every.length ? 'Try another filter or search.' : 'Orders show up here the moment a buyer checks out.'}
            />
          )}
        </section>
      )}
      {next}
    </main>
  )
}

/* --------------------------------- Users -------------------------------- */

export function Users() {
  useTitle('Admin · Users')
  const { data, error, reload, next } = useRecords(loadUsers)
  const [f, setF] = useFilter(['all', 'admin', 'sellers', 'unverified', 'restricted'] as const, 'all')
  const [q, setQ] = useSearchBox()
  const users = data ?? []
  const match = (u: AdminUser) =>
    f === 'admin' ? u.role === 'admin' : f === 'sellers' ? Boolean(u.store) : f === 'unverified' ? !u.emailVerified : f === 'restricted' ? Boolean(u.suspended || u.muted) : true
  const shown = users.filter((u) => match(u) && has(q, u.name, u.email, u.username, u.store))
  // undefined: closed; null: making a new account; a user: managing that one
  const [dialog, setDialog] = useState<AdminUser | null | undefined>(undefined)

  return (
    <main className="adm-page" id="main">
      <PageHead
        title="Users"
        sub="One login for the shop and the admin panel. Make accounts, hand out passwords and choose who is an admin."
        actions={
          <button type="button" className="adm-btn adm-btn--primary" onClick={() => setDialog(null)}>
            <Icon name="plus" size={16} /> Create account
          </button>
        }
      />
      <AccountDialog open={dialog !== undefined} user={dialog ?? undefined} onClose={() => setDialog(undefined)} onSaved={reload} />
      {error && <Failed error={error} retry={reload} />}
      {!data ? (
        !error && <Loading />
      ) : (
        <section className="adm-card adm-card--flush">
          <div className="adm-toolbar">
            <Filters
              value={f}
              onChange={setF}
              options={[
                ['all', 'All', users.length],
                ['sellers', 'Sellers', users.filter((u) => u.store).length],
                ['unverified', 'Unconfirmed email', users.filter((u) => !u.emailVerified).length],
                ['restricted', 'Muted or suspended', users.filter((u) => u.suspended || u.muted).length],
                ['admin', 'Admins', users.filter((u) => u.role === 'admin').length],
              ]}
            />
            <Search value={q} onChange={setQ} placeholder="Search name, email or store" />
          </div>
          {shown.length ? (
            <div className="adm-table-wrap">
              <table className="adm-table" data-view="users">
                <thead>
                  <tr>
                    <th>Person</th>
                    <th>Role</th>
                    <th>Account</th>
                    <th>Email status</th>
                    <th>Store</th>
                    <th className="num">Orders</th>
                    <th className="num">Spent</th>
                    <th>Joined</th>
                    <th>Access</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <Person name={u.name} email={u.username ? `@${u.username} · ${u.email}` : u.email} photo={u.avatar} />
                      </td>
                      <td>
                        {u.role === 'admin' ? (
                          <Chip tone="info">
                            <Icon name="verified" size={12} /> Admin
                          </Chip>
                        ) : u.store ? (
                          <Chip tone="mute">Seller</Chip>
                        ) : (
                          <Chip tone="mute">Buyer</Chip>
                        )}
                      </td>
                      <td>{u.suspended ? <Chip tone="bad">Suspended</Chip> : u.muted ? <Chip tone="wait">Muted</Chip> : <Chip tone="good">Active</Chip>}</td>
                      <td>{u.emailVerified ? <Chip tone="good">Confirmed</Chip> : <Chip tone="wait">Unconfirmed</Chip>}</td>
                      <td>
                        {u.store ? (
                          <Link className="adm-back" to={'/admin/stores?store=' + u.storeId}>
                            {u.store}
                          </Link>
                        ) : (
                          <span className="adm-no-store">No store</span>
                        )}
                      </td>
                      <td className="num">{num(u.orders ?? 0)}</td>
                      <td className="num">{rupees(u.spent ?? 0)}</td>
                      <td>{dayTime(u.createdAt)}</td>
                      <td>
                        <span className="acc-actions">
                          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => setDialog(u)}>
                            Manage
                          </button>
                          <UserDetails user={u}>
                            <Link className="adm-btn adm-btn--ghost adm-btn--sm" to={'/admin/activity?q='+u.id}>History</Link>
                            {u.username && <AdminUserActions username={u.username} plain={modApi.panel} onChange={reload} />}
                          </UserDetails>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              icon="user"
              title={users.length ? 'No accounts match' : 'No accounts yet'}
              body={users.length ? 'Try another filter or search.' : 'New sign-ups appear here.'}
            />
          )}
        </section>
      )}
      {next}
    </main>
  )
}

/* --------------------------------- Setup -------------------------------- */

/** Everything an admin sets once for the whole shop, on one page: wallet, fees, currencies and support hours. */
export function Settings() {
  useTitle('Admin · Setup')
  const setup = useLoad(adminApi.setup, true, true)
  const book = useLoad(adminApi.payments, true, true)
  const { hash, key } = useLocation()
  // The list of steps links to the cards below it.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' })
  }, [hash, key])
  const changed = () => {
    void book.reload()
    void setup.reload()
  }
  // Not live: a refresh would overwrite what you are typing.
  const { data, error, reload } = useLoad(adminApi.rates, false)
  const { handle } = useAdmin()
  const { toast } = useStore()
  const [form, setForm] = useState<RateSettings | null>(data)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (data) setForm(data)
  }, [data])

  const save = async () => {
    if (!form) return
    setSaving(true)
    try {
      setForm(await adminApi.saveRates(form))
      toast({ title: 'Currency settings saved', tone: 'success' })
      void setup.reload()
    } catch (e) {
      toast({ title: handle(e), tone: 'error' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="adm-page" id="main">
      <PageHead title="Setup" sub="Everything you set for the whole shop: the wallet buyers pay into, fees, currencies and support hours." />
      {setup.error ? <Failed error={setup.error} retry={setup.reload} /> : setup.data && <TakeAction tasks={setup.data.steps} />}
      <div id="wallet" className="adm-anchor">
        {book.data ? <WalletCard book={book.data} reload={changed} setup /> : book.error ? <Failed error={book.error} retry={book.reload} /> : <Loading />}
      </div>
      <div id="fees" className="adm-anchor">
        <FeeSettings onSaved={setup.reload} />
      </div>
      {error && <Failed error={error} retry={reload} />}
      {!form ? (
        !error && <Loading />
      ) : (
        <section id="rates" className="adm-card adm-setting adm-anchor">
          <div className="adm-setting__text">
            <h2>Live currency rates</h2>
            <p>
              Shoppers can see prices in other currencies using live exchange rates. Pause them if the rates look wrong; prices
              then show in ₹ only.
            </p>
          </div>
          <div className="adm-setting__controls">
            <label className="adm-switch">
              <input
                type="checkbox"
                role="switch"
                checked={!form.paused}
                disabled={saving}
                onChange={(e) => setForm({ ...form, paused: !e.target.checked })}
              />
              <span className="adm-switch__track" aria-hidden="true" />
              <span>{form.paused ? 'Paused: prices show in ₹' : 'On: live rates are used'}</span>
            </label>
            <label className="adm-field">
              <span>Message shown to shoppers while paused</span>
              <textarea
                rows={3}
                maxLength={240}
                value={form.message}
                disabled={saving}
                onChange={(e) => setForm({ ...form, message: e.target.value })}
                placeholder="Leave blank for the default notice"
              />
              <small>{form.message.length}/240</small>
            </label>
            <div>
              <button type="button" className="adm-btn adm-btn--primary" onClick={save} disabled={saving}>
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </div>
        </section>
      )}
      <section id="support" className="adm-card adm-setting adm-anchor">
        <div className="adm-setting__text">
          <h2>Support hours</h2>
          <p>When customers see you as online, by hand or on a daily schedule. You can also switch this in Support chat.</p>
        </div>
        <div className="adm-setting__controls">
          <SupportAvailability onSaved={setup.reload} />
        </div>
      </section>
    </main>
  )
}
