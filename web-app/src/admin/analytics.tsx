import Select from '../components/Select'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { adminApi } from '../api'
import type { Bucket, Series, SeriesPoint } from '../api/types'
import { num, rupees } from '../lib/format'
import { symbols, type Currency } from '../state/locale'
import { useAdmin } from './AdminApp'
import { useLiveReload } from './live'
import './analytics.css'

/*
 * The Overview's charts, laid out like a trading screen:
 *
 *  - one "Time range" section on top: presets (1D … All) and, separately, a
 *    custom range with its own date, time and interval;
 *  - then one card per metric. Each has its own price-style axis on the right,
 *    a tag for the latest value, a crosshair that reads out the exact point, and
 *    a choice of line, candles or bars, as a running total or per interval.
 *
 * Every number is compared with the window of the same length just before it;
 * green means up on that, red means down. All times are India time (IST).
 */

const IST_MS = 330 * 60_000
const HOUR = 3_600_000
const DAY = 86_400_000
const STEP: Record<Bucket, number> = { '5m': 300_000, '15m': 900_000, hour: HOUR, day: DAY }
const MAX_POINTS = 400

const PRESETS = [
  ['1d', '1D', 'Last 24 hours'],
  ['5d', '5D', 'Last 5 days'],
  ['1m', '1M', 'Last 30 days'],
  ['3m', '3M', 'Last 3 months'],
  ['6m', '6M', 'Last 6 months'],
  ['1y', '1Y', 'Last 12 months'],
  ['all', 'All', 'All time'],
] as const
type Preset = (typeof PRESETS)[number][0]
const PRESET_DAYS: Partial<Record<Preset, number>> = { '1m': 30, '3m': 91, '6m': 182, '1y': 365 }

const INTERVALS: [Bucket | 'auto', string][] = [
  ['auto', 'Auto'],
  ['5m', '5 minutes'],
  ['15m', '15 minutes'],
  ['hour', '1 hour'],
  ['day', '1 day'],
]
const BUCKET_NAME: Record<Bucket, string> = { '5m': '5-minute', '15m': '15-minute', hour: 'hourly', day: 'daily' }

/* ------------------------------- Time helpers ------------------------------- */

/** "YYYY-MM-DD" and "HH:MM" of a moment, in IST. */
const istParts = (ms: number) => {
  const iso = new Date(ms + IST_MS).toISOString()
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) }
}
/** The moment a date and time typed in IST stand for, or NaN. */
const fromIst = (date: string, time: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time) ? Date.parse(`${date}T${time}:00Z`) - IST_MS : NaN
const istMidnight = (ms: number) => Math.floor((ms + IST_MS) / DAY) * DAY - IST_MS

const countPoints = (from: number, to: number, b: Bucket) => {
  const first = Math.floor((from + IST_MS) / STEP[b]) * STEP[b] - IST_MS
  return Math.ceil((to - first) / STEP[b])
}
const autoBucket = (span: number): Bucket =>
  span <= 8 * HOUR ? '5m' : span <= 3 * DAY ? '15m' : span <= 16 * DAY ? 'hour' : 'day'

/** "24 hours", "5 days", "3 hours 30 min" */
function spanText(ms: number) {
  const mins = Math.round(ms / 60_000)
  if (mins < 60) return `${mins} min`
  const hours = Math.round(mins / 60)
  if (mins % 60 && mins < 12 * 60) return `${Math.floor(mins / 60)} h ${mins % 60} min`
  if (hours <= 48) return `${hours} hours`
  return `${Math.round(ms / DAY)} days`
}

interface Win {
  from: number
  to: number
  bucket: Bucket
  name: string
}

function windowFor(range: string, custom: Custom, since: string | null): Win | string {
  const now = Date.now()
  if (range === '1d') return { from: now - DAY, to: now, bucket: '15m', name: 'Last 24 hours' }
  if (range === '5d') return { from: now - 5 * DAY, to: now, bucket: 'hour', name: 'Last 5 days' }
  if (range === 'custom') {
    const a = fromIst(custom.fromDate, custom.fromTime)
    const b = fromIst(custom.toDate, custom.toTime)
    if (Number.isNaN(a) || Number.isNaN(b)) return 'Pick a start and an end date and time.'
    if (b <= a) return 'The end must be after the start.'
    const bucket = custom.iv === 'auto' ? autoBucket(b - a) : custom.iv
    const n = countPoints(a, b, bucket)
    if (n > MAX_POINTS)
      return `That is ${num(n)} points at this interval (at most ${MAX_POINTS}). Pick a longer interval or a shorter range.`
    return { from: a, to: b, bucket, name: 'Custom' }
  }
  const end = istMidnight(now) + DAY
  if (range === 'all') {
    const first = since ? Date.parse(since + 'T00:00:00Z') - IST_MS : end - 365 * DAY
    return { from: Math.max(first, end - MAX_POINTS * DAY), to: end, bucket: 'day', name: 'All time' }
  }
  const days = PRESET_DAYS[range as Preset] ?? 30
  return { from: end - days * DAY, to: end, bucket: 'day', name: PRESETS.find((p) => p[0] === range)?.[2] ?? '' }
}

/* --------------------------------- Formatting -------------------------------- */

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** Splits a bucket key: "2026-12-21", "2026-12-21T14" or "2026-12-21T14:15". */
function parts(key: string) {
  const [d, t] = key.split('T')
  const [y, m, day] = d.split('-').map(Number)
  const [h, mi] = t ? [Number(t.slice(0, 2)), t.length > 2 ? Number(t.slice(3, 5)) : 0] : [undefined, undefined]
  return { d, y, m, day, h, mi }
}
const pad = (n: number) => String(n).padStart(2, '0')
/** "21 Dec 2026" or "21 Dec 2026, 14:15" */
function longLabel(key: string) {
  const p = parts(key)
  const date = `${p.day} ${MON[p.m - 1]} ${p.y}`
  return p.h === undefined ? date : `${date}, ${pad(p.h)}:${pad(p.mi!)}`
}
/** Axis label: the time inside a day, the date where the day changes. */
function tickLabel(key: string, prev: string | undefined) {
  const p = parts(key)
  if (p.h === undefined) return prev && parts(prev).y !== p.y ? `${MON[p.m - 1]} ${p.y}` : `${p.day} ${MON[p.m - 1]}`
  if (!prev || parts(prev).d !== p.d) return `${p.day} ${MON[p.m - 1]}`
  return `${pad(p.h)}:${pad(p.mi!)}`
}

const compact = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 })
const money = (n: number) => rupees(Math.round(n))
const moneyShort = (n: number) => (Math.abs(n) < 1000 ? '₹' + Math.round(n) : '₹' + compact.format(n))

/** Round step for about `count` grid lines over `span`. */
function niceStep(raw: number) {
  const pow = 10 ** Math.floor(Math.log10(raw))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= raw) return m * pow
  return 10 * pow
}
function niceScale(lo: number, hi: number, count: number, integer: boolean, floor: number) {
  if (hi <= lo) {
    if (hi === 0) hi = Math.max(floor, integer ? 4 : 1)
    else {
      const pad = Math.abs(hi) * 0.1 || 1
      lo = Math.max(0, lo - pad)
      hi = hi + pad
    }
  }
  let step = niceStep((hi - lo) / (count - 1))
  if (integer) step = Math.max(1, Math.ceil(step))
  const min = Math.max(0, Math.floor(lo / step) * step)
  let max = Math.ceil(hi / step) * step
  if (max === min) max = min + step
  const ticks: number[] = []
  for (let v = min; v <= max + step / 2; v += step) ticks.push(v)
  return { min, max, ticks }
}

/* ------------------------------------ Chart ------------------------------------ */

/**
 * A smooth line through the points (monotone cubic, Fritsch–Carlson). It bends
 * gently instead of making sharp corners, and never overshoots: it doesn't dip
 * below a flat run or rise above a peak, so the curve still tells the truth.
 */
function smoothPath(pts: [number, number][]) {
  const n = pts.length
  if (!n) return ''
  const f = (v: number) => v.toFixed(1)
  if (n < 3) return pts.map(([x, y], i) => `${i ? 'L' : 'M'}${f(x)},${f(y)}`).join('')
  const dx: number[] = []
  const slope: number[] = []
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1][0] - pts[i][0])
    slope.push((pts[i + 1][1] - pts[i][1]) / dx[i])
  }
  const m: number[] = [slope[0]]
  for (let i = 1; i < n - 1; i++) m.push(slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2)
  m.push(slope[n - 2])
  for (let i = 0; i < n - 1; i++) {
    if (slope[i] === 0) {
      m[i] = 0
      m[i + 1] = 0
      continue
    }
    const a = m[i] / slope[i]
    const b = m[i + 1] / slope[i]
    const h = a * a + b * b
    if (h > 9) {
      const t = 3 / Math.sqrt(h)
      m[i] = t * a * slope[i]
      m[i + 1] = t * b * slope[i]
    }
  }
  let d = `M${f(pts[0][0])},${f(pts[0][1])}`
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = pts[i]
    const [x1, y1] = pts[i + 1]
    const h = dx[i] / 3
    d += `C${f(x0 + h)},${f(y0 + m[i] * h)} ${f(x1 - h)},${f(y1 - m[i + 1] * h)} ${f(x1)},${f(y1)}`
  }
  return d
}

type View = 'line' | 'candles' | 'bars'
type Mode = 'total' | 'per'
type Trend = 'up' | 'down' | 'flat'
const UP = '#0b9e6b'
const DOWN = '#e0463d'
const FLAT = '#2c2822'
const toneOf = (t: Trend) => (t === 'up' ? UP : t === 'down' ? DOWN : FLAT)

interface ChartProps {
  keys: string[]
  values: number[]
  /** shown as a volume strip under the chart (orders, under sales) */
  volume?: number[]
  volumeName?: string
  view: View
  trend: Trend
  axis: (n: number) => string
  integer: boolean
  /** smallest top of the scale, so an empty money chart reads ₹0–₹100, not ₹0–₹1 */
  floor: number
  height: number
  hover: number | null
  onHover: (i: number | null) => void
  label: string
}

const AXIS_W = 66
const X_H = 26
const TOP = 12

function StockChart({
  keys,
  values,
  volume,
  volumeName,
  view,
  trend,
  axis,
  integer,
  floor,
  height,
  hover,
  onHover,
  label,
}: ChartProps) {
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  const [mouseY, setMouseY] = useState<number | null>(null)
  const id = useMemo(() => 'sc' + Math.random().toString(36).slice(2, 8), [])

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    setW(el.clientWidth)
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const n = values.length
  const tone = toneOf(trend)
  const volH = volume ? Math.round(height * 0.16) : 0
  const gap = volume ? 10 : 0
  const plotW = Math.max(0, w - AXIS_W)
  const priceH = height - TOP - X_H - volH - gap
  const priceBottom = TOP + priceH
  const slot = n ? plotW / n : 0
  const cx = (i: number) => (i + 0.5) * slot

  const opens = values.map((v, i) => (i ? values[i - 1] : v))
  const lo = view === 'bars' ? 0 : Math.min(...values, ...(view === 'candles' ? opens : []))
  const hi = Math.max(...values, ...(view === 'candles' ? opens : []))
  const { min, max, ticks } = niceScale(lo, hi, 5, integer, floor)
  const y = (v: number) => TOP + (1 - (v - min) / (max - min)) * priceH
  const empty = values.every((v) => v === 0)

  // About one date label per 90px.
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(plotW / 90))))
  const xTicks: number[] = []
  for (let i = 0; i < n; i += every) xTicks.push(i)

  const line = smoothPath(values.map((v, i) => [cx(i), y(v)]))
  const area = n ? `${line}L${cx(n - 1).toFixed(1)},${priceBottom}L${cx(0).toFixed(1)},${priceBottom}Z` : ''
  const last = values[n - 1] ?? 0
  const volMax = volume ? Math.max(1, ...volume) : 1
  const volTop = priceBottom + gap

  const at = (clientX: number, clientY: number) => {
    const r = box.current?.getBoundingClientRect()
    if (!r || !n) return
    const mx = clientX - r.left
    const my = clientY - r.top
    if (mx > plotW) {
      onHover(null)
      setMouseY(null)
      return
    }
    onHover(Math.min(n - 1, Math.max(0, Math.floor(mx / slot))))
    setMouseY(my >= TOP && my <= priceBottom ? my : null)
  }
  const keys_ = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const cur = hover ?? n - 1
    onHover(Math.min(n - 1, Math.max(0, cur + (e.key === 'ArrowRight' ? 1 : -1))))
    setMouseY(null)
  }

  const tagW = AXIS_W - 6
  const xTag = hover !== null ? longLabel(keys[hover]) : ''
  const xTagW = xTag.length * 6.4 + 16
  const xTagX = hover !== null ? Math.min(Math.max(cx(hover) - xTagW / 2, 0), plotW - xTagW) : 0

  return (
    <div
      className="sc"
      ref={box}
      style={{ height }}
      tabIndex={0}
      role="img"
      aria-label={label}
      onPointerMove={(e) => at(e.clientX, e.clientY)}
      onPointerDown={(e) => at(e.clientX, e.clientY)}
      onPointerLeave={() => {
        onHover(null)
        setMouseY(null)
      }}
      onKeyDown={keys_}
      onBlur={() => onHover(null)}
    >
      {w > 0 && (
        <svg width={w} height={height} aria-hidden="true">
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={tone} stopOpacity="0.22" />
              <stop offset="1" stopColor={tone} stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* grid and the price axis on the right */}
          {ticks.map((t) => (
            <g key={t}>
              <line className="sc-grid" x1={0} x2={plotW} y1={y(t)} y2={y(t)} />
              <text className="sc-yl" x={plotW + 8} y={y(t) + 3.5}>
                {axis(t)}
              </text>
            </g>
          ))}
          {xTicks.map((i) => (
            <line
              key={i}
              className="sc-grid sc-grid--v"
              x1={cx(i)}
              x2={cx(i)}
              y1={TOP}
              y2={volume ? volTop + volH : priceBottom}
            />
          ))}
          <line className="sc-axis" x1={plotW} x2={plotW} y1={TOP - 6} y2={height - X_H} />
          <line className="sc-axis" x1={0} x2={plotW} y1={height - X_H} y2={height - X_H} />

          {/* where the window opened */}
          {n > 1 && view !== 'bars' && !empty && (
            <line className="sc-open" x1={0} x2={plotW} y1={y(values[0])} y2={y(values[0])} />
          )}

          {view === 'line' && (
            <>
              <path d={area} fill={`url(#${id})`} />
              <path d={line} fill="none" stroke={tone} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
            </>
          )}
          {view === 'candles' &&
            values.map((c, i) => {
              const o = opens[i]
              const top = y(Math.max(o, c))
              const h = Math.max(1.5, Math.abs(y(o) - y(c)))
              const bw = Math.max(1, Math.min(14, slot * 0.62))
              const col = c > o ? UP : c < o ? DOWN : '#99948b'
              return (
                <g key={i}>
                  <line x1={cx(i)} x2={cx(i)} y1={top - 3} y2={top + h + 3} stroke={col} strokeWidth="1" />
                  <rect x={cx(i) - bw / 2} y={top} width={bw} height={h} fill={col} rx={bw > 4 ? 1 : 0} />
                </g>
              )
            })}
          {view === 'bars' &&
            values.map((v, i) => {
              const bw = Math.max(1, Math.min(22, slot * 0.7))
              return v > 0 ? (
                <rect
                  key={i}
                  x={cx(i) - bw / 2}
                  y={y(v)}
                  width={bw}
                  height={priceBottom - y(v)}
                  fill={tone}
                  opacity={hover === i ? 1 : 0.78}
                  rx={bw > 6 ? 2 : 0}
                />
              ) : null
            })}

          {/* volume strip */}
          {volume && (
            <>
              <text className="sc-yl" x={plotW + 8} y={volTop + 9}>
                {volumeName}
              </text>
              <text className="sc-yl" x={plotW + 8} y={volTop + 21}>
                max {num(volMax)}
              </text>
              {volume.map((v, i) => {
                if (!v) return null
                const bw = Math.max(1, Math.min(14, slot * 0.62))
                const h = Math.max(1, (v / volMax) * volH)
                const col = i && v < volume[i - 1] ? DOWN : UP
                return <rect key={i} x={cx(i) - bw / 2} y={volTop + volH - h} width={bw} height={h} fill={col} opacity={0.35} />
              })}
            </>
          )}

          {/* x-axis dates */}
          {xTicks.map((i, k) => (
            <text key={i} className="sc-xl" x={cx(i)} y={height - 8} textAnchor={k === 0 && cx(i) < 30 ? 'start' : 'middle'}>
              {tickLabel(keys[i], k ? keys[xTicks[k - 1]] : undefined)}
            </text>
          ))}

          {/* latest value tag */}
          {n > 0 && !empty && view !== 'bars' && (
            <g>
              <line x1={cx(n - 1)} x2={plotW} y1={y(last)} y2={y(last)} stroke={tone} strokeDasharray="2 3" />
              <rect x={plotW + 3} y={y(last) - 10} width={tagW} height={20} rx={4} fill={tone} />
              <text className="sc-tag" x={plotW + 3 + tagW / 2} y={y(last) + 4} textAnchor="middle">
                {axis(last)}
              </text>
            </g>
          )}

          {/* crosshair */}
          {hover !== null && (
            <g className="sc-cross">
              <line x1={cx(hover)} x2={cx(hover)} y1={TOP} y2={height - X_H} />
              {mouseY !== null && <line x1={0} x2={plotW} y1={mouseY} y2={mouseY} />}
              {view === 'line' && (
                <circle cx={cx(hover)} cy={y(values[hover])} r={4.5} fill={tone} stroke="#fff" strokeWidth={2} />
              )}
              {mouseY !== null && (
                <g>
                  <rect x={plotW + 3} y={mouseY - 10} width={tagW} height={20} rx={4} fill="#28251f" />
                  <text className="sc-tag" x={plotW + 3 + tagW / 2} y={mouseY + 4} textAnchor="middle">
                    {axis(min + (1 - (mouseY - TOP) / priceH) * (max - min))}
                  </text>
                </g>
              )}
              <rect x={xTagX} y={height - X_H + 3} width={xTagW} height={20} rx={4} fill="#28251f" />
              <text className="sc-tag" x={xTagX + xTagW / 2} y={height - X_H + 17} textAnchor="middle">
                {xTag}
              </text>
            </g>
          )}
        </svg>
      )}
      {empty && <div className="sc-empty">No activity in this range</div>}
    </div>
  )
}

/* --------------------------------- Metric cards --------------------------------- */

type Metric = 'revenue' | 'orders' | 'visitors' | 'accounts' | 'stores'
const METRICS: { k: Metric; title: string; note: string; unit?: [string, string] }[] = [
  { k: 'visitors', title: 'Visitors', note: 'Unique browsers on the shop', unit: ['visitor', 'visitors'] },
  { k: 'accounts', title: 'New users', note: 'Sign-ups', unit: ['account', 'accounts'] },
  { k: 'revenue', title: 'Paid sales', note: 'Money from paid orders, by when they were paid' },
  { k: 'orders', title: 'Paid orders', note: 'Orders paid in each interval', unit: ['order', 'orders'] },
  { k: 'stores', title: 'Stores opened', note: 'New sellers', unit: ['store', 'stores'] },
]

/** The window's total. Visitors are counted once over the whole window, which is not the sum of the intervals. */
const sumOf = (s: Series, k: Metric) => (k === 'visitors' ? s.visitors : s.points.reduce((a, p: SeriesPoint) => a + p[k], 0))
const running = (v: number[]) => {
  let t = 0
  return v.map((x) => (t += x))
}

/** A choice remembered in this browser (chart style per card). Read after mount, so server and client first render the same. */
function usePref<T extends string>(key: string, fallback: T, allowed: readonly T[]) {
  const [v, setV] = useState<T>(fallback)
  useEffect(() => {
    try {
      const s = localStorage.getItem(key) as T | null
      if (s && allowed.includes(s)) setV(s)
    } catch {
      /* storage blocked */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const set = (next: T) => {
    setV(next)
    try {
      localStorage.setItem(key, next)
    } catch {
      /* storage blocked */
    }
  }
  return [v, set] as const
}

function Seg<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: [T, string][]
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div className="an-seg" role="radiogroup" aria-label={label}>
      {options.map(([k, text]) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={value === k}
          className={value === k ? 'is-on' : ''}
          onClick={() => onChange(k)}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

function Change({ now, before, fmt, span }: { now: number; before: number; fmt: (n: number) => string; span: string }) {
  const diff = now - before
  const cls = diff > 0 ? 'is-up' : diff < 0 ? 'is-down' : 'is-flat'
  const pct = before ? Math.abs((diff / before) * 100) : null
  return (
    <span className={'an-change ' + cls}>
      <b>
        {diff > 0 ? '▲' : diff < 0 ? '▼' : '■'} {fmt(Math.abs(diff))}
        {pct !== null && diff !== 0 && ` (${pct >= 100 ? Math.round(pct) : pct.toFixed(1)}%)`}
        {before === 0 && now > 0 && ' (new)'}
      </b>
      <span>vs previous {span}</span>
    </span>
  )
}

function StockCard({
  m,
  cur,
  prev,
  win,
  height,
  wide,
}: {
  m: (typeof METRICS)[number]
  cur: Series
  prev: Series
  win: Win
  height: number
  wide?: boolean
}) {
  const isMoney = m.k === 'revenue'
  const canTotal = m.k !== 'visitors'
  const [view, setView] = usePref<View>(`an-view-${m.k}`, 'line', ['line', 'candles', 'bars'])
  const [modePref, setMode] = usePref<Mode>(`an-mode-${m.k}`, canTotal ? 'total' : 'per', ['total', 'per'])
  const mode: Mode = canTotal ? modePref : 'per'
  const [hover, setHover] = useState<number | null>(null)

  const keys = cur.points.map((p) => p.key)
  const per = cur.points.map((p) => p[m.k])
  const values = mode === 'total' ? running(per) : per
  const now = sumOf(cur, m.k)
  const before = sumOf(prev, m.k)
  const trend: Trend = now > before ? 'up' : now < before ? 'down' : 'flat'
  const fmt = (n: number) => (isMoney ? money(n) : `${num(n)} ${n === 1 ? m.unit![0] : m.unit![1]}`)
  const plain = (n: number) => (isMoney ? money(n) : num(n))
  const step = BUCKET_NAME[cur.bucket]
  const orders = cur.points.map((p) => p.orders)

  let quote: ReactNode
  if (hover === null) {
    quote = (
      <>
        <b className="an-quote__value">{plain(now)}</b>
        <Change now={now} before={before} fmt={plain} span={spanText(win.to - win.from)} />
      </>
    )
  } else {
    const o = hover ? values[hover - 1] : values[hover]
    const c = values[hover]
    quote = (
      <>
        <b className="an-quote__value">{plain(c)}</b>
        <span className="an-quote__at">
          <b>{longLabel(keys[hover])}</b>
          {mode === 'total'
            ? ' · running total'
            : ` · this ${step === 'daily' ? 'day' : step === 'hourly' ? 'hour' : 'interval'}`}
          {mode === 'total' && ` · +${plain(per[hover])} in this interval`}
          {isMoney && ` · ${num(orders[hover])} ${orders[hover] === 1 ? 'order' : 'orders'}`}
        </span>
        {view === 'candles' && (
          <span className="an-ohlc">
            O <b>{plain(o)}</b> H <b>{plain(Math.max(o, c))}</b> L <b>{plain(Math.min(o, c))}</b> C{' '}
            <b className={c > o ? 'is-up' : c < o ? 'is-down' : ''}>{plain(c)}</b>
          </span>
        )}
      </>
    )
  }

  return (
    <section className={'adm-card an-card' + (wide ? ' an-card--wide' : '')} aria-label={m.title}>
      <header className="an-card__head">
        <div>
          <h2>{m.title}</h2>
          <small>
            {m.note} · {step}
          </small>
        </div>
        <div className="an-card__tools">
          <Seg
            label="Chart style"
            value={view}
            onChange={setView}
            options={[
              ['line', 'Line'],
              ['candles', 'Candles'],
              ['bars', 'Bars'],
            ]}
          />
          {canTotal && (
            <Seg
              label="Values"
              value={mode}
              onChange={setMode}
              options={[
                ['total', 'Running total'],
                ['per', 'Per interval'],
              ]}
            />
          )}
        </div>
      </header>
      <div className="an-quote" aria-live="off">
        {quote}
      </div>
      <StockChart
        keys={keys}
        values={values}
        volume={isMoney ? orders : undefined}
        volumeName="Orders"
        view={view}
        trend={trend}
        axis={isMoney ? moneyShort : (n) => compact.format(n)}
        integer={!isMoney}
        floor={isMoney ? 100 : 4}
        height={height}
        hover={hover}
        onHover={setHover}
        label={`${m.title}, ${win.name}: ${fmt(now)}, compared with ${fmt(before)} in the window before. Use the arrow keys to read each point.`}
      />
    </section>
  )
}

/* ------------------------------------ Panel ------------------------------------ */

interface Custom {
  fromDate: string
  fromTime: string
  toDate: string
  toTime: string
  iv: Bucket | 'auto'
}

function customFromUrl(params: URLSearchParams): Custom {
  const now = Date.now()
  const f = params.get('from') ?? ''
  const t = params.get('to') ?? ''
  const a = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(f) ? { date: f.slice(0, 10), time: f.slice(11) } : istParts(now - DAY)
  const b = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(t) ? { date: t.slice(0, 10), time: t.slice(11) } : istParts(now)
  const iv = INTERVALS.find(([k]) => k === params.get('iv'))?.[0] ?? 'auto'
  return { fromDate: a.date, fromTime: a.time, toDate: b.date, toTime: b.time, iv }
}

export function Analytics() {
  const { handle } = useAdmin()
  const [params, setParams] = useSearchParams()
  const rawRange = params.get('range') || '1m'
  const range = rawRange === 'custom' || PRESETS.some((p) => p[0] === rawRange) ? rawRange : '1m'
  const applied = useMemo(() => customFromUrl(params), [params])
  const [draft, setDraft] = useState<Custom>(applied)
  const [since, setSince] = useState<string | null>(null)
  const [draftError, setDraftError] = useState('')

  const win = useMemo(() => windowFor(range, applied, since), [range, applied, since])
  const [data, setData] = useState<{ now: Series; before: Series; win: Win } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [updated, setUpdated] = useState<number | null>(null)
  const request = useRef(0)

  const load = useCallback(async () => {
    // Worked out again on every load, so a live refresh of "1D" moves the window forward.
    const w = windowFor(range, applied, since)
    if (typeof w === 'string') return
    const id = ++request.current
    setBusy(true)
    try {
      const span = w.to - w.from
      const [now, before] = await Promise.all([
        adminApi.series(new Date(w.from), new Date(w.to), w.bucket),
        adminApi.series(new Date(w.from - span), new Date(w.from), w.bucket),
      ])
      if (request.current !== id) return
      setData({ now, before, win: w })
      if (now.since !== since) setSince(now.since)
      setUpdated(Date.now())
      setError('')
    } catch (e) {
      if (request.current === id) setError(handle(e))
    } finally {
      if (request.current === id) setBusy(false)
    }
  }, [range, applied, since, handle])

  useEffect(() => {
    void load()
  }, [load])
  useLiveReload(load)

  const update = (fn: (q: URLSearchParams) => void) => {
    const q = new URLSearchParams(params)
    fn(q)
    setParams(q, { replace: true })
  }
  const pick = (next: string) =>
    update((q) => {
      if (next === '1m') q.delete('range')
      else q.set('range', next)
      q.delete('from')
      q.delete('to')
      q.delete('iv')
    })
  const apply = (c: Custom) => {
    const check = windowFor('custom', c, since)
    if (typeof check === 'string') {
      setDraftError(check)
      return
    }
    setDraftError('')
    setDraft(c)
    update((q) => {
      q.set('range', 'custom')
      q.set('from', `${c.fromDate}T${c.fromTime}`)
      q.set('to', `${c.toDate}T${c.toTime}`)
      if (c.iv === 'auto') q.delete('iv')
      else q.set('iv', c.iv)
    })
  }
  /** Quick fills for the custom range. */
  const quick = (from: number, to: number) => {
    const a = istParts(from)
    const b = istParts(to)
    apply({ ...draft, fromDate: a.date, fromTime: a.time, toDate: b.date, toTime: b.time })
  }
  const today0 = istMidnight(Date.now())
  const todayIst = istParts(Date.now()).date

  const cur = data?.now
  const prev = data?.before
  const shownWin = data?.win
  const currencyTotal = cur?.currencies.reduce((a, c) => a + c.revenue, 0) ?? 0
  const set = (k: keyof Custom, v: string) => setDraft((d) => ({ ...d, [k]: v }))
  const preview = windowFor('custom', draft, since)

  return (
    <div className="an">
      {/* ---- Time range: presets, then the custom date & time, each its own block ---- */}
      <section id="traffic" className="adm-card an-range" aria-label="Time range">
        <div className="an-range__presets">
          <div>
            <h2>Time range</h2>
            <small>All times are India time (IST)</small>
          </div>
          <div className="an-ranges" role="tablist" aria-label="Preset ranges">
            {PRESETS.map(([k, label, name]) => (
              <button
                key={k}
                type="button"
                role="tab"
                title={name}
                aria-selected={range === k}
                className={range === k ? 'is-on' : ''}
                onClick={() => pick(k)}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              role="tab"
              aria-selected={range === 'custom'}
              className={range === 'custom' ? 'is-on' : ''}
              onClick={() => apply(draft)}
            >
              Custom
            </button>
          </div>
          <span className={'an-state' + (busy ? ' is-busy' : '')} aria-live="polite">
            {shownWin && cur
              ? `${shownWin.name === 'Custom' ? 'Custom range' : shownWin.name} · ${BUCKET_NAME[cur.bucket]} · ${cur.points.length} points${
                  updated ? ` · updated ${istParts(updated).time}` : ''
                }`
              : busy
                ? 'Loading…'
                : ''}
          </span>
        </div>

        {range === 'custom' && (
          <form
            className={'an-custom' + (range === 'custom' ? ' is-on' : '')}
            onSubmit={(e) => {
              e.preventDefault()
              apply(draft)
            }}
          >
            <div className="an-custom__title">
              <b>Custom date &amp; time</b>
              <div className="an-quick">
                <button type="button" onClick={() => quick(Date.now() - HOUR, Date.now())}>
                  Last hour
                </button>
                <button type="button" onClick={() => quick(today0, Date.now())}>
                  Today
                </button>
                <button type="button" onClick={() => quick(today0 - DAY, today0)}>
                  Yesterday
                </button>
                <button type="button" onClick={() => quick(today0 - 6 * DAY, Date.now())}>
                  Last 7 days
                </button>
              </div>
            </div>
            <div className="an-custom__fields">
              <fieldset>
                <legend>From</legend>
                <input
                  type="date"
                  aria-label="From date"
                  max={todayIst}
                  value={draft.fromDate}
                  onChange={(e) => set('fromDate', e.target.value)}
                  required
                />
                <input
                  type="time"
                  aria-label="From time"
                  step={300}
                  value={draft.fromTime}
                  onChange={(e) => set('fromTime', e.target.value)}
                  required
                />
              </fieldset>
              <span className="an-custom__arrow" aria-hidden="true">
                →
              </span>
              <fieldset>
                <legend>To</legend>
                <input
                  type="date"
                  aria-label="To date"
                  value={draft.toDate}
                  onChange={(e) => set('toDate', e.target.value)}
                  required
                />
                <input
                  type="time"
                  aria-label="To time"
                  step={300}
                  value={draft.toTime}
                  onChange={(e) => set('toTime', e.target.value)}
                  required
                />
              </fieldset>
              <label className="an-custom__iv">
                <span>Interval</span>
                <Select
                  value={draft.iv}
                  options={INTERVALS.map(([value, label]) => ({ value, label }))}
                  onChange={(v) => set('iv', v)}
                  label="Interval"
                />
              </label>
              <button type="submit" className="adm-btn adm-btn--primary adm-btn--sm">
                Apply
              </button>
            </div>
            <p
              className={'an-custom__note' + (draftError || typeof preview === 'string' ? ' is-error' : '')}
              role={draftError ? 'alert' : undefined}
            >
              {draftError ||
                (typeof preview === 'string'
                  ? preview
                  : `${spanText(preview.to - preview.from)} · ${BUCKET_NAME[preview.bucket]} · ${countPoints(preview.from, preview.to, preview.bucket)} points`)}
            </p>
          </form>
        )}
      </section>

      {typeof win === 'string' && range === 'custom' && (
        <p className="adm-error" role="alert">
          {win}
        </p>
      )}
      {error && (
        <p className="adm-error" role="alert">
          {error}
        </p>
      )}

      {!cur || !prev || !shownWin ? (
        !error && (
          <div className="adm-card adm-loading" aria-busy="true">
            <div className="adm-skel" />
            <div className="adm-skel" />
          </div>
        )
      ) : (
        <div className={'an-body' + (busy ? ' is-refreshing' : '')}>
          <StockCard m={METRICS[0]} cur={cur} prev={prev} win={shownWin} height={284} wide />
          <div className="an-pair">
            {METRICS.slice(1).map((m) => (
              <StockCard key={m.k} m={m} cur={cur} prev={prev} win={shownWin} height={208} />
            ))}
          </div>

          <section className="adm-card an-currency">
            <header className="an-card__head">
              <div>
                <h2>Sales by currency</h2>
                <small>Paid orders, by the currency the shopper was viewing. Always charged in ₹.</small>
              </div>
              <b className="an-quote__value">{money(currencyTotal)}</b>
            </header>
            {cur.currencies.length ? (
              <ul className="an-bars">
                {cur.currencies.map((c) => {
                  const share = currencyTotal ? (c.revenue / currencyTotal) * 100 : 0
                  return (
                    <li key={c.currency}>
                      <b>{symbols[c.currency as Currency] ?? c.currency}</b>
                      <span className="an-track">
                        <i style={{ width: `${Math.max(share, 1.5)}%` }} />
                      </span>
                      <span className="an-bar-val">
                        {money(c.revenue)}
                        <small>
                          {share.toFixed(share >= 10 ? 0 : 1)}% · {num(c.orders)} {c.orders === 1 ? 'order' : 'orders'}
                        </small>
                      </span>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="an-empty">No paid orders in this range yet.</p>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
