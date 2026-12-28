import { useEffect, useLayoutEffect } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { setUnread } from '../chats/api/unread.js'
import { showTheme } from '../chats/utils/theme.js'
import { closeTop, markAside, noteAside, tellApp, visitSupport } from '../lib/host'
import { goodbye, STORE_CHANGED } from '../lib/leaving'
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
        noteAside(aside)
        void navigate(path)
      },
      support(over) {
        visitSupport(over)
        if (over) openSupport()
      },
      theme: showTheme,
      unread: setUnread,
      session: () => void refreshMe(),
      leave: goodbye,
    }
    return () => void delete window.marketApp
  })
  useEffect(() => tellApp({ event: 'ready' }), [])
  // The app's logo stays until there is a page to see: its shape is enough, the contents come in.
  useEffect(() => {
    const look = window.setInterval(() => {
      if (!document.getElementById('main')) return
      window.clearInterval(look)
      tellApp({ event: 'shown' })
    }, 50)
    return () => window.clearInterval(look)
  }, [])
  useLayoutEffect(() => markAside(pathname), [pathname, key])
  useEffect(() => tellApp({ event: 'page' }), [key])

  const user = me?.user
  const account = me && (user ? JSON.stringify([user.id, user.username, user.name, user.avatar, user.muted]) : null)
  useEffect(() => {
    if (account !== undefined) tellApp({ event: 'account', account })
  }, [account])

  const store = me?.stores?.find((s) => s.status === 'approved') ?? me?.stores?.[0]
  const waitingStore = me?.stores?.find((s) => s.status === 'pending' && s.applicationMessages.at(-1)?.by === 'admin')
  const storeNeedsReply = Boolean(waitingStore)
  const [cover, storeId, storeStatus] = [user?.cover ?? '', store ? String(store.id) : '', store?.status ?? '']
  useEffect(() => tellApp({ event: 'profile', cover, store: storeId, storeStatus, storeReply: storeNeedsReply }), [cover, storeId, storeStatus, storeNeedsReply])

  useEffect(() => {
    const onStore = (e: Event) => {
      const d = (e as CustomEvent<{ kind?: string; storeId?: string; storeName?: string; message?: string; note?: string }>).detail
      if (!d?.kind) return
      const name = d.storeName || 'Your store'
      const title =
        d.kind === 'question'
          ? `Question for ${name}`
          : d.kind === 'approve'
            ? `${name} is approved!`
            : `Store update: ${name}`
      const body = d.message || d.note || 'Open Store Center to view the update.'
      tellApp({ event: 'storeAlert', title, body, storeId: d.storeId })
    }
    window.addEventListener(STORE_CHANGED, onStore)
    return () => window.removeEventListener(STORE_CHANGED, onStore)
  }, [])

  const names = partNames(t).join('\n')
  useEffect(() => tellApp({ event: 'labels', labels: names.split('\n') }), [names])

  // Chats and Wallet are the app's: it opens them, and the shop stays as it was.
  const elsewhere = sectionOf(pathname) !== 'shop' && me !== undefined
  useEffect(() => {
    if (!elsewhere) return
    if (!user || (user.guest && sectionOf(pathname) === 'wallet')) {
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
