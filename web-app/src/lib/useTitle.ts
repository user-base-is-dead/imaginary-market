import { useLocale } from '../state/locale'
import { useEffect } from 'react'

export function useTitle(title?: string) {
  const { t } = useLocale()
  useEffect(() => {
    document.title = title ? `${title} · Imaginary Market` : t('Imaginary Market — the marketplace for things you can’t touch', 'Imaginary Market — डिजिटल मार्केटप्लेस', 'Imaginary Market — 数字商品市场')
  }, [title, t])
}
