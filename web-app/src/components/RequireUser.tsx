import Loading from './Loading'
import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'

/** Shows its children to signed-in users (admins only with `admin`, also people who bought as a guest with `guest`); sends everyone else to sign in. */
export default function RequireUser({ children, admin = false, guest = false }: { children: ReactNode; admin?: boolean; guest?: boolean }) {
  const { t } = useLocale()
  const { me } = useStore()
  const location = useLocation()
  if (me === undefined)
    return (
      <main id="main" className="container page" aria-busy="true">
        <Loading />
      </main>
    )
  if (!me.user || (me.user.guest && !guest)) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />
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
