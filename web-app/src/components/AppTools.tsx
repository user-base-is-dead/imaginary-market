import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import PullIndicator from '../chats/components/PullIndicator/PullIndicator.jsx'
import { checkVersion, useAppUpdate } from '../chats/utils/appUpdate.js'
import { overlayHost } from '../chats/utils/host.js'
import { usePullRefresh } from '../chats/utils/usePullRefresh.js'
import type { Section } from '../lib/sections'
import Icon from './Icon'

/** Refresh controls for Chats and Wallet. On a phone, pulling the page down refreshes it. */
export default function AppTools({ section }: { section: Section }) {
  const { refresh, refreshing, distance } = usePullRefresh(section)
  const { available } = useAppUpdate()

  useEffect(() => {
    const check = (e: Event) => (e as CustomEvent<{ waitUntil: (job: Promise<unknown>) => void }>).detail.waitUntil(checkVersion())
    window.addEventListener('im-refresh', check)
    return () => window.removeEventListener('im-refresh', check)
  }, [])

  return (
    <>
      <button type="button" className="hdr__tool hdr__tool--refresh" aria-label="Refresh" title="Refresh" disabled={refreshing} onClick={() => void refresh()}>
        <Icon name="refresh" size={20} />
      </button>
      {available && (
        <button type="button" className="hdr__update" title="A new version is ready" onClick={() => window.location.reload()}>
          <Icon name="refresh" size={18} />
          <span>Update</span>
        </button>
      )}
      {createPortal(<PullIndicator refreshing={refreshing} distance={distance} />, overlayHost())}
    </>
  )
}
