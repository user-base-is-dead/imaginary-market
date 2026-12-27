import { useCallback, useEffect, useState, type ComponentType, type MouseEvent } from 'react'
import { Navigate, useLocation } from 'react-router'
import Skeleton from '../chats/components/Skeleton/Skeleton.jsx'
import UpdateGate from '../chats/components/UpdateGate/UpdateGate.jsx'
import { useStore } from '../state/store'
import '../chats/emojiFont.css'
import '../chats/index.css'
import '../chats/App.css'

type Page = ComponentType<{ shown: boolean }>
type Load = () => Promise<{ default: Page }>

/** Pages fetched already: the next visit shows one at once. */
const fetched = new Map<Load, Page>()

/** What shows while something loads, and what to press when it could not be loaded. */
export function StageWait({ error, retry }: { error?: string; retry?: () => void }) {
  return error ? (
    <div className="stageWait" role="alert">
      <p>{error}</p>
      <button type="button" onClick={retry}>
        Try again
      </button>
    </div>
  ) : (
    <div className="stageWait stageWait--shape" aria-busy="true">
      <Skeleton />
    </div>
  )
}

/** The whole screen under the header, for Chats and Wallet. Both need an account; `guest`: someone who bought without one may come in too. */
export default function Stage({ load, label, shown = true, guest = false }: { load: Load; label: string; shown?: boolean; guest?: boolean }) {
  const { me } = useStore()
  const { pathname, search } = useLocation()
  const [Page, setPage] = useState<Page | undefined>(() => fetched.get(load))
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (Page || failed) return
    let active = true
    load().then(
      (m) => {
        fetched.set(load, m.default)
        if (active) setPage(() => m.default)
      },
      () => active && setFailed(true),
    )
    return () => {
      active = false
    }
  }, [Page, failed, load])

  // Like an app, not a page: a long press or right click opens our own menus, not the browser's.
  const noMenu = useCallback((e: MouseEvent) => {
    if (!(e.target as Element).closest('input, textarea, [contenteditable="true"]')) e.preventDefault()
  }, [])

  if (me && (!me.user || (me.user.guest && !guest))) return shown ? <Navigate to={'/login?next=' + encodeURIComponent(pathname + search)} replace /> : null
  return (
    <main id={shown ? 'stage' : undefined} className="capp stage" hidden={!shown} tabIndex={-1} aria-label={label} onContextMenu={noMenu}>
      <UpdateGate>
        {failed ? (
          <StageWait error="This part could not be loaded. Check your connection." retry={() => setFailed(false)} />
        ) : me && Page ? (
          <Page key={me.user!.id} shown={shown} />
        ) : (
          <StageWait />
        )}
      </UpdateGate>
    </main>
  )
}
