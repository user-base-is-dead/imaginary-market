import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { auth } from '../api'
import Loading from '../components/Loading'
import { useTitle } from '../lib/useTitle'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'

/** The private link a guest gets by email: it opens their order in this browser. */
export default function GuestLink() {
  const { t } = useLocale()
  const { code = '' } = useParams()
  const { hash } = useLocation()
  const navigate = useNavigate()
  const { me, refreshMe } = useStore()
  const [error, setError] = useState('')
  const started = useRef(false)
  const to = '/orders/' + encodeURIComponent(code)
  useTitle(t('Your order', 'आपका ऑर्डर', '你的订单'))

  const open = useCallback(async () => {
    if (started.current) return
    started.current = true
    setError('')
    try {
      await auth.openGuest(hash.slice(1))
      await refreshMe()
      void navigate(to, { replace: true })
    } catch (e) {
      started.current = false
      setError((e as Error).message)
    }
  }, [hash, refreshMe, navigate, to])

  // Someone with an account here is asked first: the link signs them out of it.
  const account = me?.user && !me.user.guest ? me.user : null
  const ready = me !== undefined && !account
  useEffect(() => {
    if (ready) void open()
  }, [ready, open])

  if (!error && !account)
    return (
      <main id="main" className="container page" aria-busy="true">
        <Loading />
      </main>
    )
  return (
    <main id="main" className="container page">
      <section className="panel page-empty">
        <h2>{t(`Order ${code}`, `ऑर्डर ${code}`, `订单 ${code}`)}</h2>
        {error ? (
          <p role="alert">{error}</p>
        ) : (
          <p>{t(`This was bought as a guest. Opening it signs you out of @${account!.username} on this device.`, `यह गेस्ट के रूप में ख़रीदा गया था। इसे खोलने पर इस डिवाइस से @${account!.username} साइन आउट हो जाएगा।`, `这是以访客身份购买的。打开后，此设备将退出 @${account!.username}。`)}</p>
        )}
        {account && !error ? (
          <button type="button" className="btn btn--primary" onClick={() => void open()}>
            {t('Open the order', 'ऑर्डर खोलें', '打开订单')}
          </button>
        ) : (
          <Link to="/" className="btn btn--primary">
            {t('Browse the store', 'स्टोर देखें', '去逛逛')}
          </Link>
        )}
      </section>
    </main>
  )
}
