import { sql } from 'drizzle-orm'
import { db, schema } from '../db/client.js'

const { orders: O, users: U, stores: S, visits: V } = schema

/** India has no daylight saving, so one fixed offset is exact. */
const IST_MS = 330 * 60_000
const STEP = { '5m': 300_000, '15m': 900_000, hour: 3_600_000, day: 86_400_000 } as const

export type Bucket = keyof typeof STEP
export const BUCKETS = Object.keys(STEP) as Bucket[]
export const MAX_POINTS = 400

/** "2026-12-21" for a day, "2026-12-21T14" for an hour, "2026-12-21T14:15" for minute buckets, all in IST. */
const keyOf = (ms: number, bucket: Bucket) =>
  new Date(ms + IST_MS).toISOString().slice(0, bucket === 'day' ? 10 : bucket === 'hour' ? 13 : 16)
const FORMAT = { '5m': `YYYY-MM-DD"T"HH24:MI`, '15m': `YYYY-MM-DD"T"HH24:MI`, hour: `YYYY-MM-DD"T"HH24`, day: 'YYYY-MM-DD' } as const
/** Minute buckets round each time down onto the IST clock (IST is a whole number of 15-minute steps from UTC). */
const BIN = { '5m': '5 minutes', '15m': '15 minutes' } as const

export function bucketKeys(from: Date, to: Date, bucket: Bucket) {
  const step = STEP[bucket]
  const keys: string[] = []
  let k = Math.floor((from.getTime() + IST_MS) / step) * step - IST_MS
  for (; k < to.getTime(); k += step) keys.push(keyOf(k, bucket))
  return keys
}

/**
 * Everything the dashboard charts for one window, grouped into hours or days (IST).
 * Missing buckets come back as zeros so a chart never has holes.
 */
export async function series(from: Date, to: Date, bucket: Bucket) {
  const keys = bucketKeys(from, to, bucket)
  const fmt = sql.raw(`'${FORMAT[bucket]}'`)
  const at = (col: unknown) =>
    bucket === '5m' || bucket === '15m'
      ? sql<string>`to_char(date_bin(${sql.raw(`interval '${BIN[bucket]}'`)}, ${col} at time zone 'Asia/Kolkata', timestamp '2000-01-01'), ${fmt})`
      : sql<string>`to_char(${col} at time zone 'Asia/Kolkata', ${fmt})`
  const [sales, accounts, stores, visitors, uniqueVisitors, currencies, since] = await Promise.all([
    db
      .select({ key: at(O.paidAt), revenue: sql<number>`sum(${O.total})::float8`, orders: sql<number>`count(*)::int` })
      .from(O)
      .where(sql`${O.status} = 'paid' and ${O.paidAt} >= ${from} and ${O.paidAt} < ${to}`)
      .groupBy(sql`1`),
    db
      .select({ key: at(U.createdAt), n: sql<number>`count(*)::int` })
      .from(U)
      .where(sql`${U.createdAt} >= ${from} and ${U.createdAt} < ${to}`)
      .groupBy(sql`1`),
    db
      .select({ key: at(S.createdAt), n: sql<number>`count(*)::int` })
      .from(S)
      .where(sql`${S.createdAt} >= ${from} and ${S.createdAt} < ${to}`)
      .groupBy(sql`1`),
    db
      .select({ key: at(V.hour), n: sql<number>`count(distinct ${V.visitor})::int` })
      .from(V)
      .where(sql`${V.hour} >= ${from} and ${V.hour} < ${to}`)
      .groupBy(sql`1`),
    db
      .select({ n: sql<number>`count(distinct ${V.visitor})::int` })
      .from(V)
      .where(sql`${V.hour} >= ${from} and ${V.hour} < ${to}`),
    db
      .select({ currency: O.currency, revenue: sql<number>`sum(${O.total})::float8`, orders: sql<number>`count(*)::int` })
      .from(O)
      .where(sql`${O.status} = 'paid' and ${O.paidAt} >= ${from} and ${O.paidAt} < ${to}`)
      .groupBy(O.currency)
      .orderBy(sql`2 desc`),
    db.select({ first: sql<string | null>`to_char(min(${U.createdAt}) at time zone 'Asia/Kolkata', 'YYYY-MM-DD')` }).from(U),
  ])
  const by = <T extends { key: string }>(rows: T[]) => new Map(rows.map((r) => [r.key, r]))
  const s = by(sales)
  const a = by(accounts)
  const st = by(stores)
  const v = by(visitors)
  const points = keys.map((key) => ({
    key,
    revenue: s.get(key)?.revenue ?? 0,
    orders: s.get(key)?.orders ?? 0,
    accounts: a.get(key)?.n ?? 0,
    stores: st.get(key)?.n ?? 0,
    visitors: v.get(key)?.n ?? 0,
  }))
  return {
    bucket,
    points,
    // Distinct over the whole window, which is not the sum of the buckets (one person can visit on many days).
    visitors: uniqueVisitors[0]?.n ?? 0,
    currencies,
    since: since[0]?.first ?? null,
  }
}
