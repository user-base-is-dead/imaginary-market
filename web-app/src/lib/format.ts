const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
const grouped = new Intl.NumberFormat('en-IN')

/** ₹1,24,999 — Indian digit grouping. */
export const rupees = (n: number) => inr.format(n)

/** 1,24,999 */
export const num = (n: number) => grouped.format(n)

/** 12.4K / 3.1L / 1.2Cr — compact Indian counts. */
export function compact(n: number) {
  if (n >= 1e7) return `${trim(n / 1e7)}Cr`
  if (n >= 1e5) return `${trim(n / 1e5)}L`
  if (n >= 1e3) return `${trim(n / 1e3)}K`
  return String(n)
}
const trim = (v: number) => (v >= 100 ? Math.round(v).toString() : v.toFixed(1).replace(/\.0$/, ''))

export const offPct = (price: number, mrp: number) => (mrp > price ? Math.round((1 - price / mrp) * 100) : 0)

export function ratingClass(r: number) {
  return r >= 3.5 ? 'rating' : r >= 2.5 ? 'rating rating--mid' : 'rating rating--low'
}

export function plural(n: number, one: string, many = one + 's') {
  return `${num(n)} ${n === 1 ? one : many}`
}
