import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { siteChanged } from '../lib/connection'
import type { CategoryId, ExchangeRates } from '../api/types'
import { localizedCategory } from '../lib/categories'
import { setSupportStatus } from '../lib/support'
import { DEVICES_CHANGED, SESSION_CHANGED, STORE_CHANGED, signedOutElsewhere } from '../lib/leaving'
import { zone, zoneMark } from '../lib/zone'

export const languages = { 'en-US': 'English (US)', 'hi-IN': 'हिन्दी', 'zh-CN': '简体中文' } as const
export const currencies = ['INR', 'USD', 'USDT'] as const
/** The font in styles/coins.css draws these as the currency's coin. The dollar is the wide one, so a "$" somebody types stays as it is. */
export const symbols = { INR: '₹', USD: '＄', USDT: '₮' } as const
export type Language = keyof typeof languages
export type Currency = typeof currencies[number]
export type Translate = (en: string, hi: string, zh: string) => string

const translate: Record<Language, Translate> = {
  'en-US': (en) => en,
  'hi-IN': (_, hi) => hi,
  'zh-CN': (_, __, zh) => zh,
}

const PREFS = 'im.preferences'
const QUOTE = 'im.exchangeRates'
const MAX_AGE = 15 * 60_000
type Preferences = { language: Language; currency: Currency }

function preferences(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS) ?? 'null')
    if (saved && Object.hasOwn(languages, saved.language) && currencies.includes(saved.currency)) return saved
  } catch { /* Private browsing may disallow storage. */ }
  return { language: 'en-US', currency: 'USDT' }
}

function validQuote(q: ExchangeRates | null): q is ExchangeRates {
  if (!q || !Number.isFinite(q.asOf) || q.asOf > Date.now() + 60_000 || Date.now() - q.asOf >= MAX_AGE) return false
  return (q.source === 'Coinbase' || q.source === 'CoinGecko') && q.inrPerUnit?.INR === 1 &&
    currencies.every((c) => Number.isFinite(q.inrPerUnit[c]) && q.inrPerUnit[c] > 0)
}

function cachedQuote() {
  try {
    const saved = JSON.parse(localStorage.getItem(QUOTE) ?? 'null')
    if (validQuote(saved)) return { ...saved, stale: true }
  } catch { /* Refresh from the server. */ }
  return null
}

function safeParse<T = unknown>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

function useRates() {
  const [rates, setRates] = useState<ExchangeRates | null>(cachedQuote)
  const [pause, setPause] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let source: EventSource | undefined
    let watchdog: number
    const stale = () => {
      setLoading(false)
      setRates((old) => validQuote(old) ? { ...old, stale: true } : null)
    }
    function connect() {
      source?.close()
      window.clearTimeout(watchdog)
      if (document.hidden) return
      setRates((old) => validQuote(old) ? old : null)
      const feed = new EventSource('/api/exchange-rates/stream')
      source = feed
      function watch() {
        window.clearTimeout(watchdog)
        watchdog = window.setTimeout(() => {
          stale()
          connect()
        }, 20_000)
      }
      watch()
      // The same stream says when support goes online or offline.
      feed.addEventListener('support', (e) => {
        const parsed = safeParse<Parameters<typeof setSupportStatus>[0]>((e as MessageEvent<string>).data)
        if (parsed) setSupportStatus(parsed)
      })
      // ... and when a device signed in or out, this one included.
      feed.addEventListener('session', (e) => {
        const parsed = safeParse<{ ok?: boolean }>((e as MessageEvent<string>).data)
        if (!parsed) return
        if (parsed.ok) window.dispatchEvent(new Event(DEVICES_CHANGED))
        else signedOutElsewhere()
      })
      // ... and when my store got a question or a decision.
      feed.addEventListener('store', () => window.dispatchEvent(new Event(STORE_CHANGED)))
      // ... and when anything in the shop changed: the open page asks again for what it shows.
      feed.addEventListener('changed', (e) => {
        const parsed = safeParse<{ at?: string; spread?: number }>((e as MessageEvent<string>).data)
        if (parsed?.at) siteChanged(parsed.at, parsed.spread ?? 0)
      })
      feed.onerror = stale // EventSource retries automatically.
      feed.onmessage = ({ data }) => {
        watch()
        const result = safeParse<ExchangeRates & { paused?: boolean; message?: string }>(data)
        if (!result) return stale()
        if (result.paused === true) {
          setPause(result.message || '')
          setRates(null)
          setLoading(false)
          try { localStorage.removeItem(QUOTE) } catch { /* Session only. */ }
          return
        }
        setPause(null)
        if (!validQuote(result)) return stale()
        setRates(result)
        setLoading(false)
        try { localStorage.setItem(QUOTE, data) } catch { /* Session only. */ }
      }
    }
    const start = window.setTimeout(connect, 0)
    document.addEventListener('visibilitychange', connect)
    window.addEventListener('online', connect)
    window.addEventListener(SESSION_CHANGED, connect)
    return () => {
      window.removeEventListener(SESSION_CHANGED, connect)
      window.clearTimeout(start)
      window.clearTimeout(watchdog)
      source?.close()
      document.removeEventListener('visibilitychange', connect)
      window.removeEventListener('online', connect)
    }
  }, [])
  return { rates, loading, pause }
}

function usePreferences(rates: ExchangeRates | null) {
  const [prefs, setPrefs] = useState(preferences)
  const { language, currency: preferredCurrency } = prefs
  // With no usable quote, all amounts and filters stay explicitly in INR.
  const currency = rates ? preferredCurrency : 'INR'
  const perUnit = rates?.inrPerUnit[currency] ?? 1
  const t = translate[language]
  const category = useCallback((id: CategoryId) => localizedCategory(id, language), [language])
  const date = useCallback((value: string | number | Date, options: Intl.DateTimeFormatOptions = {}) => {
    const text = new Intl.DateTimeFormat(language, { ...options, timeZone: zone }).format(new Date(value))
    return options.hour || options.minute || options.timeStyle ? text + zoneMark : text
  }, [language])
  const toDisplay = useCallback((n: number) => n / perUnit, [perUnit])
  const toINR = useCallback((n: number) => n * perUnit, [perUnit])
  const money = useMemo(() => {
    // The browser knows no USDT, so it is written like dollars.
    const usdt = currency === 'USDT'
    const format = new Intl.NumberFormat(language, {
      style: 'currency',
      currency: usdt ? 'USD' : currency,
      currencyDisplay: 'narrowSymbol',
      minimumFractionDigits: currency === 'INR' ? 0 : 2,
      maximumFractionDigits: usdt ? 4 : currency === 'INR' ? 0 : 2,
    })
    return (n: number) => format.format(toDisplay(n)).replace('$', symbols[currency])
  }, [language, currency, toDisplay])

  /** For cards: whole cents, rounded up so that it never promises less than the exact price on the product's page. */
  const moneyShort = useCallback((n: number) => {
    const shown = toDisplay(n)
    return currency === 'USDT' && shown >= 1 ? money(toINR(Math.ceil(shown * 100 - 1e-6) / 100)) : money(n)
  }, [currency, money, toDisplay, toINR])

  const save = useCallback((language: Language, currency: Currency) => {
    setPrefs({ language, currency })
    try { localStorage.setItem(PREFS, JSON.stringify({ language, currency })) } catch { /* Session only. */ }
  }, [])

  useEffect(() => {
    document.documentElement.lang = language
    if (language === 'zh-CN') void import('@fontsource-variable/noto-sans-sc/index.css').catch(() => undefined)
  }, [language])
  useEffect(() => {
    const sync = (e: StorageEvent) => {
      if (e.key === PREFS || e.key === null) setPrefs(preferences())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  // Timestamp-only updates should reach the converter without repainting the catalog.
  return useMemo(() => ({ language, currency, preferredCurrency, t, money, moneyShort, date, category, toDisplay, toINR, save }),
    [language, currency, preferredCurrency, t, money, moneyShort, date, category, toDisplay, toINR, save])
}

const FeedContext = createContext<ReturnType<typeof useRates>>({ rates: null, loading: true, pause: null })
export const useRateFeed = () => useContext(FeedContext)

const LocaleContext = createContext<ReturnType<typeof usePreferences> | null>(null)
export function LocaleProvider({ children }: { children: ReactNode }) {
  const feed = useRates()
  const value = usePreferences(feed.rates)
  return <FeedContext.Provider value={feed}><LocaleContext.Provider value={value}>{children}</LocaleContext.Provider></FeedContext.Provider>
}

export function useLocale() {
  const value = useContext(LocaleContext)
  if (!value) throw new Error('Missing LocaleProvider')
  return value
}
