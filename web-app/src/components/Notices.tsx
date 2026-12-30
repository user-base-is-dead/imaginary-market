import { Link } from 'react-router'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { call } from '../api'
import { useLocale } from '../state/locale'
import Icon from './Icon'
import './Notices.css'

type Notice = {
  kind: 'activity' | 'product_release'
  target: string
  store_id: string | null
  product_slug: string | null
  id: string
  at: string
  subject: string
  detail: string
  seen: boolean
}
export default function Notices() {
  const { t } = useLocale()
  const [rows, setRows] = useState<Notice[]>([])
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const unread = rows.filter((r) => !r.seen).length
  useEffect(() => {
    const ctrl = new AbortController()
    const load = () =>
      call<{ rows: Notice[] }>('GET', '/notices', undefined, ctrl.signal)
        .then((r) => {
          setRows(r.rows)
          setError('')
        })
        .catch((e) => {
          if (!ctrl.signal.aborted) setError(e.message)
        })
    void load()
    const timer = setInterval(() => {
      if (!document.hidden) void load()
    }, 45000)
    return () => {
      clearInterval(timer)
      ctrl.abort()
    }
  }, [revision])
  async function read() {
    try {
      await call('POST', '/notices', { through: String(rows[0].id) })
      setRevision((n) => n + 1)
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <>
      <button
        type="button"
        className="hdr__action notice-bell"
        aria-label={`Notifications, ${unread} unread`}
        onClick={() => {
          dialog.current?.showModal()
          setRevision((n) => n + 1)
        }}
      >
        <Icon name="bell" />
        {unread > 0 && <span className="hdr__badge">{unread}</span>}
      </button>
      {typeof document !== 'undefined' &&
        createPortal(
          <dialog ref={dialog} className="notices" aria-label="Notifications">
            <header>
              <h2>Notifications</h2>
              <button type="button" aria-label="Close" onClick={() => dialog.current?.close()}>
                <Icon name="x" />
              </button>
            </header>
            {error && <p role="alert">{error}</p>}
            {!rows.length && !error && <p>No notices yet.</p>}
            {unread > 0 && (
              <button className="slink" onClick={read}>
                Mark all as read
              </button>
            )}
            {rows.map((r) => (
              <article key={r.id} className={r.seen ? '' : 'unread'}>
                <small>{new Date(r.at).toLocaleString()}</small>
                <h3>{r.kind === 'product_release' ? t(`New from ${r.subject}`, `${r.subject} का नया प्रोडक्ट`, `${r.subject} 上新了`) : r.subject}</h3>
                <p>{r.detail}</p>
                {r.kind === 'product_release' ? (
                  r.product_slug ? (
                    <Link className="slink" to={'/p/' + r.product_slug} onClick={() => dialog.current?.close()}>
                      {t('View product', 'प्रोडक्ट देखें', '查看商品')}
                    </Link>
                  ) : (
                    <small>{t('Currently unavailable', 'अभी उपलब्ध नहीं है', '暂时不可用')}</small>
                  )
                ) : r.store_id && (
                  <Link className="slink" to={'/sell/products/' + r.target + '?store=' + r.store_id} onClick={() => dialog.current?.close()}>
                    Open listing
                  </Link>
                )}
              </article>
            ))}
          </dialog>,
          document.body,
        )}
    </>
  )
}
