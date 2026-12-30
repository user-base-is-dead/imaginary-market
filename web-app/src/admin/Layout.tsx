import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router'
import Icon, { type IconName } from '../components/Icon'
import { avatarTone } from '../lib/avatarTone'
import { useAdmin } from './AdminApp'
import { LiveProvider, useLive } from './live'
import { Wordmark } from './Login'

interface Section {
  to: string
  label: string
  hint: string
  icon: IconName
  end?: boolean
}

/*
 * The panel has four areas. The tabs in the header switch between them, and the sidebar
 * (a strip on phones) lists the sections of the open one. Every section is in one area only.
 */
const AREAS: { id: string; label: string; icon: IconName; groups: { label: string; items: Section[] }[] }[] = [
  {
    id: 'shop',
    label: 'Shop',
    icon: 'store',
    groups: [
      {
        label: 'Sales',
        items: [
          { to: '/admin', label: 'Overview', hint: 'What needs you today', icon: 'home', end: true },
          { to: '/admin/orders', label: 'Orders', hint: 'Every order and payment', icon: 'bag' },
          { to: '/admin/escrow', label: 'Escrow', hint: 'Held money and problems', icon: 'shieldCheck' },
          { to: '/admin/payments', label: 'Payments', hint: 'USDT in, and what you send to sellers', icon: 'wallet' },
        ],
      },
      {
        label: 'Catalog',
        items: [
          { to: '/admin/listing-review', label: 'Listing approvals', hint: 'Check new listings before they go live', icon: 'check' },
          { to: '/admin/category-review', label: 'Category approvals', hint: 'Answer sellers who ask for a new category', icon: 'layers' },
          { to: '/admin/products', label: 'Products', hint: 'Browse the shop with sales numbers', icon: 'grid' },
          { to: '/admin/listings', label: 'Listings', hint: 'Take offers down or put them back', icon: 'tag' },
          { to: '/admin/categories', label: 'Categories', hint: 'Add, order and change categories', icon: 'layers' },
          { to: '/admin/layout', label: 'Home layout', hint: 'Arrange the front page', icon: 'sliders' },
        ],
      },
      {
        label: 'Sellers',
        items: [
          { to: '/admin/applications', label: 'Store applications', hint: 'Approve sellers, read their replies', icon: 'inbox' },
          { to: '/admin/stores', label: 'Stores', hint: 'Badges and suspensions', icon: 'store' },
        ],
      },
    ],
  },
  {
    id: 'chats',
    label: 'Chats',
    icon: 'chats',
    groups: [
      {
        label: 'Inbox',
        items: [
          { to: '/admin/support', label: 'Support chat', hint: 'Answer customers', icon: 'headset' },
          { to: '/admin/store-chats', label: 'Store chats', hint: 'Sellers about their store: applications, questions, appeals', icon: 'store' },
          { to: '/admin/order-chats', label: 'Order chats', hint: 'Buyer and seller about their order', icon: 'chat' },
          { to: '/admin/mail', label: 'Mail', hint: 'Email in and out', icon: 'mail' },
        ],
      },
      {
        label: 'Community',
        items: [{ to: '/admin/chat', label: 'Groups & channels', hint: 'Look after groups and channels, open your own chats', icon: 'chats' }],
      },
    ],
  },
  {
    id: 'users',
    label: 'Users',
    icon: 'users',
    groups: [
      {
        label: 'People',
        items: [
          { to: '/admin/users', label: 'Accounts', hint: 'Users, admins, mutes', icon: 'users' },
          { to: '/admin/reviews', label: 'Reviews', hint: 'What buyers wrote', icon: 'star' },
          { to: '/admin/activity', label: 'Action history', hint: 'Every account, badge, store and listing change', icon: 'clock' },
        ],
      },
    ],
  },
  {
    id: 'setup',
    label: 'Setup',
    icon: 'settings',
    groups: [
      {
        label: 'Setup',
        items: [
          { to: '/admin/settings', label: 'Shop setup', hint: 'Wallet address, fees, escrow, currencies, support hours', icon: 'settings' },
          { to: '/admin/photos', label: 'Photos', hint: 'Whose each picture is, and what is wasted', icon: 'image' },
        ],
      },
    ],
  },
]
const sectionsOf = (area: (typeof AREAS)[number]) => area.groups.flatMap((g) => g.items)
const NAV = AREAS.flatMap(sectionsOf)
const areaAt = (path: string) => AREAS.find((a) => sectionsOf(a).some((n) => n.to === path.replace(/\/$/, ''))) ?? AREAS[0]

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

/** The four areas. Each shows how much waits inside it. */
function AreaTabs() {
  const here = areaAt(useLocation().pathname)
  const { badge } = useLive()
  return (
    <nav className="desk-areas" aria-label="Admin areas">
      {AREAS.map((area) => {
        const n = sectionsOf(area).reduce((sum, s) => sum + badge(s.to), 0)
        return (
          <Link key={area.id} to={sectionsOf(area)[0].to} className={area === here ? 'active' : ''} aria-current={area === here ? 'true' : undefined}>
            <Icon name={area.icon} size={17} />
            <span>{area.label}</span>
            {n > 0 && (
              <b className="desk-count" aria-label={`${n} new`}>
                {n > 99 ? '99+' : n}
              </b>
            )}
          </Link>
        )
      })}
    </nav>
  )
}

/** On phones: the sections of the open area, in one row that scrolls sideways. */
function SectionStrip() {
  const { pathname } = useLocation()
  const strip = useRef<HTMLElement>(null)
  useEffect(() => {
    const on = strip.current?.querySelector<HTMLElement>('.active')
    if (on) strip.current!.scrollLeft = on.offsetLeft - 40
  }, [pathname])
  return (
    <nav ref={strip} className="desk-strip" aria-label="Sections">
      {sectionsOf(areaAt(pathname)).map((n) => (
        <NavLink key={n.to} to={n.to} end={n.end}>
          {n.label}
          <Badge path={n.to} />
        </NavLink>
      ))}
    </nav>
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
              <Link className="adm-btn adm-btn--ghost" to="/admin/security" onClick={(e) => e.currentTarget.closest('details')?.removeAttribute('open')}>
                Devices and password
              </Link>
              <button className="adm-btn adm-btn--ghost" onClick={signOut}>
                Sign out
              </button>
            </div>
          </details>
        </div>
        <AreaTabs />
        <SectionStrip />
      </header>
      <div className="desk-shell">
        <DeskSidebar />
        <div className="adm-main">
          <Outlet />
        </div>
      </div>
    </div>
  )
}

function DeskSidebar() {
  const area = areaAt(useLocation().pathname)
  return (
    <aside className="desk-side" aria-label={area.label}>
      {area.groups.map((group) => (
        <section key={group.label} className="desk-side__group">
          <h2>{group.label}</h2>
          <nav aria-label={group.label}>
            {group.items.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className="desk-side__link" title={n.hint}>
                <Icon name={n.icon} size={17} />
                <span>{n.label}</span>
                <Badge path={n.to} />
              </NavLink>
            ))}
          </nav>
        </section>
      ))}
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
