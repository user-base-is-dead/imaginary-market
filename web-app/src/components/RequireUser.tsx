import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'

/** Shows its children to signed-in users (admins only, with `admin`); sends everyone else to sign in. */
export default function RequireUser({ children, admin = false }: { children: ReactNode; admin?: boolean }) {
  const { t } = useLocale()
  const { me } = useStore()
  const location = useLocation()
  if (me === undefined)
    return (
      <main id="main" className="container page" aria-busy="true">
        <div className="skel" style={{ height: 200, borderRadius: 10 }} />
      </main>
    )
  if (!me.user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />
  if (admin && me.user.role !== 'admin')
    return (
      <main id="main" className="container page">
        <section className="panel page-empty">
          <h2>{t('Admins only', 'केवल एडमिन के लिए', '仅限管理员')}</h2>
          <p>{t('Your account doesn’t have access to this page.', 'आपके खाते को इस पेज की अनुमति नहीं है।', '你的账号无权访问此页面。')}</p>
        </section>
      </main>
    )
  return <>{children}</>
}
