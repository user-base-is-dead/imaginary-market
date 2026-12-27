import { useEffect, useRef, useState } from 'react'
import { categoriesLoaded, loadCategories } from '../lib/categories'
import { refreshPage, retry, useDown, useReconnects } from '../lib/connection'
import Spinner from '../chats/components/Spinner/Spinner.jsx'
import { useLocale } from '../state/locale'
import './Connection.css'

/** "Try again": the same button and ring as in Chats, Wallet and the Android app. */
export function RetryButton() {
  const { t } = useLocale()
  const [busy, setBusy] = useState(false)
  const here = useRef(true)
  useEffect(() => {
    here.current = true
    return () => void (here.current = false)
  }, [])
  const again = async () => {
    setBusy(true)
    await refreshPage()
    if (here.current) setBusy(false)
  }
  return (
    <button type="button" className="btn btn--primary retry" data-filled disabled={busy} aria-busy={busy} onClick={() => void again()}>
      {busy ? <Spinner size={20} /> : t('Try again', 'फिर कोशिश करें', '重试')}
    </button>
  )
}

/** A small notice under the header while the server can't be reached. The page itself stays as it was. */
export default function Connection() {
  const { t } = useLocale()
  const down = useDown()
  const reconnects = useReconnects()
  const [back, setBack] = useState(false)

  useEffect(() => {
    if (reconnects && !categoriesLoaded()) void loadCategories(true)
  }, [reconnects])
  useEffect(() => {
    if (!down) return
    // leaving the "down" state says so for a moment
    return () => setBack(true)
  }, [down])
  useEffect(() => {
    if (!back) return
    const id = window.setTimeout(() => setBack(false), 2500)
    return () => window.clearTimeout(id)
  }, [back])

  return (
    <div className="conn" role="status">
      {down ? (
        <div className="conn__pill">
          <i aria-hidden="true" />
          {t('Can’t reach the server. Reconnecting…', 'सर्वर से संपर्क नहीं हो रहा। फिर से जोड़ रहे हैं…', '无法连接服务器，正在重新连接…')}
          <button type="button" onClick={retry}>
            {t('Try now', 'अभी कोशिश करें', '立即重试')}
          </button>
        </div>
      ) : back ? (
        <div className="conn__pill is-back">
          <i aria-hidden="true" />
          {t('Back online', 'फिर से जुड़ गए', '已恢复连接')}
        </div>
      ) : null}
    </div>
  )
}
