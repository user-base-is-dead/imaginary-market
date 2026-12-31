import { Link } from 'react-router'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { SITE_CHANGED } from '../lib/connection'
import { createPortal } from 'react-dom'
import { call } from '../api'
import { isNewAlert, markAlertsSeen, useAppUpdate } from '../chats/utils/appUpdate.js'
import { inApp, tellApp } from '../lib/host'
import { useLocale } from '../state/locale'
import Icon from './Icon'
import './Notices.css'

type Section = 'actions' | 'stores' | 'updates'
type Notice = {
  section: Section
  target: string
  store_id: string | null
  own_store: string | null
  store_chat: boolean
  product_slug: string | null
  id: string
  at: string
  subject: string
  detail: string
  seen: boolean
}

const tabs: Section[] = ['actions', 'stores', 'updates']
const changed = 'im-notices-changed'
function subscribe(fn: () => void) {
  window.addEventListener('im-native-inbox', fn)
  return () => window.removeEventListener('im-native-inbox', fn)
}
function Bell({ count, open }: { count: number; open: () => void }) {
  const { t } = useLocale()
  const title = t('Notifications', 'सूचनाएँ', '通知')
  return (
    <button type="button" className="hdr__action notice-bell" title={title} aria-label={title + ', ' + count} aria-haspopup="dialog" onClick={open}>
      <Icon name="bell" />
      {count > 0 && <span className="hdr__badge">{count > 99 ? '99+' : count}</span>}
    </button>
  )
}

export default function Notices() {
  // Older Android builds and browsers still have the full web inbox.
  const count = useSyncExternalStore(
    subscribe,
    () => (inApp ? window.marketInboxCount : undefined),
    () => undefined,
  )
  return count === undefined ? <WebInbox /> : <Bell count={count} open={() => tellApp({ event: 'inbox' })} />
}

function WebInbox() {
  const { t } = useLocale()
  const { alerts, unread, seenAt, available } = useAppUpdate()
  const [rows, setRows] = useState<Notice[]>([])
  const [error, setError] = useState('')
  const [tab, setTab] = useState<Section>('actions')
  const [revision, refresh] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const labels = {
    actions: t('Actions', 'कार्रवाई', '待处理'),
    stores: t('Stores', 'स्टोर', '店铺'),
    updates: t('Updates', 'अपडेट', '更新'),
  }
  const count = (section: Section) => rows.filter((r) => r.section === section && !r.seen).length + (section === 'updates' ? unread : 0)
  useEffect(() => {
    let ctrl: AbortController | undefined
    const load = () => {
      if (document.hidden) return
      ctrl?.abort()
      const request = (ctrl = new AbortController())
      call<{ rows: Notice[] }>('GET', '/notices', undefined, request.signal)
        .then((r) => {
          if (!request.signal.aborted) {
            setRows(r.rows)
            setError('')
          }
        })
        .catch((e) => {
          if (!request.signal.aborted) setError(e.message)
        })
    }
    const sync = (e: StorageEvent) => {
      if (e.key === changed) load()
    }
    load()
    const timer = setInterval(load, 30000)
    document.addEventListener('visibilitychange', load)
    window.addEventListener('focus', load)
    window.addEventListener(SITE_CHANGED, load)
    window.addEventListener('storage', sync)
    return () => {
      clearInterval(timer)
      ctrl?.abort()
      document.removeEventListener('visibilitychange', load)
      window.removeEventListener('focus', load)
      window.removeEventListener(SITE_CHANGED, load)
      window.removeEventListener('storage', sync)
    }
  }, [revision])
  const list = rows.filter((r) => r.section === tab)
  async function read() {
    try {
      if (list.length) await call('POST', '/notices', { section: tab, through: String(list[0].id) })
      if (tab === 'updates') markAlertsSeen()
      refresh((n) => n + 1)
      try {
        localStorage.setItem(changed, String(Date.now()))
      } catch {
        /* Storage can be disabled. */
      }
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const items = list.map((r) => ({
    id: 'account-' + r.id,
    at: Date.parse(r.at),
    fresh: !r.seen,
    title: tab === 'stores' ? t(`New from ${r.subject}`, `${r.subject} का नया प्रोडक्ट`, `${r.subject} 上新了`) : r.subject,
    body: r.detail,
    path: r.product_slug
      ? '/p/' + r.product_slug
      : r.store_id
        ? '/sell/products/' + r.target + '?store=' + r.store_id
        : r.own_store
          ? (r.store_chat ? '/sell/chat?store=' : '/sell?store=') + r.own_store
          : null,
    label: r.product_slug
      ? t('View product', 'प्रोडक्ट देखें', '查看商品')
      : r.store_chat
        ? t('Open store chat', 'स्टोर चैट खोलें', '打开店铺聊天')
        : r.own_store
          ? t('Open store', 'स्टोर खोलें', '查看店铺')
          : t('Open listing', 'लिस्टिंग खोलें', '查看商品'),
  }))
  if (tab === 'updates')
    for (const a of alerts) items.push({ id: a.id, at: a.at, title: a.title, body: a.body, fresh: isNewAlert(a, seenAt), path: null, label: '' })
  return (
    <>
      <Bell
        count={tabs.reduce((n, k) => n + count(k), 0)}
        open={() => {
          setTab(tabs.find((k) => count(k)) ?? tabs.find((k) => rows.some((r) => r.section === k)) ?? 'updates')
          dialog.current?.showModal()
          refresh((n) => n + 1)
        }}
      />
      {typeof document !== 'undefined' &&
        createPortal(
          <dialog ref={dialog} className="notices" aria-labelledby="notice-title">
            <header>
              <h2 id="notice-title">{t('Notifications', 'सूचनाएँ', '通知')}</h2>
              <button type="button" aria-label={t('Close', 'बंद करें', '关闭')} onClick={() => dialog.current?.close()}>
                <Icon name="x" />
              </button>
            </header>
            <div className="notice-tabs">
              {tabs.map((k) => (
                <button type="button" key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>
                  {labels[k]}
                  {count(k) > 0 && <b>{count(k)}</b>}
                </button>
              ))}
            </div>
            {error && <p role="alert">{error}</p>}
            {count(tab) > 0 && (
              <button className="slink" onClick={read}>
                {t('Mark section as read', 'इस खंड को पढ़ा हुआ मानें', '本栏全部标为已读')}
              </button>
            )}
            {tab === 'updates' && available && (
              <button className="btn btn--ghost" onClick={() => window.location.reload()}>
                Update
              </button>
            )}
            {!items.length && !error && (
              <p className="notice-empty">
                {tab === 'actions'
                  ? t('Nothing needs your attention.', 'अभी कोई कार्रवाई ज़रूरी नहीं है।', '暂无待处理事项。')
                  : tab === 'stores'
                    ? t(
                        'New products from stores you follow will appear here.',
                        'फ़ॉलो किए स्टोर के नए प्रोडक्ट यहाँ दिखेंगे।',
                        '关注店铺的新品会显示在这里。',
                      )
                    : t('No updates yet.', 'अभी कोई अपडेट नहीं है।', '暂无更新。')}
              </p>
            )}
            {items
              .sort((a, b) => b.at - a.at)
              .map((item) => (
                <article key={item.id} className={item.fresh ? 'unread' : ''}>
                  <small>{new Date(item.at).toLocaleString()}</small>
                  <h3>{item.title}</h3>
                  <p>{item.body}</p>
                  {item.path ? (
                    <Link className="slink" to={item.path} onClick={() => dialog.current?.close()}>
                      {item.label}
                    </Link>
                  ) : (
                    tab === 'stores' && <small>{t('Currently unavailable', 'अभी उपलब्ध नहीं है', '暂时不可用')}</small>
                  )}
                </article>
              ))}
          </dialog>,
          document.body,
        )}
    </>
  )
}
