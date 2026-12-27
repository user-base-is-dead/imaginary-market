import { useLayoutEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router'
import { leavesAside, tellApp } from '../lib/host'
import { stepsBack } from '../lib/trail'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import Icon from './Icon'
import './Back.css'

const SLOT = 'back-crumbs'

let guard: (() => Promise<boolean>) | null = null
/** A page with unsaved work can ask before Back leaves it. Returns the undo. */
export function guardLeave(check: () => Promise<boolean>) {
  guard = check
  return () => {
    if (guard === check) guard = null
  }
}

/** Where Back goes when there is no earlier page of ours to return to. */
function parentOf(path: string) {
  if (path.startsWith('/orders/')) return '/account'
  if (path.startsWith('/sell/products/')) return '/sell/products'
  if (path.startsWith('/profile/security/')) return '/profile/security'
  if (path === '/account' || path.startsWith('/profile/')) return '/profile'
  return '/'
}

/** Leaves the page in one go. */
export function useBack() {
  const { me } = useStore()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()

  return async () => {
    if (guard && !(await guard())) return
    // past every tab and option of this page, to the page they came from
    const steps = stepsBack(pathname, search, Boolean(me?.user))
    // the Android app opened it from Chats: back there
    const far = leavesAside(steps)
    if (far !== null) {
      tellApp({ event: 'back' })
      return far ? navigate(far) : navigate('/', { replace: true })
    }
    if (steps) return navigate(steps)
    // a guest's orders are the only page of theirs
    const to = me?.user?.guest && pathname === '/account' ? '/' : parentOf(pathname)
    // a seller with several stores stays in the same one
    const store = new URLSearchParams(search).get('store')
    navigate(store && to.startsWith('/sell') ? `${to}?store=${encodeURIComponent(store)}` : to, { replace: true })
  }
}

function Back() {
  const { t } = useLocale()
  const back = useBack()
  return (
    <button type="button" className="back" onClick={back}>
      <Icon name="chevronLeft" size={18} />
      {t('Back', 'वापस', '返回')}
    </button>
  )
}

/** The line above every page but home: Back, and any breadcrumbs beside it. */
export default function BackRow() {
  return (
    <div className="container backrow">
      <Back />
      <div className="backrow__crumbs" id={SLOT} />
    </div>
  )
}

/** Puts a page's breadcrumbs on the same line as Back. */
export function BesideBack({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => setSlot(document.getElementById(SLOT)), [])
  return slot ? createPortal(children, slot) : null
}
