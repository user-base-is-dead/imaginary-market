import { useEffect } from 'react'
import PullIndicator from '../chats/components/PullIndicator/PullIndicator.jsx'
import { usePullRefresh } from '../chats/utils/usePullRefresh.js'
import { loadCategories } from '../lib/categories'
import { refreshPage } from '../lib/connection'
import { useStore } from '../state/store'

/** On a phone, pulling a page of the shop down asks for everything on it again, as in Chats and Wallet. */
export default function ShopRefresh() {
  const { refreshing, distance } = usePullRefresh('shop')
  const { refreshMe } = useStore()
  useEffect(() => {
    const heard = (e: Event) => {
      const { section, waitUntil } = (e as CustomEvent<{ section: string; waitUntil: (job: Promise<unknown>) => void }>).detail
      if (section === 'shop') waitUntil(Promise.all([refreshPage(), refreshMe(), loadCategories(true)]))
    }
    window.addEventListener('im-refresh', heard)
    return () => window.removeEventListener('im-refresh', heard)
  }, [refreshMe])
  return <PullIndicator refreshing={refreshing} distance={distance} top="calc(var(--header-h, 68px) + 6px)" />
}
