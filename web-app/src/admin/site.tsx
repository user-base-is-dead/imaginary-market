import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import Icon from '../components/Icon'
import { adminApi } from '../api'
import { useTitle } from '../lib/useTitle'
import { useAdmin } from './AdminApp'
import { Wordmark } from './Login'
import './site.css'

/*
 * Admin → Main site. The admin nav folds up into one slim bar and the real
 * shop fills the rest of the screen, used just like the shop itself. Your
 * admin session comes along, so the shop shows admin actions in place (take
 * a product down, give a store badges, mute someone) without signing in again.
 */

const QUICK = [
  ['/admin', 'Overview'],
  ['/admin/products', 'Products'],
  ['/admin/orders', 'Orders'],
  ['/admin/payments', 'Payments'],
  ['/admin/users', 'Users'],
  ['/admin/support', 'Support chat'],
] as const

/** Only paths on this site, never another address. */
const safePath = (p: string | null) => (p && p.startsWith('/') && !p.startsWith('//') && !p.startsWith('/admin') ? p : '/')

export function MainSite() {
  const { admin } = useAdmin()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const frame = useRef<HTMLIFrameElement>(null)
  // The frame's first address; afterwards the frame moves on its own and only reports back.
  const [start] = useState(() => safePath(params.get('path')))
  const [path, setPath] = useState(start)
  const [title, setTitle] = useState('')
  const [loading, setLoading] = useState(true)
  useTitle('Admin · Main site')

  // Unread support chats, asked for now and then: this page has no live connection of its own.
  const [unread, setUnread] = useState(0)
  useEffect(() => {
    const read = () => {
      if (!document.hidden)
        void adminApi.live().then(
          (c) => setUnread(c.support_unread ?? 0),
          () => undefined,
        )
    }
    read()
    const timer = window.setInterval(read, 15000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.source !== frame.current?.contentWindow) return
      const data = e.data as { type?: string; path?: string; title?: string }
      if (data?.type !== 'im-site-path' || typeof data.path !== 'string') return
      setPath(data.path)
      setTitle(data.title ?? '')
      setLoading(false)
      setParams((old) => {
        const n = new URLSearchParams(old)
        if (data.path === '/') n.delete('path')
        else n.set('path', data.path!)
        return n
      }, { replace: true })
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [setParams])

  // The server's page may have started the frame before this script was there to hear that it is ready.
  useEffect(() => {
    const inside = frame.current?.contentWindow
    if (inside && inside.location.pathname === start.split(/[?#]/)[0] && inside.document.readyState === 'complete') setLoading(false)
  }, [start])

  const win = () => frame.current?.contentWindow
  const go = (to: string) => {
    setLoading(true)
    win()?.location.assign(to)
  }

  return (
    <div className="site">
      <header className="site-bar">
        <button type="button" className="site-bar__back" onClick={() => navigate('/admin')} title="Back to the admin panel">
          <Icon name="chevronLeft" size={18} />
          <Wordmark onDark />
        </button>
        <nav className="site-bar__quick" aria-label="Admin sections">
          {QUICK.map(([to, label]) => (
            <Link key={to} to={to}>
              {label}
              {to === '/admin/support' && unread > 0 && <b aria-label={`${unread} unread`}>{unread > 99 ? '99+' : unread}</b>}
            </Link>
          ))}
        </nav>
        <div className="site-bar__address">
          <button type="button" aria-label="Back" title="Back" onClick={() => win()?.history.back()}>
            <Icon name="chevronLeft" size={16} />
          </button>
          <button type="button" aria-label="Forward" title="Forward" onClick={() => win()?.history.forward()}>
            <Icon name="chevronRight" size={16} />
          </button>
          <button type="button" aria-label="Reload" title="Reload" onClick={() => go(path)}>
            <Icon name="refresh" size={15} />
          </button>
          <button type="button" aria-label="Shop home" title="Shop home" onClick={() => go('/')}>
            <Icon name="home" size={15} />
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const v = new FormData(e.currentTarget).get('to')
              go(safePath(typeof v === 'string' ? (v.startsWith('/') ? v : '/' + v) : '/'))
            }}
          >
            <Icon name="globe" size={15} />
            <input key={path} name="to" defaultValue={path} aria-label="Shop address" spellCheck={false} title={title} />
          </form>
          {loading && <span className="site-bar__spin" aria-label="Loading" />}
        </div>
        <span className="site-bar__mode" title="Admin actions show on product and store pages">
          <Icon name="shield" size={15} /> Admin view
        </span>
        <a className="site-bar__out" href={path} target="_blank" rel="noreferrer" title="Open this page in a new tab">
          <Icon name="arrowUpRight" size={16} />
        </a>
        <span className="site-bar__me" title={admin?.email}>
          {admin?.name?.split(/\s+/)[0]}
        </span>
      </header>
      <iframe ref={frame} className="site-frame" src={start} title="Main site" onLoad={() => setLoading(false)} />
    </div>
  )
}
