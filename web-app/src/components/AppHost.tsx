import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { setUnread } from '../chats/api/unread.js'
import { closeTop, noteAside, tellApp, visitSupport } from '../lib/host'
import { goodbye } from '../lib/leaving'
import { sectionOf } from '../lib/sections'
import { step } from '../lib/steps'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import { useBack } from './Back'
import { partNames } from './ModeSwitch'
import { openSupport } from './SupportChat'

/** The page's end of the line to the Android app: see lib/host. */
export default function AppHost() {
  const { me, refreshMe } = useStore()
  const { t } = useLocale()
  const navigate = useNavigate()
  const { pathname, search, key } = useLocation()
  const back = useBack()

  useEffect(() => {
    window.marketApp = {
      back() {
        if (closeTop()) return 'handled'
        if (pathname === '/') return 'leave'
        void back()
        return 'handled'
      },
      go(path, aside) {
        void navigate(path)
        noteAside(aside)
      },
      support(over, dark) {
        visitSupport(over, dark)
        if (over) openSupport()
      },
      unread: setUnread,
      session: () => void refreshMe(),
      leave: goodbye,
    }
    return () => void delete window.marketApp
  })
  useEffect(() => tellApp({ event: 'ready' }), [])
  useEffect(() => tellApp({ event: 'page' }), [key])

  const user = me?.user
  const account = me && (user ? JSON.stringify([user.id, user.username, user.name, user.avatar, user.muted]) : null)
  useEffect(() => {
    if (account !== undefined) tellApp({ event: 'account', account })
  }, [account])

  const names = partNames(t).join('\n')
  useEffect(() => tellApp({ event: 'labels', labels: names.split('\n') }), [names])

  // Chats and Wallet are the app's: it opens them, and the shop stays as it was.
  const elsewhere = sectionOf(pathname) !== 'shop' && me !== undefined
  useEffect(() => {
    if (!elsewhere) return
    if (!user) {
      void navigate('/login?next=' + encodeURIComponent(pathname + search), { replace: true })
      return
    }
    tellApp({ event: 'open', path: pathname + search })
    if (step() > 0) void navigate(-1)
    else void navigate('/', { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elsewhere, pathname, search])
  return null
}
