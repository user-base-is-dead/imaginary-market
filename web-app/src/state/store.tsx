import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { ApiError, auth, cartApi, securityApi, wishlistApi } from '../api'
import type { CartLine, Me } from '../api/types'
import { askEither } from '../components/confirm'
import { useReconnects } from '../lib/connection'
import { goodbye, leave, SESSION_CHANGED, stay } from '../lib/leaving'
import { useLocale } from './locale'

export interface Toast {
  id: number
  title: string
  body?: string
  tone?: 'default' | 'success' | 'error'
}

interface Store {
  /** undefined while the session is being checked */
  me: Me | undefined
  setMe: (me: Me) => void
  refreshMe: () => Promise<void>
  signOut: () => Promise<void>
  cart: CartLine[]
  cartCount: number
  addToCart: (line: { variantId: string; qty?: number; playerId?: string }) => void
  setQty: (variantId: string, playerId: string, qty: number) => void
  removeLine: (variantId: string, playerId: string) => void
  clearCart: () => void
  wishlist: string[]
  /** Saves or unsaves a product. Sends guests to sign in and returns null. */
  toggleWish: (productId: string) => Promise<boolean | null>
  toasts: Toast[]
  toast: (t: Omit<Toast, 'id'>) => void
  dismissToast: (id: number) => void
}

const Ctx = createContext<Store | null>(null)
const GUEST_CART = 'im.cart'
const MAX_QTY = 10

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * The cart a signed-out shopper keeps in this browser. Lines the server would refuse
 * (left over from older versions of the site, say) are dropped here, so they can't
 * break the merge at sign-in.
 */
function loadGuestCart(): CartLine[] {
  try {
    const raw = JSON.parse(localStorage.getItem(GUEST_CART) ?? '[]')
    return Array.isArray(raw)
      ? raw
          .filter((l) => typeof l?.variantId === 'string' && UUID.test(l.variantId) && Number.isInteger(l?.qty) && l.qty >= 1)
          .map((l) => ({ variantId: l.variantId, qty: Math.min(MAX_QTY, l.qty), playerId: String(l.playerId ?? '').trim().slice(0, 120) }))
      : []
  } catch {
    return []
  }
}

const same = (l: CartLine, variantId: string, playerId: string) => l.variantId === variantId && l.playerId === playerId

function mergeLines(a: CartLine[], b: CartLine[]) {
  const out = [...a]
  for (const l of b) {
    const hit = out.find((x) => same(x, l.variantId, l.playerId))
    if (hit) hit.qty = Math.min(MAX_QTY, hit.qty + l.qty)
    else out.push({ ...l })
  }
  return out
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const { t } = useLocale()
  const navigate = useNavigate()
  const location = useLocation()
  const [me, setMeState] = useState<Me | undefined>(undefined)
  const [cart, setCart] = useState<CartLine[]>(loadGuestCart)
  const [wishlist, setWishlist] = useState<string[]>([])
  const [toasts, setToasts] = useState<Toast[]>([])
  const seq = useRef(0)
  /** set once the server's copy of a signed-in cart has been loaded, so we never overwrite it with stale state */
  const synced = useRef(false)

  const dismissToast = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), [])
  const toast = useCallback(
    (t: Omit<Toast, 'id'>) => {
      const id = ++seq.current
      setToasts((ts) => [...ts.slice(-2), { ...t, id }])
      window.setTimeout(() => dismissToast(id), t.tone === 'error' ? 6000 : 3600)
    },
    [dismissToast],
  )

  /** Called after sign-in or sign-up: folds the guest cart into the account's cart. */
  const setMe = useCallback(
    (next: Me) => {
      setMeState(next)
      if (!next.user) return
      synced.current = false
      Promise.all([cartApi.get(), wishlistApi.get()])
        .then(async ([server, wish]) => {
          const guest = loadGuestCart()
          const merged = mergeLines(server.lines, guest)
          // If the guest lines can't be saved, keep the account's own cart rather than failing.
          const saved = guest.length ? await cartApi.put(merged).then((r) => r.lines, () => server.lines) : merged
          localStorage.removeItem(GUEST_CART)
          setCart(saved)
          setWishlist(wish.ids)
          synced.current = true
        })
        .catch(() => toast({ title: 'Couldn’t load your cart', body: 'It will load when the connection is back.', tone: 'error' }))
    },
    [toast],
  )

  const refreshMe = useCallback(async () => {
    try {
      setMe(await auth.me())
    } catch (e) {
      // No answer is not "signed out": keep what we know, and ask again once the server is back.
      if (e instanceof ApiError && e.status === 0) return
      setMeState({ user: null, store: null })
    }
  }, [setMe])

  const reconnects = useReconnects()
  useEffect(() => {
    if (me === undefined) void refreshMe()
    // the account is known, but its cart never arrived
    else if (me.user && !synced.current) setMe(me)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reconnects])

  const signedIn = Boolean(me?.user)

  // undefined: still being checked
  const account = me && (me.user?.id ?? null)
  const last = useRef(account)
  useEffect(() => {
    if (last.current !== undefined && last.current !== account) window.dispatchEvent(new Event(SESSION_CHANGED))
    last.current = account
  }, [account])

  // keep a copy: in the browser for guests, on the server for accounts
  useEffect(() => {
    if (me === undefined) return
    if (!signedIn) {
      localStorage.setItem(GUEST_CART, JSON.stringify(cart))
      return
    }
    if (!synced.current) return
    const t = window.setTimeout(() => {
      cartApi.put(cart).catch(() => toast({ title: 'Your cart didn’t save', body: 'We’ll save it when the connection is back.', tone: 'error' }))
    }, 400)
    return () => window.clearTimeout(t)
  }, [cart, signedIn, me, toast, reconnects])

  const signOut = useCallback(async () => {
    const answer = await askEither({
      title: t('Sign out?', 'साइन आउट करें?', '退出登录？'),
      body: t('You can sign out here only, or on every phone and computer at once.', 'सिर्फ़ यहाँ से, या हर फ़ोन और कंप्यूटर से एक साथ साइन आउट कर सकते हैं।', '可以只退出这台设备，也可以一次退出所有手机和电脑。'),
      confirm: t('Sign out of this device', 'इस डिवाइस से साइन आउट', '退出此设备'),
      other: t('Sign out of all devices', 'सभी डिवाइस से साइन आउट', '退出所有设备'),
      cancel: t('Cancel', 'रद्द करें', '取消'),
    })
    if (!answer) return
    leave()
    try {
      await (answer === 'other' ? securityApi.signOut({ scope: 'all' }) : auth.logout())
    } catch (e) {
      // "All devices" must never look done when it wasn't.
      if (answer === 'other') {
        stay()
        toast({ title: t('Couldn’t sign out', 'साइन आउट नहीं हुआ', '退出失败'), body: (e as Error).message, tone: 'error' })
        return
      }
    }
    goodbye()
  }, [t, toast])

  const addToCart = useCallback<Store['addToCart']>(({ variantId, qty = 1, playerId = '' }) => {
    setCart((c) => mergeLines(c, [{ variantId, qty, playerId }]))
  }, [])

  const setQty = useCallback((variantId: string, playerId: string, qty: number) => {
    setCart((c) => c.map((l) => (same(l, variantId, playerId) ? { ...l, qty: Math.max(1, Math.min(MAX_QTY, qty)) } : l)))
  }, [])

  const removeLine = useCallback((variantId: string, playerId: string) => setCart((c) => c.filter((l) => !same(l, variantId, playerId))), [])
  const clearCart = useCallback(() => setCart([]), [])

  const toggleWish = useCallback(
    async (id: string) => {
      if (!signedIn) {
        navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`)
        return null
      }
      const on = !wishlist.includes(id)
      setWishlist((w) => (on ? [...w, id] : w.filter((x) => x !== id)))
      try {
        await (on ? wishlistApi.add(id) : wishlistApi.remove(id))
      } catch {
        setWishlist((w) => (on ? w.filter((x) => x !== id) : [...w, id]))
        toast({ title: 'Couldn’t update your wishlist', tone: 'error' })
        return !on
      }
      return on
    },
    [signedIn, wishlist, navigate, location, toast],
  )

  const value = useMemo<Store>(
    () => ({
      me,
      setMe,
      refreshMe,
      signOut,
      cart,
      cartCount: cart.reduce((n, l) => n + l.qty, 0),
      addToCart,
      setQty,
      removeLine,
      clearCart,
      wishlist,
      toggleWish,
      toasts,
      toast,
      dismissToast,
    }),
    [me, setMe, refreshMe, signOut, cart, addToCart, setQty, removeLine, clearCart, wishlist, toggleWish, toasts, toast, dismissToast],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore() {
  const s = useContext(Ctx)
  if (!s) throw new Error('useStore must be used inside <StoreProvider>')
  return s
}
