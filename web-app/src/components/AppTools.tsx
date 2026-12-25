import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertsPage } from '../chats/components/AppAlerts/AppAlerts.jsx'
import PullIndicator from '../chats/components/PullIndicator/PullIndicator.jsx'
import { checkVersion, useAppUpdate } from '../chats/utils/appUpdate.js'
import { overlayHost } from '../chats/utils/host.js'
import { usePullRefresh } from '../chats/utils/usePullRefresh.js'
import type { Section } from '../lib/sections'
import Icon from './Icon'

/** Refresh, and what the team announced: in the header of Chats and Wallet. On a phone, pulling the page down refreshes it. */
export default function AppTools({ section }: { section: Section }) {
  const { refresh, refreshing, distance } = usePullRefresh(section)
  const { available, unread } = useAppUpdate()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const check = (e: Event) => (e as CustomEvent<{ waitUntil: (job: Promise<unknown>) => void }>).detail.waitUntil(checkVersion())
    window.addEventListener('im-refresh', check)
    return () => window.removeEventListener('im-refresh', check)
  }, [])
  useEffect(() => setOpen(false), [section])
  useEffect(() => {
    if (!open) return
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.repeat) return
      e.preventDefault()
      setOpen(false)
    }
    document.addEventListener('keydown', escape, true)
    return () => document.removeEventListener('keydown', escape, true)
  }, [open])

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
      <button type="button" className="hdr__tool" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} title="Notifications" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="bell" size={21} />
        {unread > 0 && <b className="count">{unread > 9 ? '9+' : unread}</b>}
      </button>
      {createPortal(
        <>
          <PullIndicator refreshing={refreshing} distance={distance} />
          {open && (
            <div className="alertsOver">
              <AlertsPage onBack={() => setOpen(false)} />
            </div>
          )}
        </>,
        overlayHost(),
      )}
    </>
  )
}
