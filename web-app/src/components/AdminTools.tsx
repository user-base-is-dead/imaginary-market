import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useLocation } from 'react-router'
import { adminApi, modApi, type ModApi } from '../api'
import type { Moderation, Product, StoreBadge, StoreStatus, User } from '../api/types'
import { useStore } from '../state/store'
import Icon from './Icon'
import './AdminTools.css'
import { ask as confirmBox, askReason } from './confirm'

/*
 * Admin actions on the shop's own pages: take a product down, give a store its badges, suspend
 * a store or a person, look after chats. They show for an admin's normal account anywhere on the
 * main site, and inside the admin panel (Admin → Main site) through the panel's own session.
 * The server checks every one of them again; hiding the buttons protects nothing.
 */

/** True when this page is the shop framed by the admin panel. */
export function inAdminFrame() {
  try {
    return typeof window !== 'undefined' && window.top !== window.self && window.top!.location.pathname.startsWith('/admin')
  } catch {
    return false // framed by another site: never
  }
}

let admin: User | null | undefined
let asked = false
const listeners = new Set<() => void>()
function ask() {
  if (asked || !inAdminFrame()) return
  asked = true
  adminApi
    .me()
    .then((r) => (admin = r.admin))
    .catch(() => (admin = null))
    .finally(() => listeners.forEach((f) => f()))
}

/** The admin actions, when whoever is looking may use them; otherwise null. */
export function useMod(): ModApi | null {
  const { me } = useStore()
  const framed = useSyncExternalStore(
    (f) => {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    () => admin,
    () => undefined,
  )
  useEffect(ask, [])
  return me?.user?.role === 'admin' ? modApi.shop : framed ? modApi.panel : null
}

/** Tells the admin panel around the frame where the shop is, so its address bar and Back follow along. */
function useReportPath() {
  const { pathname, search } = useLocation()
  useEffect(() => {
    if (!inAdminFrame()) return
    window.parent.postMessage({ type: 'im-site-path', path: pathname + search, title: document.title }, location.origin)
  }, [pathname, search])
}

/** Runs one action at a time and says how it went. */
export function useAct() {
  const { toast } = useStore()
  const [busy, setBusy] = useState(false)
  const act = async (job: () => Promise<unknown>, done: string) => {
    setBusy(true)
    try {
      await job()
      toast({ title: done, tone: 'success' })
      return true
    } catch (e) {
      toast({ title: (e as Error).message, tone: 'error' })
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, act }
}

const takeDown = (title: string) =>
  confirmBox({ title: `Take down “${title}”?`, body: 'It disappears from the shop until you restore it.', confirm: 'Take down', danger: true })

function Bar({ children, plain }: { children: React.ReactNode; plain?: boolean }) {
  return (
    <div className={'atools-inline' + (plain ? ' is-panel' : '')} role="group" aria-label="Admin actions">
      <span>
        <Icon name="shield" size={15} /> Admin
      </span>
      {children}
    </div>
  )
}

/** Take down / restore for one product, on its own page. */
export function AdminProductActions({ product }: { product: Product }) {
  const mod = useMod()
  const { busy, act } = useAct()
  const [status, setStatus] = useState(product.status)
  if (!mod) return null
  const toggle = async () => {
    const down = status !== 'hidden'
    if (down && !(await takeDown(product.title))) return
    if (await act(() => mod.hide(product.id, down), down ? 'Product taken down' : 'Product given back to its seller as a draft')) setStatus(down ? 'hidden' : 'draft')
  }
  return (
    <Bar>
      <span className="atools-inline__state">{status === 'hidden' ? 'Taken down' : status === 'active' ? 'Live' : 'Draft'}</span>
      <button type="button" className={status === 'hidden' ? 'is-good' : 'is-bad'} disabled={busy} onClick={toggle}>
        {status === 'hidden' ? 'Restore' : 'Take down'}
      </button>
      <a href={`/admin/products?q=${encodeURIComponent(product.title)}`} target="_top">
        Open in admin
      </a>
    </Bar>
  )
}

/** The same on a product tile, so a list can be cleaned up without opening each page. */
export function AdminTileAction({ product }: { product: Product }) {
  const mod = useMod()
  const { busy, act } = useAct()
  const [down, setDown] = useState(false)
  if (!mod || product.status !== 'active') return null
  if (down)
    return (
      <div className="atools-gone">
        <b>Taken down</b>
        <button type="button" disabled={busy} onClick={() => void act(() => mod.hide(product.id, false), 'Product given back to its seller as a draft').then((ok) => ok && setDown(false))}>
          Undo
        </button>
      </div>
    )
  return (
    <button
      type="button"
      className="atools-tile"
      title="Take down"
      aria-label={`Take down ${product.title}`}
      disabled={busy}
      onClick={async () => {
        if ((await takeDown(product.title)) && (await act(() => mod.hide(product.id, true), 'Product taken down'))) setDown(true)
      }}
    >
      <Icon name="trash" size={16} />
    </button>
  )
}

const CHOICES: ['verified' | StoreBadge, string, string][] = [
  ['verified', 'Verified', 'You checked who runs this store and it is genuine. Not for every approved store.'],
  ['official', 'Official seller', 'The brand itself, or a partner the brand confirms.'],
  ['premium', 'Premium seller', 'Good service again and again: quick delivery, few problems.'],
  ['best', 'Best seller', 'Among the stores that sell the most here.'],
]
export interface BadgedStore {
  id: string
  name: string
  verified: boolean
  logo?: string | null
  cover?: string | null
  badges: StoreBadge[]
  sold?: number
}

/** Gives a store its badges, or takes them away. */
export function BadgeDialog({ store, mod, onClose, onSaved }: { store: BadgedStore; mod: ModApi; onClose: () => void; onSaved: (next: { verified: boolean; badges: StoreBadge[] }) => void }) {
  const box = useRef<HTMLDialogElement>(null)
  const { busy, act } = useAct()
  const [on, setOn] = useState<string[]>([...(store.verified ? ['verified'] : []), ...store.badges])
  useEffect(() => box.current?.showModal(), [])
  return (
    <dialog ref={box} className="bdialog" aria-label={`Badges of ${store.name}`} onClose={onClose} onClick={(e) => e.target === e.currentTarget && box.current?.close()}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          const next = { verified: on.includes('verified'), badges: CHOICES.map((c) => c[0]).filter((k): k is StoreBadge => k !== 'verified' && on.includes(k)) }
          if (await act(() => mod.badges(store.id, next), 'Badges saved')) {
            onSaved(next)
            box.current?.close()
          }
        }}
      >
        <h2>Badges of {store.name}</h2>
        <p>
          Buyers see these next to the store’s name.{store.sold !== undefined && ` It has sold ${store.sold.toLocaleString('en-IN')} so far.`}
        </p>
        {CHOICES.map(([key, name, note]) => (
          <label key={key} className={on.includes(key) ? 'is-on' : ''}>
            <input type="checkbox" checked={on.includes(key)} onChange={(e) => setOn(e.target.checked ? [...on, key] : on.filter((k) => k !== key))} />
            <span>
              <b>{name}</b>
              <small>{note}</small>
            </span>
          </label>
        ))}
        <div className="bdialog__actions">
          <button type="button" onClick={() => box.current?.close()}>
            Cancel
          </button>
          <button type="submit" className="is-main" disabled={busy}>
            {busy ? 'Saving…' : 'Save badges'}
          </button>
        </div>
      </form>
    </dialog>
  )
}

/** Suspends a store after asking why, or opens it again. Answers true when it changed. */
export async function suspendStore(mod: ModApi, act: ReturnType<typeof useAct>['act'], store: { id: string; name: string; status: StoreStatus }) {
  if (store.status === 'suspended') {
    if (!(await confirmBox({ title: `Open ${store.name} again?`, body: 'The store and its products come back at once.', confirm: 'Open again' }))) return false
    return act(() => mod.suspendStore(store.id, false), `${store.name} is open again`)
  }
  const reason = await askReason({
    title: `Suspend ${store.name}?`,
    body: 'The store and its products disappear from the shop. The seller can still deliver what buyers already paid for.',
    confirm: 'Suspend store',
    danger: true,
    reason: 'Reason (the seller sees this)',
  })
  return reason !== null && act(() => mod.suspendStore(store.id, true, reason), `${store.name} is suspended`)
}

const noPhotos = (whose: string) =>
  confirmBox({ title: `Remove the pictures of ${whose}?`, body: 'The profile picture and the background go for good. They can upload new ones.', confirm: 'Remove', danger: true })

/** Badges and suspension, on the store's own page. */
export function AdminStoreActions({ store, onChange }: { store: BadgedStore & { status: StoreStatus }; onChange: (next: Partial<BadgedStore & { status: StoreStatus }>) => void }) {
  const mod = useMod()
  const { busy, act } = useAct()
  const [badges, setBadges] = useState(false)
  if (!mod) return null
  const down = store.status === 'suspended'
  return (
    <>
    <Bar>
      <span className="atools-inline__state">{down ? 'Suspended' : 'Open'}</span>
      <button type="button" className="is-plain" onClick={() => setBadges(true)}>
        Badges
      </button>
      {(store.logo || store.cover) && (
        <button
          type="button"
          className="is-plain"
          disabled={busy}
          onClick={async () => (await noPhotos(store.name)) && (await act(() => mod.removeStorePhotos(store.id), 'Pictures removed')) && onChange({ logo: null, cover: null })}
        >
          Remove pictures
        </button>
      )}
      <button type="button" className={down ? 'is-good' : 'is-bad'} disabled={busy} onClick={async () => (await suspendStore(mod, act, store)) && onChange({ status: down ? 'approved' : 'suspended' })}>
        {down ? 'Open again' : 'Suspend store'}
      </button>
      <a href={`/admin/stores?store=${store.id}`} target="_top">
        Open in admin
      </a>
    </Bar>
      {badges && <BadgeDialog store={store} mod={mod} onClose={() => setBadges(false)} onSaved={onChange} />}
    </>
  )
}

/** Mute and suspend for one person: on their public page, and in the admin panel's list of users. */
export function AdminUserActions({ username, onChange, onPhotosGone, plain }: { username: string; onChange?: () => void; onPhotosGone?: () => void; plain?: ModApi }) {
  const mine = useMod()
  const mod = plain ?? mine
  const { busy, act } = useAct()
  const [state, setState] = useState<Moderation>()
  const [error, fail] = useState('')
  const load = () =>
    mod?.user(username).then(
      (s) => {
        setState(s)
        fail('')
      },
      (e) => fail((e as Error).message),
    )
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username, mod])
  if (!mod) return null
  // On the shop the bar shows only when there is something to do; an admin can't mute or suspend another one.
  if (!plain && (state ? state.admin : !error)) return null
  const done = async (ok: boolean) => {
    if (!ok) return
    await load()
    onChange?.()
  }
  const mute = async () => {
    if (!state!.muted && !(await confirmBox({ title: `Mute @${username}?`, body: 'They can’t write in private chats, groups or channels. Their order chats and Support stay open.', confirm: 'Mute', danger: true }))) return
    await done(await act(() => mod.mute(username, !state!.muted), state!.muted ? `@${username} can chat again` : `@${username} is muted`))
  }
  const suspend = async () => {
    if (state!.suspended) {
      if (await confirmBox({ title: `Let @${username} back in?`, body: 'They can sign in again, and the stores that were suspended with the account open again.', confirm: 'Let back in' }))
        await done(await act(() => mod.suspendUser(username, false), `@${username} can sign in again`))
      return
    }
    const open = state!.openOrders
    const reason = await askReason({
      title: `Suspend @${username}?`,
      body:
        'They are signed out everywhere and can’t sign in. Their stores and products disappear.' +
        (open ? ` They have ${open} unfinished ${open === 1 ? 'order' : 'orders'}: settle ${open === 1 ? 'it' : 'them'} in the admin panel.` : ''),
      confirm: 'Suspend account',
      danger: true,
      reason: 'Reason (they see this when they sign in)',
    })
    if (reason !== null) await done(await act(() => mod.suspendUser(username, true, reason), `@${username} is suspended`))
  }
  return (
    <Bar plain={Boolean(plain)}>
      {!state ? (
        <span className="atools-inline__state">{error || 'Loading…'}</span>
      ) : state.admin ? (
        <span className="atools-inline__state">Also an admin, so there is nothing to do here</span>
      ) : (
        <>
          <span className="atools-inline__state">{state.suspended ? 'Suspended: ' + state.reason : state.muted ? 'Muted in chat' : 'Active'}</span>
          <button type="button" className={state.muted ? 'is-good' : 'is-plain'} disabled={busy} onClick={mute}>
            {state.muted ? 'Unmute' : 'Mute in chat'}
          </button>
          {state.photos && (
            <button
              type="button"
              className="is-plain"
              disabled={busy}
              onClick={async () => {
                if (!(await noPhotos('@' + username)) || !(await act(() => mod.removeUserPhotos(username), 'Pictures removed'))) return
                onPhotosGone?.()
                await done(true)
              }}
            >
              Remove pictures
            </button>
          )}
          <button type="button" className={state.suspended ? 'is-good' : 'is-bad'} disabled={busy} onClick={suspend}>
            {state.suspended ? 'Let back in' : 'Suspend account'}
          </button>
        </>
      )}
      {!plain && (
        <a href={`/admin/users?q=${encodeURIComponent(username)}`} target="_top">
          Open in admin
        </a>
      )}
    </Bar>
  )
}

/** Mounted once in the shop: keeps the admin frame in step and asks whether this is the admin view. */
export default function AdminTools() {
  useReportPath()
  useMod()
  return null
}
