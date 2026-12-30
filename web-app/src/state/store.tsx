import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { ApiError, auth, cartApi, securityApi, wishlistApi } from '../api'
import type { CartLine, Me } from '../api/types'
import { ask, askEither } from '../components/confirm'
import { useReconnects } from '../lib/connection'
import { tellApp } from '../lib/host'
import { goodbye, leave, ME_CHANGED, SESSION_CHANGED, stay, STORE_CHANGED } from '../lib/leaving'
import { storeChatPath, takeStoreNews } from '../lib/storeNews'
import { useLocale } from './locale'

export interface Toast {
  id: number
  title: string
  body?: string
  tone?: 'default' | 'success' | 'error'
  /** One thing to do about it, such as Undo. */
  action?: { label: string; run: () => void }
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
  /** Saves or unsaves a product. Offers sign-in to someone signed out and returns null. */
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

function saveGuestCart(lines: CartLine[]) {
  try {
    localStorage.setItem(GUEST_CART, JSON.stringify(lines))
  } catch {
    /* storage blocked or full: keep cart in memory for this session */
  }
}

function clearGuestCart() {
  try {
    localStorage.removeItem(GUEST_CART)
  } catch {
    /* storage blocked */
  }
}

const same = (l: CartLine, variantId: string, playerId: string) => l.variantId === variantId && l.playerId === playerId

function mergeLines(a: CartLine[], b: CartLine[]) {
  const out = a.map((l) => ({ ...l }))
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
  /** the cart as the server has it, as text: only a cart that differs is sent */
  const held = useRef('')
  /** put in the cart before the account's own cart had arrived */
  const early = useRef<CartLine[]>([])
  const turn = useRef(0)
  const wishing = useRef(0)
  const known = useRef<string | undefined>(undefined)
  known.current = me?.user?.id
  const buyingAsGuest = useRef(false)
  buyingAsGuest.current = Boolean(me?.user?.guest)
  const guest = useRef(false)
  guest.current = me?.user === null
  const here = useRef(cart)
  here.current = cart

  const dismissToast = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), [])
  const toast = useCallback(
    (t: Omit<Toast, 'id'>) => {
      const id = ++seq.current
      setToasts((ts) => [...ts.slice(-2), { ...t, id }])
      window.setTimeout(() => dismissToast(id), t.tone === 'error' || t.action ? 6000 : 3600)
    },
    [dismissToast],
  )

  /** Called after sign-in or sign-up: folds the guest cart into the account's cart. */
  const setMe = useCallback(
    (next: Me) => {
      setMeState(next)
      // The same person with a new name or photo: their cart stays as it is here.
      if (synced.current && next.user && next.user.id === known.current) return
      const mine = ++turn.current
      // A guest who signs in brings their cart along.
      if (synced.current && buyingAsGuest.current && next.user) early.current.push(...here.current)
      synced.current = false
      if (!next.user) {
        early.current = []
        // Signed out: the account's cart is the account's, not this browser's.
        if (known.current) {
          setCart([])
          setWishlist([])
        }
        return
      }
      Promise.all([cartApi.get(), wishlistApi.get()])
        .then(async ([server, wish]) => {
          if (mine !== turn.current) return
          const extra = [...loadGuestCart(), ...early.current]
          early.current = []
          clearGuestCart()
          // If the guest lines can't be saved, keep the account's own cart rather than failing.
          const saved = extra.length ? await cartApi.put(mergeLines(server.lines, extra)).then((r) => r.lines, () => server.lines) : server.lines
          if (mine !== turn.current) return
          held.current = JSON.stringify(saved)
          setCart(early.current.length ? mergeLines(saved, early.current) : saved)
          early.current = []
          setWishlist(wish.ids)
          synced.current = true
        })
        .catch(() => mine === turn.current && toast({ title: 'Couldn’t load your cart', body: 'It will load when the connection is back.', tone: 'error' }))
    },
    [toast],
  )

  /** The cart and the wishlist may have changed on another device. What isn't saved yet here comes first. */
  const pullCart = useCallback(async () => {
    const before = held.current
    const mine = turn.current
    if (!synced.current || JSON.stringify(here.current) !== before) return
    try {
      const [server, wish] = await Promise.all([cartApi.get(), wishlistApi.get()])
      if (mine !== turn.current || !synced.current) return
      if (!wishing.current) setWishlist(wish.ids)
      const text = JSON.stringify(server.lines)
      if (text === before || held.current !== before || JSON.stringify(here.current) !== before) return
      held.current = text
      setCart(server.lines)
    } catch {
      /* what is here stays; it is asked for again later */
    }
  }, [])

  const refreshMe = useCallback(async () => {
    try {
      const next = await auth.me()
      const again = synced.current && next.user?.id === known.current
      setMe(next)
      if (again) void pullCart()
      window.dispatchEvent(new Event(ME_CHANGED))
    } catch (e) {
      // No answer is not "signed out": keep what we know, and ask again once the server is back.
      // Nor is a server that is in trouble, once we know who this is.
      const status = e instanceof ApiError ? e.status : 0
      if (status === 0 || (known.current && status !== 401)) return
      setMe({ user: null, store: null })
    }
  }, [setMe, pullCart])

  const reconnects = useReconnects()
  useEffect(() => {
    if (me === undefined) void refreshMe()
    // the account is known, but its cart never arrived
    else if (me.user && !synced.current) setMe(me)
    else if (me.user) void refreshMe()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reconnects])
  useEffect(() => {
    const back = () => {
      // The live feed rests while the page is hidden, so what it missed is asked for here.
      if (document.visibilityState === 'visible' && known.current) void refreshMe()
    }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [refreshMe])

  useEffect(() => {
    const onStore = () => void refreshMe()
    window.addEventListener(STORE_CHANGED, onStore)
    return () => window.removeEventListener(STORE_CHANGED, onStore)
  }, [refreshMe])

  const stores = me?.stores
  useEffect(() => {
    if (!stores?.length) return
    for (const { kind, store, text } of takeStoreNews(stores)) {
      const name = store.name
      const path = kind === 'message' ? storeChatPath(store) : '/sell?store=' + store.id
      const title = {
        question: t(`Question about ${name}`, `${name} के बारे में सवाल`, `关于 ${name} 的提问`),
        message: t(`Message about ${name}`, `${name} के बारे में संदेश`, `关于 ${name} 的消息`),
        approved: t(`${name} is open`, `${name} खुल गया है`, `${name} 已开放`),
        rejected: t(`${name} was turned down`, `${name} का आवेदन अस्वीकृत हुआ`, `${name} 未通过审核`),
        suspended: t(`${name} was suspended`, `${name} रोक दिया गया है`, `${name} 已被停用`),
      }[kind]
      toast({
        title,
        body: text || undefined,
        tone: kind === 'approved' ? 'success' : kind === 'question' || kind === 'message' ? 'default' : 'error',
        action: {
          label: kind === 'question' ? t('Reply', 'जवाब दें', '去回复') : t('Open', 'खोलें', '打开'),
          run: () => void navigate(path),
        },
      })
      tellApp({ event: 'storeAlert', title, body: text || t('Open your store to see it.', 'देखने के लिए अपना स्टोर खोलें।', '打开你的店铺查看。'), storeId: store.id, path })
    }
  }, [stores, t, toast, navigate])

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
    if (account === undefined) return
    if (!signedIn) {
      saveGuestCart(cart)
      return
    }
    const text = JSON.stringify(cart)
    if (!synced.current || text === held.current) return
    const t = window.setTimeout(() => {
      held.current = text
      cartApi.put(cart).catch(() => {
        if (held.current === text) held.current = ''
        toast({ title: 'Your cart didn’t save', body: 'We’ll save it when the connection is back.', tone: 'error' })
      })
    }, 400)
    return () => window.clearTimeout(t)
  }, [cart, signedIn, account, toast, reconnects])

  const asGuest = Boolean(me?.user?.guest)
  const signOut = useCallback(async () => {
    const answer = asGuest
      ? await ask({
          title: t('Leave your guest orders?', 'गेस्ट ऑर्डर से बाहर निकलें?', '退出访客订单？'),
          body: t('To see them again, open the link we emailed you when you ordered.', 'इन्हें फिर देखने के लिए वह लिंक खोलें जो ऑर्डर करते समय आपको ईमेल किया था।', '想再次查看，请打开下单时发送到你邮箱的链接。'),
          confirm: t('Leave', 'बाहर निकलें', '退出'),
          cancel: t('Cancel', 'रद्द करें', '取消'),
        })
      : await askEither({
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
  }, [t, toast, asGuest])

  const addToCart = useCallback<Store['addToCart']>(({ variantId, qty = 1, playerId = '' }) => {
    if (!synced.current && !guest.current) early.current.push({ variantId, qty, playerId })
    setCart((c) => mergeLines(c, [{ variantId, qty, playerId }]))
  }, [])

  const setQty = useCallback((variantId: string, playerId: string, qty: number) => {
    setCart((c) => c.map((l) => (same(l, variantId, playerId) ? { ...l, qty: Math.max(1, Math.min(MAX_QTY, qty)) } : l)))
  }, [])

  const removeLine = useCallback((variantId: string, playerId: string) => setCart((c) => c.filter((l) => !same(l, variantId, playerId))), [])
  const clearCart = useCallback(() => {
    clearGuestCart()
    setCart([])
  }, [])

  const toggleWish = useCallback(
    async (id: string) => {
      if (!signedIn) {
        toast({
          title: t('Sign in to save products', 'प्रोडक्ट सेव करने के लिए साइन इन करें', '登录后可收藏商品'),
          action: { label: t('Sign in', 'साइन इन', '登录'), run: () => void navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`) },
        })
        return null
      }
      const on = !wishlist.includes(id)
      wishing.current++
      setWishlist((w) => (on ? [...w, id] : w.filter((x) => x !== id)))
      try {
        await (on ? wishlistApi.add(id) : wishlistApi.remove(id))
      } catch {
        setWishlist((w) => (on ? w.filter((x) => x !== id) : [...w, id]))
        toast({ title: 'Couldn’t update your wishlist', tone: 'error' })
        return !on
      } finally {
        wishing.current--
      }
      return on
    },
    [signedIn, wishlist, navigate, location, toast, t],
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
