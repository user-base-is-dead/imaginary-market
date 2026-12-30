import AdminSecurity from './AdminSecurity'
import { ActionHistory } from './ListingDesk'
import { StoreChats } from './store-chats'
import { Initial } from './seed'
import { Mail } from './Workspace'
import { Escrow } from './market'
import { Payments } from './payments'
import { OrderChats } from './order-chats'
import { Photos } from './photos'
import './workspace.css'
import { Reviews } from './Insights'
import { Categories } from './categories'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router'
import { adminApi, ApiError, call } from '../api'
import { ask, askEither } from '../components/confirm'
import type { User } from '../api/types'
import Layout from './Layout'
import Login from './Login'
import { Shop } from './shop'
import { MainSite } from './site'
import { Groups } from './groups'
import { SupportInbox } from './SupportInbox'
import { LayoutEditor } from './layout-editor'
import { Applications, Listings, Orders, Overview, Settings, Stores, Users } from './sections'
import './admin.css'
import './insights.css'
import './desk.css'

/*
 * The admin panel is its own little app under /admin: its own sign-in, its own
 * session cookie and its own layout. Nothing from the shop's header, footer or
 * shopper session is used here.
 */

interface AdminCtx {
  /** undefined while the session is being checked */
  admin: User | null | undefined
  setAdmin: (admin: User | null) => void
  signOut: () => Promise<void>
  /** Turns an API error into a message; a lapsed session sends you back to sign in. */
  handle: (e: unknown) => string
}

const Ctx = createContext<AdminCtx | null>(null)

export function useAdmin() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useAdmin must be used inside AdminApp')
  return ctx
}

function RequireAdmin({ children }: { children: ReactNode }) {
  const { admin } = useAdmin()
  const location = useLocation()
  if (admin === undefined)
    return (
      <div className="adm-boot" aria-busy="true">
        <span className="adm-spinner" />
      </div>
    )
  if (!admin) {
    const next = location.pathname + location.search
    return <Navigate to={`/admin/login${next !== '/admin' ? `?next=${encodeURIComponent(next)}` : ''}`} replace />
  }
  return <>{children}</>
}

/** /admin/store was renamed to /admin/products; old links keep their filters. */
function ToProducts() {
  const { search } = useLocation()
  return <Navigate to={'/admin/products' + search} replace />
}

export default function AdminApp() {
  const seed = useContext(Initial)
  const [admin, setAdmin] = useState<User | null | undefined>(seed?.admin)
  const [initial, clear] = useState(seed)
  useEffect(() => {
    clear(undefined)
  }, [])

  useEffect(() => {
    if (seed?.admin) return
    adminApi
      .me()
      .then((r) => setAdmin(r.admin))
      .catch(() => setAdmin(null))
  }, [])

  useEffect(() => {
    document.documentElement.classList.add('is-admin')
    return () => document.documentElement.classList.remove('is-admin')
  }, [])

  const signOut = useCallback(async () => {
    const answer = await askEither({
      title: 'Sign out?',
      body: 'Sign out of the admin panel on this device or on all devices.',
      confirm: 'Sign out of this device',
      other: 'Sign out of all devices',
    })
    if (!answer) return
    try {
      await (answer === 'other' ? call('POST', '/admin/security/sign-out', { scope: 'all' }) : adminApi.logout())
    } catch (e) {
      if (answer === 'other') {
        await ask({ title: 'Couldn’t sign out of all devices', body: (e as Error).message })
        return
      }
    }
    setAdmin(null)
  }, [])

  const handle = useCallback((e: unknown) => {
    if (e instanceof ApiError && e.status === 401) setAdmin(null)
    return (e as Error).message
  }, [])

  return (
    <Ctx.Provider value={{ admin, setAdmin, signOut, handle }}>
      <Initial.Provider value={initial}>
        <Routes>
          <Route path="login" element={<Login />} />
          {/* Main site: the shop full screen, with one slim admin bar instead of the admin layout */}
          <Route
            path="site"
            element={
              <RequireAdmin>
                <MainSite />
              </RequireAdmin>
            }
          />
          <Route
            element={
              <RequireAdmin>
                <Layout />
              </RequireAdmin>
            }
          >
            <Route index element={<Overview />} />
            <Route path="security" element={<AdminSecurity />} />
            <Route path="categories" element={<Categories />} />
            <Route path="reviews" element={<Reviews />} />
            <Route path="products" element={<Shop />} />
            {/* the old address of the Products page */}
            <Route path="store" element={<ToProducts />} />
            <Route path="stores" element={<Stores />} />
            <Route path="applications" element={<Applications />} />
            <Route path="listing-review" element={<SupportInbox key="listing" kind="listing" />} />
            <Route path="activity" element={<ActionHistory />} />
            <Route path="category-review" element={<SupportInbox key="category" kind="category" />} />
            <Route path="listings" element={<Listings />} />
            <Route path="orders" element={<Orders />} />
            <Route path="users" element={<Users />} />
            <Route path="support" element={<SupportInbox key="support" kind="support" />} />
            <Route path="chat" element={<Groups />} />
            <Route path="layout" element={<LayoutEditor />} />
            <Route path="mail" element={<Mail />} />
            <Route path="escrow" element={<Escrow />} />
            <Route path="payments" element={<Payments />} />
            <Route path="order-chats" element={<OrderChats />} />
            <Route path="store-chats" element={<StoreChats />} />
            <Route path="photos" element={<Photos />} />
            <Route path="settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/admin" replace />} />
          </Route>
        </Routes>
      </Initial.Provider>
    </Ctx.Provider>
  )
}
