import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { ApiError, auth, securityApi, wishlistApi } from '../api'
import type { Me } from '../api/types'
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
  wishlist: string[]
  /** Saves or unsaves a product. Offers sign-in to someone signed out and returns null. */
  toggleWish: (productId: string) => Promise<boolean | null>
  toasts: Toast[]
  toast: (t: Omit<Toast, 'id'>) => void
  dismissToast: (id: number) => void
}

const Ctx = createContext<Store | null>(null)
export function StoreProvider({ children }: { children: ReactNode }) {
  const { t } = useLocale()
  const navigate = useNavigate()
  const location = useLocation()
  const [me, setMeState] = useState<Me | undefined>(undefined)
  const [wishlist, setWishlist] = useState<string[]>([])
  const [toasts, setToasts] = useState<Toast[]>([])
  const seq = useRef(0)
  /** the account's wishlist has arrived */
  const synced = useRef(false)
  const turn = useRef(0)
  const wishing = useRef(0)
  const known = useRef<string | undefined>(undefined)
  known.current = me?.user?.id
  const dismissToast = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), [])
  const toast = useCallback(
    (t: Omit<Toast, 'id'>) => {
      const id = ++seq.current
      setToasts((ts) => [...ts.slice(-2), { ...t, id }])
      window.setTimeout(() => dismissToast(id), t.tone === 'error' || t.action ? 6000 : 3600)
    },
    [dismissToast],
  )

  /** Called after sign-in or sign-up, and whenever the account was asked for again. */
  const setMe = useCallback((next: Me) => {
    setMeState(next)
    // The same person with a new name or photo: their wishlist stays as it is here.
    if (synced.current && next.user && next.user.id === known.current) return
    const mine = ++turn.current
    synced.current = false
    if (!next.user) {
      if (known.current) setWishlist([])
      return
    }
    wishlistApi.get().then(
      (wish) => {
        if (mine !== turn.current) return
        setWishlist(wish.ids)
        synced.current = true
      },
      () => undefined, // asked for again when the connection is back
    )
  }, [])

  /** The wishlist may have changed on another device. */
  const pullWishes = useCallback(async () => {
    const mine = turn.current
    try {
      const wish = await wishlistApi.get()
      if (mine === turn.current && synced.current && !wishing.current) setWishlist(wish.ids)
    } catch {
      /* what is here stays; it is asked for again later */
    }
  }, [])

  const refreshMe = useCallback(async () => {
    try {
      const next = await auth.me()
      const again = synced.current && next.user?.id === known.current
      setMe(next)
      if (again) void pullWishes()
      window.dispatchEvent(new Event(ME_CHANGED))
    } catch (e) {
      // No answer is not "signed out": keep what we know, and ask again once the server is back.
      // Nor is a server that is in trouble, once we know who this is.
      const status = e instanceof ApiError ? e.status : 0
      if (status === 0 || (known.current && status !== 401)) return
      setMe({ user: null, store: null })
    }
  }, [setMe, pullWishes])

  const reconnects = useReconnects()
  useEffect(() => {
    if (me === undefined) void refreshMe()
    // the account is known, but its wishlist never arrived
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
      wishlist,
      toggleWish,
      toasts,
      toast,
      dismissToast,
    }),
    [me, setMe, refreshMe, signOut, wishlist, toggleWish, toasts, toast, dismissToast],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore() {
  const s = useContext(Ctx)
  if (!s) throw new Error('useStore must be used inside <StoreProvider>')
  return s
}
