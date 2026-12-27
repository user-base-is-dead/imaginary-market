import { useEffect, type MouseEvent } from 'react'
import { Link, useLocation } from 'react-router'
import { useUnread } from '../chats/api/unread.js'
import { inApp, tellApp } from '../lib/host'
import { headedFor, sectionOf, type Section } from '../lib/sections'
import { passOver } from '../lib/trail'
import { useLocale, type Translate } from '../state/locale'
import { useStore } from '../state/store'
import Icon, { type IconName } from './Icon'
import './ModeSwitch.css'

/** Where the shop was left, so switching back lands on the same page. */
let left = '/'

export const partNames = (t: Translate) => [t('Buy & Sell', 'ख़रीदें-बेचें', '买卖'), t('Chats', 'चैट', '聊天'), t('Wallet', 'वॉलेट', '钱包')]

/** Buy & Sell, Chats and Wallet: the three parts of the site. The number is every message waiting for you. */
export default function ModeSwitch() {
  const { t } = useLocale()
  const { me } = useStore()
  const { pathname, search } = useLocation()
  // The Android app shows Chats and Wallet itself: only signing in to them happens here.
  const here = headedFor(pathname, search)
  const section = inApp && sectionOf(pathname) !== 'shop' ? 'shop' : here
  const unread = useUnread()
  useEffect(() => {
    if (section === 'shop' && !['/login', '/register', '/verify'].includes(pathname)) left = pathname + search
  }, [section, pathname, search])

  const [shop, chats, wallet] = partNames(t) as [string, string, string]
  const parts: { id: Section; to: string; icon: IconName; label: string }[] = [
    // pressed again inside the shop, it goes to the front page
    { id: 'shop', to: section === 'shop' ? '/' : left, icon: 'tag', label: shop },
    { id: 'chats', to: '/chats', icon: 'chats', label: chats },
    { id: 'wallet', to: '/wallet', icon: 'wallet', label: wallet },
  ]
  const press = (id: Section) => (e: MouseEvent) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return
    if (id === 'shop') {
      if (section !== 'shop') passOver()
    } else if (inApp && me?.user && !(me.user.guest && id === 'wallet')) {
      e.preventDefault()
      tellApp({ event: 'open', path: '/' + id })
    } else if (id === section) e.preventDefault()
  }
  return (
    <nav className="mode" aria-label={t('Parts of the site', 'साइट के हिस्से', '网站板块')}>
      {parts.map(({ id, to, icon, label }) => {
        const waiting = id === 'chats' ? unread : 0
        return (
          <Link
            key={id}
            to={to}
            aria-current={id === section ? 'page' : undefined}
            aria-label={waiting ? `${label}, ${t(`${waiting} unread`, `${waiting} अपठित`, `${waiting} 条未读`)}` : label}
            onClick={press(id)}
          >
            <Icon name={icon} size={18} />
            <span>{label}</span>
            {waiting > 0 && <b className="count">{waiting > 99 ? '99+' : waiting}</b>}
          </Link>
        )
      })}
    </nav>
  )
}
