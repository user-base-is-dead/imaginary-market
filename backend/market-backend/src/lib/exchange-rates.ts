import { z } from 'zod'

// All catalog and order values stay in INR. A snapshot quotes INR for one unit
// of each display currency so the UI can convert in either direction.
const positive = z.number().finite().positive()
const coinbaseRate = z.string().transform(Number).pipe(positive)
const coinbase = z.object({
  data: z.object({
    currency: z.literal('USD'),
    rates: z.object({ INR: coinbaseRate, CNY: coinbaseRate.optional(), USDT: coinbaseRate }),
  }),
})
const gecko = z.object({
  tether: z.object({ usd: positive, cny: positive.optional(), inr: positive, last_updated_at: positive }),
})

export interface Quote {
  inrPerUnit: { INR: 1; USD: number; USDT: number; CNY?: number }
  asOf: number
  source: 'Coinbase' | 'CoinGecko'
}

async function request(url: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(3500), headers: { accept: 'application/json' } })
  if (!res.ok) throw new Error(`Rate provider returned ${res.status}`)
  return res.json()
}

export async function fetchQuote(): Promise<Quote> {
  try {
    const result = await request('https://api.coinbase.com/v2/exchange-rates?currency=USD')
    const { INR, USDT, CNY } = coinbase.parse(result).data.rates
    return {
      inrPerUnit: { INR: 1, USD: INR, ...(CNY && { CNY: INR / CNY }), USDT: positive.parse(INR / USDT) },
      source: 'Coinbase',
      asOf: Date.now(),
    }
  } catch {
    // CoinGecko quotes both fiat currencies against the same unit of Tether.
    const result = await request('https://api.coingecko.com/api/v3/simple/price?ids=tether&vs_currencies=inr,usd,cny&include_last_updated_at=true')
    const { inr, usd, cny, last_updated_at } = gecko.parse(result).tether
    const asOf = last_updated_at * 1000
    if (asOf < Date.now() - 120_000 || asOf > Date.now() + 60_000) throw new Error('Outdated quote')
    return {
      inrPerUnit: { INR: 1, USD: positive.parse(inr / usd), USDT: inr, ...(cny && { CNY: inr / cny }) },
      source: 'CoinGecko',
      asOf,
    }
  }
}

// Many shoppers can refresh at once. Coalesce requests and back off on outages.
export function createRateCache(load = fetchQuote, now = Date.now) {
  let last: Quote | undefined
  let retryAt = 0
  let failed = false
  let pending: Promise<void> | undefined
  return async () => {
    if (now() >= retryAt) {
      pending ??= load().then((quote) => {
        last = quote
        failed = false
        retryAt = now() + 5_000
      }).catch(() => {
        failed = true
        retryAt = now() + 10_000
      }).finally(() => { pending = undefined })
      await pending
    }
    if (!last || now() - last.asOf >= 15 * 60_000) return null
    return { ...last, stale: failed || now() - last.asOf > 120_000 }
  }
}

// A single producer per API process. Idle servers make no provider requests.
type Snapshot = Awaited<ReturnType<ReturnType<typeof createRateCache>>> | { paused: true; message: string }
export function createRateFeed(read: () => Promise<Snapshot>) {
  const listeners = new Set<(data: string) => void>()
  let timer: NodeJS.Timeout | undefined
  let generation = 0
  let running = false
  let latest: Awaited<ReturnType<typeof read>> = null

  async function publish() {
    if (!listeners.size) {
      running = false
      return
    }
    const version = generation
    const result = await read().catch(() => null)
    if (generation !== version) return
    latest = result
    const data = JSON.stringify(latest)
    for (const send of listeners) send(data)
    timer = setTimeout(publish, 5_000).unref()
  }

  function refresh() {
    generation++
    clearTimeout(timer)
    latest = null
    running = true
    void publish()
  }

  function subscribe(send: (data: string) => void) {
    listeners.add(send)
    if (latest && ('paused' in latest || Date.now() - latest.asOf < 5_000)) send(JSON.stringify(latest))
    if (!running) {
      running = true
      void publish()
    }
    return () => {
      listeners.delete(send)
      if (!listeners.size) refresh()
    }
  }
  return { subscribe, refresh }
}
