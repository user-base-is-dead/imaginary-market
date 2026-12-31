import Loading from './components/Loading'
import { useLocale } from './state/locale'
import ShopLayout from './components/ShopLayout'
import { Activity, Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigationType } from 'react-router'
import { onSignedOut } from './chats/api/client.js'
import { useUnreadFeed } from './chats/api/unread.js'
import Connection from './components/Connection'
import BackRow from './components/Back'
import { inApp } from './lib/host'
import AppBar, { hasAppBar } from './components/AppBar'
import { signedOutElsewhere } from './lib/leaving'
import { isPageScroll, pageScroller, scrollPage } from './lib/pageScroll'
import { headedFor, sectionOf } from './lib/sections'
import { useTrail } from './lib/trail'
import Header, { CategoryNav } from './components/Header'
import RequireUser from './components/RequireUser'
import Stage from './components/Stage'
import { useStore } from './state/store'
import Toasts from './components/Toast'
import { AccountPage, OrderPage, WishlistPage } from './pages/Account'
import Auth from './pages/Auth'
import Checkout from './pages/Checkout'
import Home from './pages/Home'
import Listing from './pages/Listing'
import NotFound from './pages/NotFound'
import ProductPage from './pages/Product'
const ProductEditor = lazy(() => import('./pages/Sell').then((m) => ({ default: m.ProductEditor })))
const SellHome = lazy(() => import('./pages/Sell').then((m) => ({ default: m.SellHome })))
const SellOrders = lazy(() => import('./pages/Sell').then((m) => ({ default: m.SellOrders })))
const SellProducts = lazy(() => import('./pages/Sell').then((m) => ({ default: m.SellProducts })))
const SellProfile = lazy(() => import('./pages/Sell').then((m) => ({ default: m.SellProfile })))
const SellChat = lazy(() => import('./pages/Sell').then((m) => ({ default: m.SellChat })))
import StorePage from './pages/StorePage'
import SearchPage from './pages/SearchResults'
import UserPage from './pages/UserPage'
import AdminTools from './components/AdminTools'
import AppHost from './components/AppHost'
import ShopRefresh from './components/ShopRefresh'
import Profile, { ProfileAppearance, ProfileDetails, ProfileFeedback, ProfilePrivacy, ProfileWallet } from './pages/Profile'
import Verify from './pages/Verify'
import SupportChat from './components/SupportChat'
const SellCategories = lazy(() => import('./pages/SellCategories'))
const GuestLink = lazy(() => import('./pages/GuestLink'))
const Security = lazy(() => import('./pages/Security'))
const loadChats = () => import('./pages/Chats')
const loadWallet = () => import('./pages/Wallet')
import Categories from './pages/Categories'
import './App.css'
import './pages/Profile.css'

function ScrollIndicator() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const thumb = ref.current!
    const root = document.documentElement
    let hide: number
    function update() {
      const viewport = root.clientHeight
      const range = root.scrollHeight - viewport
      if (range <= 0) return
      const track = viewport - 12
      const height = Math.max(28, (track * viewport) / root.scrollHeight)
      const progress = Math.min(1, Math.max(0, window.scrollY / range))
      thumb.style.height = `${height}px`
      thumb.style.transform = `translateY(${progress * (track - height)}px)`
      thumb.classList.add('is-scrolling')
      window.clearTimeout(hide)
      hide = window.setTimeout(() => thumb.classList.remove('is-scrolling'), 550)
    }
    window.addEventListener('scroll', update, { passive: true })
    return () => {
      window.removeEventListener('scroll', update)
      window.clearTimeout(hide)
    }
  }, [])
  return <div aria-hidden="true" className="scroll-indicator" ref={ref} />
}

/** Tells the server a browser is on the shop (for the admin's visitor chart): at most once every 30 minutes per tab. */
function VisitBeacon() {
  const { pathname } = useLocation()
  useEffect(() => {
    try {
      const last = Number(sessionStorage.getItem('im-visit') || 0)
      if (Date.now() - last < 30 * 60_000) return
      sessionStorage.setItem('im-visit', String(Date.now()))
    } catch {
      /* storage blocked: send anyway, the server counts a browser once per hour */
    }
    fetch('/api/visit', { method: 'POST', keepalive: true }).catch(() => undefined)
  }, [pathname])
  return null
}

const POSITIONS = 'im-scroll'
function readPositions(): Map<string, number> {
  try {
    const saved = new Map<string, number>(JSON.parse(sessionStorage.getItem(POSITIONS) ?? '[]'))
    // An address opened afresh (typed, or a link from outside) starts at the top; only a reload or Back returns.
    const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
    if (entry?.type === 'navigate') for (const slot of saved.keys()) if (slot.startsWith('default ')) saved.delete(slot)
    return saved
  } catch {
    return new Map()
  }
}

/** A new page opens at the top; Back, Forward, a reload and coming back from Chats or Wallet return to where the shopper was. */
function ScrollPosition() {
  const { pathname, search, hash, key } = useLocation()
  const inShop = sectionOf(pathname) === 'shop'
  // Every directly opened page has the key "default", so the path tells them apart.
  const slot = key + ' ' + pathname
  const how = useNavigationType()
  /** The shop page shown last, and whether Chats or Wallet is open over it. */
  const last = useRef({ slot, pathname, search, away: !inShop })
  const [positions] = useState(readPositions)

  useEffect(() => {
    window.history.scrollRestoration = 'manual'
    // Chats and Wallet scroll inside themselves, so only the shop's places are kept.
    const note = (e: Event) => {
      if (isPageScroll(e) && !last.current.away) positions.set(last.current.slot, pageScroller().scrollTop)
    }
    const save = () => {
      try {
        sessionStorage.setItem(POSITIONS, JSON.stringify([...positions].slice(-50)))
      } catch {
        /* storage blocked: a reload opens at the top */
      }
    }
    // capture: a scroll inside the page does not bubble up here
    window.addEventListener('scroll', note, { passive: true, capture: true })
    window.addEventListener('pagehide', save)
    return () => {
      window.removeEventListener('scroll', note, { capture: true })
      window.removeEventListener('pagehide', save)
    }
  }, [positions])

  useLayoutEffect(() => {
    const before = last.current
    if (!inShop) {
      last.current = { ...before, away: true }
      return
    }
    last.current = { slot, pathname, search, away: false }
    const samePage = pathname === before.pathname
    if (!samePage && !before.away && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // On a phone a page comes in from the right and going back brings the earlier one from the left.
      const phone = inApp || window.matchMedia('(max-width: 760px)').matches
      const from = phone ? (how === 'POP' ? '-28px 0' : '40px 0') : '0 10px'
      // From one page of the Seller Center to another its menu stays still; only the part beside it changes.
      const inStore = [pathname, before.pathname].every((p) => /^\/sell(\/|$)/.test(p))
      const moving = (inStore && document.querySelector('.scenter__main')) || document.querySelector('main')
      moving?.animate([{ opacity: 0, translate: from }, { opacity: 1, translate: '0 0' }], {
        duration: phone ? 300 : 260,
        easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
      })
    }
    const resumed = before.away && samePage && search === before.search
    if (how !== 'POP' && !resumed) {
      if (!samePage || before.away) scrollPage(0)
      return
    }
    if (hash) return // the browser goes to the anchor itself
    const y = positions.get(how === 'POP' ? slot : before.slot) ?? 0
    scrollPage(y)
    // The page may still be loading and too short: keep trying for a moment, unless the shopper scrolls.
    let frame = 0
    const until = performance.now() + 2000
    const stop = () => cancelAnimationFrame(frame)
    const again = () => {
      if (performance.now() > until) return
      // Content arriving above can still push the page after it first lands.
      if (Math.abs(pageScroller().scrollTop - y) >= 2) scrollPage(y)
      frame = requestAnimationFrame(again)
    }
    frame = requestAnimationFrame(again)
    const gestures = ['wheel', 'touchstart', 'pointerdown', 'keydown']
    gestures.forEach((g) => window.addEventListener(g, stop, { passive: true }))
    return () => {
      stop()
      gestures.forEach((g) => window.removeEventListener(g, stop))
    }
  }, [key])
  return null
}

/** Buy & Sell: the category bar and every page of the shop. */
function Shop() {
  const { pathname, search } = useLocation()
  return (
    <>
      {headedFor(pathname, search) === 'shop' && !(inApp && hasAppBar(pathname)) && <CategoryNav />}
      <ShopLayout>
        {pathname !== '/' && !inApp && <BackRow />}
        <Suspense fallback={<main id="main" className="container"><Loading /></main>}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/c/:category" element={<Listing mode="category" />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/u/:username" element={<UserPage />} />
            <Route path="/deals" element={<Listing mode="deals" />} />
            <Route path="/categories" element={<Categories />} />
            <Route path="/popular" element={<Listing mode="popular" />} />
            <Route
              path="/following"
              element={
                <RequireUser>
                  <Listing mode="following" />
                </RequireUser>
              }
            />
            <Route path="/p/:slug" element={<ProductPage />} />
            <Route path="/buy/:variant" element={<Checkout />} />
            <Route path="/login" element={<Auth mode="login" />} />
            <Route path="/guest/:code" element={<GuestLink />} />
            <Route path="/register" element={<Auth mode="register" />} />
            <Route
              path="/verify"
              element={
                <RequireUser>
                  <Verify />
                </RequireUser>
              }
            />
            <Route
              path="/profile"
              element={
                <RequireUser>
                  <Profile />
                </RequireUser>
              }
            />
            <Route
              path="/profile/feedback"
              element={
                <RequireUser>
                  <ProfileFeedback />
                </RequireUser>
              }
            />
            <Route
              path="/profile/details"
              element={
                <RequireUser>
                  <ProfileDetails />
                </RequireUser>
              }
            />
            <Route
              path="/profile/wallet"
              element={
                <RequireUser>
                  <ProfileWallet />
                </RequireUser>
              }
            />
            <Route
              path="/profile/privacy"
              element={
                <RequireUser>
                  <ProfilePrivacy />
                </RequireUser>
              }
            />
            <Route
              path="/profile/appearance"
              element={
                <RequireUser>
                  <ProfileAppearance />
                </RequireUser>
              }
            />
            <Route
              path="/profile/security/:part?"
              element={
                <RequireUser>
                  <Security />
                </RequireUser>
              }
            />
            <Route
              path="/account"
              element={
                <RequireUser guest>
                  <AccountPage />
                </RequireUser>
              }
            />
            <Route
              path="/orders/:code"
              element={
                <RequireUser guest>
                  <OrderPage />
                </RequireUser>
              }
            />
            <Route
              path="/wishlist"
              element={
                <RequireUser guest>
                  <WishlistPage />
                </RequireUser>
              }
            />
            <Route
              path="/sell"
              element={
                <RequireUser>
                  <SellHome />
                </RequireUser>
              }
            />
            <Route
              path="/sell/products"
              element={
                <RequireUser>
                  <SellProducts />
                </RequireUser>
              }
            />
            <Route
              path="/sell/products/new"
              element={
                <RequireUser>
                  <ProductEditor key="new" />
                </RequireUser>
              }
            />
            <Route
              path="/sell/products/:id"
              element={
                <RequireUser>
                  <ProductEditor />
                </RequireUser>
              }
            />
            <Route
              path="/sell/orders"
              element={
                <RequireUser>
                  <SellOrders />
                </RequireUser>
              }
            />
            <Route
              path="/sell/chat"
              element={
                <RequireUser>
                  <SellChat />
                </RequireUser>
              }
            />
            <Route
              path="/sell/categories"
              element={
                <RequireUser>
                  <SellCategories />
                </RequireUser>
              }
            />
            <Route
              path="/sell/profile"
              element={
                <RequireUser>
                  <SellProfile />
                </RequireUser>
              }
            />
            <Route path="/store/:slug" element={<StorePage />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </ShopLayout>
    </>
  )
}

export default function App({ AdminApp }: { AdminApp: React.ComponentType }) {
  const { t } = useLocale()
  const { me, refreshMe } = useStore()
  const location = useLocation()
  const { pathname } = location
  const admin = /^\/admin(\/|$)/.test(pathname)
  // the address chats had before
  const oldChat = /^\/chat\/*$/.test(pathname)
  const asked = sectionOf(pathname)
  const headed = headedFor(pathname, location.search)
  // The Android app shows Chats and Wallet itself, so there this page stays the shop.
  const section = inApp ? 'shop' : asked
  useTrail()
  const bar = inApp && !admin && asked === 'shop' && hasAppBar(pathname)
  useLayoutEffect(() => void document.documentElement.classList.toggle('is-inner', bar), [bar])
  const refreshAccount = useCallback(() => void refreshMe(), [refreshMe])
  useUnreadFeed(admin || inApp ? undefined : me?.user?.id, signedOutElsewhere, refreshAccount)
  useEffect(() => onSignedOut(() => void refreshMe()), [refreshMe])

  // The shop stays as it was left, page and all, while Chats or Wallet is open; Chats goes on behind the other two, and Wallet waits there.
  const [shop, setShop] = useState(asked === section ? location : { ...location, pathname: '/', search: '', hash: '' })
  const [parts, setParts] = useState({ shop: false, chats: false, wallet: false })
  if (!admin && !oldChat) {
    if (asked === 'shop' && shop !== location) setShop(location)
    if (!parts[section]) setParts({ ...parts, [section]: true })
  }

  // The admin panel is a separate app: its own sign-in, layout and session.
  if (admin)
    return (
      <>
        <Routes>
          <Route
            path="/admin/*"
            element={
              <Suspense fallback={<Loading />}>
                <AdminApp />
              </Suspense>
            }
          />
        </Routes>
        <Toasts />
      </>
    )

  if (oldChat) {
    const to = new URLSearchParams(location.search).get('dm')
    return <Navigate to={to ? '/chats?to=' + encodeURIComponent(to) : '/chats'} replace />
  }

  return (
    <>
      <a
        href={section === 'shop' ? '#main' : '#stage'}
        className="skip"
        onClick={(e) => {
          if (section === 'shop') return
          e.preventDefault()
          document.getElementById('stage')?.focus()
        }}
      >
        {t('Skip to content', 'सीधे सामग्री पर जाएँ', '跳至正文')}
      </a>
      <ScrollPosition />
      <VisitBeacon />
      {inApp && <AppHost />}
      <AdminTools />
      <ScrollIndicator />
      {/* The header stays; what is under it is one of the three parts. */}
      {bar ? <AppBar /> : <Header section={section === 'shop' && asked === 'shop' ? headed : section} signingIn={asked === 'shop' && headed !== 'shop'} />}
      <Connection />
      {section === 'shop' && <ShopRefresh />}
      {parts.shop && (
        <Activity mode={section === 'shop' ? 'visible' : 'hidden'}>
          <Routes location={shop}>
            <Route path="*" element={<Shop />} />
          </Routes>
        </Activity>
      )}
      {parts.chats && <Stage guest load={loadChats} label={t('Chats', 'चैट', '聊天')} shown={section === 'chats'} />}
      {parts.wallet && (
        <Activity mode={section === 'wallet' ? 'visible' : 'hidden'}>
          <Stage load={loadWallet} label={t('Wallet', 'वॉलेट', '钱包')} shown={section === 'wallet'} />
        </Activity>
      )}
      <SupportChat />
      <Toasts />
    </>
  )
}
