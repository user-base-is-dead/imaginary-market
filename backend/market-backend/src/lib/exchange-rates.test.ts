import assert from 'node:assert/strict'
import test from 'node:test'
import { createRateCache, createRateFeed, fetchQuote } from './exchange-rates.js'

test('uses separate fiat and token prices', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    data: { currency: 'USD', rates: { INR: '90', USDT: '1.125', CNY:'7.5' } },
  }))
  assert.deepEqual((await fetchQuote()).inrPerUnit, { INR: 1, USD: 90, USDT: 80, CNY:12 })
})

test('falls back on invalid prices and rejects outdated backup quotes', async (t) => {
  let timestamp = Math.floor(Date.now() / 1000)
  t.mock.method(globalThis, 'fetch', async (url: string) => Response.json(url.includes('coinbase')
    ? { data: { currency: 'USD', rates: { INR: '90', USDT: '0' } } }
    : { tether: { usd: 1.125, inr: 90, last_updated_at: timestamp } }))
  assert.deepEqual((await fetchQuote()).inrPerUnit, { INR: 1, USD: 80, USDT: 90 })
  timestamp -= 180
  await assert.rejects(fetchQuote(), /Outdated quote/)
})

test('shares requests, marks cached data on failure, then expires it', async () => {
  let time = 0
  let calls = 0
  const read = createRateCache(async () => {
    if (++calls > 1) throw new Error('offline')
    return { source: 'Coinbase', asOf: time, inrPerUnit: { INR: 1, USD: 80, USDT: 81 } }
  }, () => time)
  const results = await Promise.all([read(), read(), read()])
  assert.equal(calls, 1)
  assert.ok(results.every((r) => r?.stale === false))
  time = 25_000
  assert.equal((await read())?.stale, true)
  await read()
  assert.equal(calls, 2)
  time = 900_000
  assert.equal(await read(), null)
})

test('a pending quote cannot overwrite a maintenance notice', async () => {
  let finish!: () => void
  const pending = new Promise<void>((resolve) => { finish = resolve })
  let paused = false
  const feed = createRateFeed(async () => {
    if (paused) return { paused: true, message: 'Maintenance' }
    await pending
    return null
  })
  const events: unknown[] = []
  const stop = feed.subscribe((data) => events.push(JSON.parse(data)))
  paused = true
  feed.refresh()
  finish()
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(events, [{ paused: true, message: 'Maintenance' }])
  stop()
})
