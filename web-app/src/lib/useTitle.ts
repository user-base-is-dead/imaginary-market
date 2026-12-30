import { useLocale } from '../state/locale'
import { useEffect } from 'react'

/** The page's name, for the Android app's bar. */
let shown = ''
const watchers = new Set<() => void>()
export const shownTitle = () => shown
export const watchTitle = (fn: () => void) => {
  watchers.add(fn)
  return () => void watchers.delete(fn)
}

export function useTitle(title?: string) {
  const { t } = useLocale()
  useEffect(() => {
    shown = title ?? ''
    watchers.forEach((fn) => fn())
    document.title = title ? `${title} · Imaginary Market` : t('Imaginary Market — the marketplace for things you can’t touch', 'Imaginary Market — डिजिटल मार्केटप्लेस', 'Imaginary Market — 数字商品市场')
  }, [title, t])
}
