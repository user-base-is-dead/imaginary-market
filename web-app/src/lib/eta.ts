import type { useLocale } from '../state/locale'

/** How long a seller takes. Saved as "30 min", "2 hours" or "3 days"; listings from before the picker say the same in other words. */
export type Unit = 'min' | 'hour' | 'day'
export const MOST: Record<Unit, number> = { min: 59, hour: 48, day: 30 }

export function readEta(text: string): { n: number; unit: Unit } | null {
  // "1–3 days": the later of the two is the promise
  const hit = /(\d+)\s*(min|h(?:ou)?rs?|days?)\w*\s*$/i.exec(text.trim())
  if (!hit) return null
  const unit: Unit = /^m/i.test(hit[2]) ? 'min' : /^h/i.test(hit[2]) ? 'hour' : 'day'
  return { n: Math.min(MOST[unit], Math.max(1, Number(hit[1]))), unit }
}

export const writeEta = (n: number, unit: Unit) => n + ' ' + unit + (unit !== 'min' && n > 1 ? 's' : '')

export function etaName(n: number, unit: Unit, t: ReturnType<typeof useLocale>['t']) {
  return {
    min: t(`${n} min`, `${n} मिनट`, `${n} 分钟`),
    hour: t(`${n} ${n === 1 ? 'hour' : 'hours'}`, `${n} घंटे`, `${n} 小时`),
    day: t(`${n} ${n === 1 ? 'day' : 'days'}`, `${n} दिन`, `${n} 天`),
  }[unit]
}
