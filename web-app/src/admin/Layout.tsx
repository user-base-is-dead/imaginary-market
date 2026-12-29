import { AdminAreas } from './ListingDesk'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router'
import Icon, { type IconName } from '../components/Icon'
import { avatarTone } from '../lib/avatarTone'
import { useAdmin } from './AdminApp'
import { LiveProvider, useLive } from './live'
import { Wordmark } from './Login'

const NAV: { to: string; label: string; hint: string; icon: IconName; group: 'Daily' | 'Shop' | 'People' | 'System' | 'Messages'; end?: boolean }[] = [
  { to: '/admin', label: 'Overview', hint: 'What needs you today', icon: 'home', group: 'Daily', end: true },
  { to: '/admin/orders', label: 'Orders', hint: 'Every order and payment', icon: 'bag', group: 'Daily' },
  { to: '/admin/escrow', label: 'Escrow', hint: 'Held money and problems', icon: 'shieldCheck', group: 'Daily' },
  { to: '/admin/payments', label: 'Payments', hint: 'USDT in, and what you send to sellers', icon: 'wallet', group: 'Daily' },
  { to: '/admin/products', label: 'Products', hint: 'Browse the shop with sales numbers', icon: 'grid', group: 'Shop' },
  { to: '/admin/listings', label: 'Listings', hint: 'Take offers down or put them back', icon: 'tag', group: 'Shop' },
  { to: '/admin/categories', label: 'Categories', hint: 'Add categories, answer requests', icon: 'layers', group: 'Shop' },
  { to: '/admin/layout', label: 'Home layout', hint: 'Arrange the front page', icon: 'sliders', group: 'Shop' },
  { to: '/admin/applications', label: 'Store applications', hint: 'Approve sellers, read their replies', icon: 'inbox', group: 'People' },
  { to: '/admin/stores', label: 'Stores', hint: 'Badges and suspensions', icon: 'store', group: 'People' },
  { to: '/admin/users', label: 'Users', hint: 'Accounts, admins, mutes', icon: 'users', group: 'People' },
  { to: '/admin/reviews', label: 'Reviews', hint: 'What buyers wrote', icon: 'star', group: 'People' },
  { to: '/admin/support', label: 'Support chat', hint: 'Answer customers, set your hours', icon: 'headset', group: 'Messages' },
  { to: '/admin/order-chats', label: 'Order chats', hint: 'Buyer and seller about their order', icon: 'chat', group: 'Messages' },
  { to: '/admin/chat', label: 'Chats', hint: 'Look after groups and channels, open your own chats', icon: 'chats', group: 'Messages' },
  { to: '/admin/mail', label: 'Mail', hint: 'Email in and out', icon: 'mail', group: 'Messages' },
  { to: '/admin/photos', label: 'Photos', hint: 'Whose each picture is, and what is wasted', icon: 'image', group: 'System' },
  { to: '/admin/settings', label: 'Settings', hint: 'Fees, escrow, currencies', icon: 'settings', group: 'System' },
]

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?'

function SectionSearch() {
  const dialog = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  const navigate = useNavigate()
  const matches = NAV.filter((n) => (n.label + ' ' + n.hint).toLowerCase().includes(query.trim().toLowerCase()))
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === 'k' &&
        !dialog.current?.closest('[inert]') &&
        !document.querySelector('dialog[open]')
      ) {
        e.preventDefault()
        dialog.current?.showModal()
      }
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [])
  return (
    <>
      <button className="adm-find" aria-label="Find a section" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        <Icon name="search" size={18} />
        <span>Find a section</span>
        <kbd>Ctrl K</kbd>
      </button>
      <dialog
        ref={dialog}
        className="adm-finder"
        aria-label="Find a section"
        onClose={() => setQuery('')}
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close()
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (matches.length) {
              dialog.current?.close()
              navigate(matches[0].to)
            }
          }}
        >
          <Icon name="search" size={20} />
          <input
            autoFocus
            aria-label="Search admin sections"
            placeholder="Search admin sections"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="button" aria-label="Close search" onClick={() => dialog.current?.close()}>
            <Icon name="x" size={18} />
          </button>
        </form>
        <nav>
          {matches.map((n) => (
            <Link key={n.to} to={n.to} onClick={() => dialog.current?.close()}>
              <Icon name={n.icon} size={18} />
              {n.label}
              <small>{n.hint}</small>
            </Link>
          ))}
          {!matches.length && <p>No matching sections</p>}
        </nav>
      </dialog>
    </>
  )
}

export default function Layout() {
  return (
    <LiveProvider>
      <Shell />
    </LiveProvider>
  )
}

/** The little number on a nav item. It pulses while it is there, and blinks harder for a few seconds after a new arrival. */
function Badge({ path }: { path: string }) {
  const { badge, fresh, counts } = useLive()
  if (path === '/admin/mail' && counts?.mail_unconfigured) {
    return (
      <b
        className="adm-badge adm-badge--alert"
        role="status"
        aria-label="Action required: Mail not configured"
        title="Action required: Mail not configured"
      >
        <Icon name="alert" size={11} strokeWidth={2.5} />
      </b>
    )
  }
  const n = badge(path)
  if (!n) return null
  return (
    <b className={'adm-badge' + (fresh.has(path) ? ' is-new' : '')} role="status" aria-label={`${n} new`}>
      {n > 99 ? '99+' : n}
    </b>
  )
}

function DeskNavigation() {
  const { pathname } = useLocation()
  const [expanded, expand] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const { badge } = useLive()
  const manage = NAV.filter((n) => n.group === 'Shop' || n.group === 'People' || n.group === 'System')
  const active = manage.find((n) => n.to === pathname)
  const count = manage.reduce((sum, n) => sum + badge(n.to), 0)
  useEffect(() => {
    expand(false)
  }, [pathname])
  useEffect(() => {
    if (!expanded) return
    const away = (e: Event) => {
      if (!menu.current?.contains(e.target as Node)) expand(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        expand(false)
        trigger.current?.focus()
      }
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('focusin', away)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('focusin', away)
      document.removeEventListener('keydown', key)
    }
  }, [expanded])
  const row = (n: (typeof NAV)[number]) => (
    <NavLink key={n.to} to={n.to} className="desk-row" onClick={() => expand(false)}>
      <Icon name={n.icon} size={20} />
      <span>
        <b>{n.label}</b>
        <small>{n.hint}</small>
      </span>
      <Badge path={n.to} />
    </NavLink>
  )
  const tab = (n: (typeof NAV)[number]) => (
    <NavLink key={n.to} to={n.to} end={n.end} title={n.label} aria-label={n.label} onClick={() => expand(false)}>
      <Icon name={n.icon} size={17} />
      <span>{n.label}</span>
      {/ chats?$/.test(n.label) && <strong className="desk-short">{n.label.split(' ')[0]}</strong>}
      <Badge path={n.to} />
    </NavLink>
  )
  return (
    <div className="desk-nav">
      <nav className="desk-start" aria-label="Admin sections">
        {NAV.filter((n) => n.group === 'Daily').map(tab)}
        <div ref={menu} className="desk-manage-wrap">
          <button
            ref={trigger}
            type="button"
            className={active ? 'active' : ''}
            aria-label="Manage"
            title="Manage"
            aria-expanded={expanded}
            aria-controls="manage-links"
            onClick={() => expand(!expanded)}
          >
            <Icon name="grid" size={16} /> <span>{active?.label ?? 'Manage'}</span>
            {count > 0 && <b className="desk-count">{count > 99 ? '99+' : count}</b>}
            <Icon name="chevronDown" size={14} />
          </button>
          <div id="manage-links" hidden={!expanded} className="desk-menu">
            {(['Shop', 'People', 'System'] as const).map((group) => (
              <section key={group}>
                <h2>{group}</h2>
                {manage.filter((n) => n.group === group).map(row)}
              </section>
            ))}
          </div>
        </div>
      </nav>
      <nav className="desk-inbox" aria-label="Messages">
        {NAV.filter((n) => n.group === 'Messages').map(tab)}
      </nav>
    </div>
  )
}

function Shell() {
  const header = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = header.current!
    const measure = () => el.parentElement?.style.setProperty('--desk-top', el.offsetHeight + 'px')
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const { admin, signOut } = useAdmin()
  const { pathname } = useLocation()
  const { markSeen, counts, online } = useLive()
  const navType = useNavigationType()
  const saved = useRef<Record<string, number>>({})
  // Remember how far each section was scrolled, so Back lands where you left it.
  useEffect(() => {
    try {
      saved.current = JSON.parse(sessionStorage.getItem('adm-scroll') || '{}')
    } catch {
      saved.current = {}
    }
    let frame = 0
    const remember = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        saved.current[location.pathname] = window.scrollY
        try {
          sessionStorage.setItem('adm-scroll', JSON.stringify(saved.current))
        } catch {
          /* storage blocked */
        }
      })
    }
    window.addEventListener('scroll', remember, { passive: true })
    return () => {
      window.removeEventListener('scroll', remember)
      cancelAnimationFrame(frame)
    }
  }, [])
  useEffect(() => {
    const target = navType === 'POP' ? (saved.current[pathname] ?? 0) : 0
    if (!target) {
      window.scrollTo(0, 0)
      return
    }
    // The page fills in after its data arrives, so keep trying until it is tall enough (or give up after ~1.5s).
    let tries = 0
    let frame = 0
    const settle = () => {
      window.scrollTo(0, target)
      if (Math.abs(window.scrollY - target) > 2 && tries++ < 90) frame = requestAnimationFrame(settle)
    }
    settle()
    return () => cancelAnimationFrame(frame)
  }, [pathname])
  // Opening a section clears its badge, and keeps clearing it while you stay on it.
  useEffect(() => {
    markSeen(pathname.replace(/\/$/, ''))
  }, [pathname, counts, markSeen])
  return (
    <div className="adm workspace">
      <header ref={header} className="work-header">
        <div className="work-top">
          <Link to="/admin">
            <Wordmark />
          </Link>
          <SectionSearch />
          <span
            className={'adm-live' + (online ? '' : ' is-off')}
            title={online ? 'Live: updates every few seconds' : 'Connection lost, retrying'}
          >
            <i aria-hidden="true" />
            {online ? 'Live' : 'Offline'}
          </span>
          <Link className="adm-store-link" to="/admin/site" title="Open the shop here, with admin actions on its pages">
            <Icon name="globe" size={16} />
            <span>Main site</span>
          </Link>
          <details className="work-account">
            <summary
              aria-label="Admin account"
              style={admin?.name ? { background: avatarTone(admin.name), color: '#fff' } : undefined}
            >
              {initials(admin?.name ?? '')}
            </summary>
            <div>
              <b className="adm-account__name">
                {admin?.name}
                <Icon name="verified" size={14} className="adm-verified" aria-label="Verified admin" />
              </b>
              <small>{admin?.email}</small>
              <Link className="adm-btn adm-btn--ghost" to="/profile/security">
                Devices and password
              </Link>
              <button className="adm-btn adm-btn--ghost" onClick={signOut}>
                Sign out
              </button>
            </div>
          </details>
        </div>
        <DeskNavigation />
      </header>
      <div className="desk-shell">
        <DeskSidebar />
        <div className="adm-main">
          <AdminAreas />
          <Outlet />
        </div>
      </div>
    </div>
  )
}

function DeskSidebar() {
  const { badge, counts } = useLive()
  const manage = NAV.filter((n) => n.group === 'Shop' || n.group === 'People' || n.group === 'System')
  const count = (group: string) => manage.reduce((sum, n) => sum + (n.group === group ? badge(n.to) : 0), 0)
  return (
    <aside className="desk-side" aria-label="Manage">
      {(['Shop', 'People', 'System'] as const).map((group) => (
        <section key={group} className="desk-side__group">
          <h2>
            {group}
            {count(group) > 0 && <b className="desk-count">{count(group) > 99 ? '99+' : count(group)}</b>}
          </h2>
          <nav aria-label={group}>
            {manage
              .filter((n) => n.group === group)
              .map((n) => (
                <NavLink key={n.to} to={n.to} className="desk-side__link" title={n.hint}>
                  <Icon name={n.icon} size={17} />
                  <span>{n.label}</span>
                  <Badge path={n.to} />
                </NavLink>
              ))}
          </nav>
        </section>
      ))}
      {counts?.mail_unconfigured ? (
        <NavLink to="/admin/mail" className="desk-side__alert">
          <Icon name="alert" size={15} />
          <span>Mail: Action required</span>
        </NavLink>
      ) : null}
    </aside>
  )
}

/** The title row every admin section starts with. */
export function PageHead({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="adm-head">
      <div>
        <h1>{title}</h1>
        {sub ? <p>{sub}</p> : null}
      </div>
      {actions ? <div className="adm-head__actions">{actions}</div> : null}
    </header>
  )
}

export { initials }
