import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation } from 'react-router'
import { call } from '../api'
import { useReconnects } from '../lib/connection'
import { supportClosed, tellApp } from '../lib/host'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import type { SupportStatus } from '../api/types'
import { clock, useSupportStatus } from '../lib/support'
import { fromIndia, sameDay, zoneMark } from '../lib/zone'
import Icon from './Icon'
import PhoneField from './PhoneField'
import { Composer, History, TicketId, useSupportEvents, useSupportThread, type Status } from './SupportThread'
import './SupportChat.css'

/*
 * Live support, on every shop page. One shopper can have several chats, one per
 * problem: "Chats" holds the open and waiting ones (latest activity on top),
 * "Closed" the finished ones (latest closed on top). Support can reopen a
 * closed chat. The event stream refreshes everything within a moment.
 */

/** Opens Support, on one chat when its id is given. */
export const openSupport = (thread?: string) => window.dispatchEvent(new CustomEvent('im:open-support', { detail: thread }))
/** A chat was opened or closed elsewhere on this page, by sending something in for approval. */
export const supportMoved = () => window.dispatchEvent(new Event('im:support-moved'))

interface Row {
  id: string
  subject: string
  status: Status
  kind: 'support' | 'listing' | 'category'
  outcome: '' | 'approved' | 'declined'
  unread: number
  lastAt: string
  closedAt: string | null
  closeReason: string
  last: string | null
}

type View = { kind: 'list' } | { kind: 'thread'; id: string } | { kind: 'new' }

export default function SupportChat() {
  const { me } = useStore()
  return <Widget key={me?.user?.id ?? 'guest'} email={me?.user?.email ?? ''} />
}

/** The day's hours as one line, turned from India time into the viewer's. */
function useHours(status: SupportStatus | null) {
  const { t } = useLocale()
  const h = status?.hours
  if (!h) return null
  const [from, to, repliesFrom] = [h.from, h.to, h.repliesFrom].map((time) => clock(fromIndia(time)))
  return {
    line: t(`${from} to ${to}`, `${from} से ${to}`, `${from} 至 ${to}`) + zoneMark,
    replies: t(`between ${repliesFrom} and ${to}`, `${repliesFrom} से ${to} के बीच`, `${repliesFrom} 至 ${to} 之间`) + zoneMark,
  }
}

/** Nobody is there: say so, and say when the reply comes. `sent` after a message, otherwise as a heads-up. */
function Away({ status, sent }: { status: SupportStatus; sent?: boolean }) {
  const { t } = useLocale()
  const hours = useHours(status)
  return (
    <div className="schat__away" role="status">
      <Icon name={sent ? 'send' : 'clock'} size={18} />
      <p>
        {sent && <b>{t('Your message has been forwarded.', 'आपका संदेश आगे भेज दिया गया है।', '你的消息已转交客服。')} </b>}
        {t('No customer executive is available right now.', 'अभी कोई कस्टमर एग्ज़ीक्यूटिव उपलब्ध नहीं है।', '目前没有客服人员在线。')}{' '}
        {hours
          ? t(`You’ll get a reply ${hours.replies}.`, `आपको ${hours.replies} जवाब मिलेगा।`, `你将在 ${hours.replies}收到回复。`)
          : t('We’ll reply here as soon as we’re back.', 'लौटते ही हम यहीं जवाब देंगे।', '客服上线后会尽快在此回复。')}
      </p>
    </div>
  )
}

function Widget({ email }: { email: string }) {
  const { t, date } = useLocale()
  const { pathname, search } = useLocation()
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<View>({ kind: 'list' })
  const [tab, setTab] = useState<'active' | 'closed'>('active')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [listError, setListError] = useState('')
  const panel = useRef<HTMLElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const status = useSupportStatus(open)
  const hours = useHours(status)

  const refresh = useCallback(async () => {
    try {
      const r = await call<{ threads: Row[] }>('GET', '/support/threads')
      setRows(r.threads)
      setListError('')
    } catch (e) {
      setListError((e as Error).message)
    }
  }, [])

  const reconnects = useReconnects()
  useEffect(() => {
    void refresh()
  }, [refresh, reconnects])
  // Live updates for every chat of this shopper (badge, list order, new replies).
  // (While a chat is open, its own view listens instead: one connection at a time.)
  useSupportEvents(view.kind !== 'thread' && rows && rows.some((r) => r.status !== 'closed') ? '/support/chat' : null, refresh)

  // Support can start a chat too. Look when the shopper comes back to this tab, at most every half minute.
  useEffect(() => {
    let last = Date.now()
    const back = () => {
      if (document.hidden || Date.now() - last < 30_000) return
      last = Date.now()
      void refresh()
    }
    document.addEventListener('visibilitychange', back)
    window.addEventListener('focus', back)
    return () => {
      document.removeEventListener('visibilitychange', back)
      window.removeEventListener('focus', back)
    }
  }, [refresh])

  useEffect(() => {
    const show = (e: Event) => {
      const id = (e as CustomEvent<unknown>).detail
      if (typeof id === 'string') setView({ kind: 'thread', id })
      setOpen(true)
    }
    window.addEventListener('im:open-support', show)
    return () => window.removeEventListener('im:open-support', show)
  }, [])
  useEffect(() => {
    const moved = () => void refresh()
    window.addEventListener('im:support-moved', moved)
    return () => window.removeEventListener('im:support-moved', moved)
  }, [refresh])
  useEffect(() => {
    if (pathname === '/support' && !search) setOpen(true)
  }, [pathname, search])
  useEffect(() => {
    if (open) {
      panel.current?.focus({ preventScroll: true })
      void refresh()
    }
  }, [open, refresh])

  // Opened from the Android app's Chats or Wallet, closing it goes back there.
  useEffect(() => {
    if (!open) supportClosed()
  }, [open])

  const hide = () => {
    setOpen(false)
    toggle.current?.focus({ preventScroll: true })
  }

  const active = rows?.filter((r) => r.status !== 'closed') ?? []
  const closed = rows?.filter((r) => r.status === 'closed') ?? []
  const unread = rows?.reduce((n, r) => n + (r.unread || 0), 0) ?? 0
  const online = Boolean(status?.online)
  useEffect(() => tellApp({ event: 'support', online, unread }), [online, unread])
  const title = t('Customer support', 'कस्टमर सपोर्ट', '客服')
  const shown = tab === 'active' ? active : closed
  const when = (iso: string) => {
    return sameDay(iso, Date.now())
      ? date(iso, { hour: 'numeric', minute: '2-digit' })
      : date(iso, { day: 'numeric', month: 'short' })
  }
  const statusLabel: Record<Status, string> = {
    pending: t('Waiting', 'इंतज़ार', '等待中'),
    open: t('Open', 'चालू', '进行中'),
    closed: t('Closed', 'बंद', '已关闭'),
  }
  const labelOf = (r: Row) =>
    r.outcome === 'approved'
      ? t('Approved', 'मंज़ूर', '已通过')
      : r.outcome === 'declined'
        ? t('Declined', 'अस्वीकृत', '未通过')
        : statusLabel[r.status]

  return (
    <>
      <section
        className="schat"
        id="support-panel"
        ref={panel}
        hidden={!open}
        role="dialog"
        tabIndex={-1}
        aria-label={title}
        onKeyDown={(e) => {
          if (e.key === 'Escape') hide()
        }}
      >
        {view.kind === 'thread' ? (
          <ThreadView
            key={view.id}
            id={view.id}
            visible={open}
            status={status}
            onBack={() => {
              setView({ kind: 'list' })
              void refresh()
            }}
            onChanged={refresh}
            onHide={hide}
          />
        ) : view.kind === 'new' ? (
          <NewChat
            email={email}
            status={status}
            canCancel
            onCancel={() => setView({ kind: 'list' })}
            onCreated={(id) => {
              setTab('active')
              setView({ kind: 'thread', id })
              void refresh()
            }}
            onHide={hide}
          />
        ) : (
          <>
            <header className="schat__head">
              <span className="schat__glyph">
                <Icon name="headset" size={20} />
              </span>
              <div>
                <strong>{title}</strong>
                <small className="schat__state">
                  {status && <i className={'live-dot' + (status.online ? ' is-on' : '')} aria-hidden="true" />}
                  {!status ? '\u00a0' : status.online ? t('Online now', 'अभी ऑनलाइन', '在线') : t('Offline', 'ऑफ़लाइन', '离线')}
                  {status?.showHours && hours && <span>{hours.line}</span>}
                </small>
              </div>
              <button type="button" aria-label={t('Minimize chat', 'चैट छोटी करें', '最小化聊天')} onClick={hide}>
                <Icon name="x" size={18} />
              </button>
            </header>

            <div className="schat__tabs" role="tablist">
              {(
                [
                  ['active', t('Chats', 'चैट', '会话'), active.length],
                  ['closed', t('Closed', 'बंद', '已关闭'), closed.length],
                ] as const
              ).map(([k, label, n]) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'is-on' : ''} onClick={() => setTab(k)}>
                  {label} <span>{n}</span>
                </button>
              ))}
            </div>

            {status && !status.online && <Away status={status} />}

            {listError && (
              <div className="schat__error" role="alert">
                {listError}{' '}
                <button type="button" onClick={refresh}>
                  {t('Retry', 'फिर से कोशिश करें', '重试')}
                </button>
              </div>
            )}

            {rows === null ? (
              <p className="schat__notice">{t('Loading…', 'लोड हो रहा है…', '正在加载…')}</p>
            ) : tab === 'active' && !active.length ? (
              // Nothing open: the New chat button sits in the middle.
              <div className="schat__empty">
                <span className="schat__empty-icon">
                  <Icon name="headset" size={28} />
                </span>
                <h3>{t('How can we help?', 'हम कैसे मदद करें?', '需要什么帮助？')}</h3>
                <p>{t('Start a chat for each problem; support replies right here.', 'हर समस्या के लिए एक चैट शुरू करें; सपोर्ट यहीं जवाब देगा।', '每个问题开一个会话，客服会在这里回复。')}</p>
                <button type="button" className="schat__new-big" onClick={() => setView({ kind: 'new' })}>
                  <Icon name="plus" size={17} /> {t('New chat', 'नई चैट', '新会话')}
                </button>
              </div>
            ) : (
              <>
                {tab === 'active' && (
                  <button type="button" className="schat__new" onClick={() => setView({ kind: 'new' })}>
                    <Icon name="plus" size={18} /> {t('New chat', 'नई चैट', '新会话')}
                  </button>
                )}
                {shown.length ? (
                  <ul className="schat__list">
                    {shown.map((r) => (
                      <li key={r.id}>
                        <button type="button" className={`schat__row${r.unread ? ' is-unread' : ''}`} onClick={() => setView({ kind: 'thread', id: r.id })}>
                          <span className="schat__row-top">
                            <b>{r.subject}</b>
                            <time>{when(r.status === 'closed' && r.closedAt ? r.closedAt : r.lastAt)}</time>
                          </span>
                          <span className="schat__row-sub">
                            <span className={`schat__chip schat__chip--${r.outcome || r.status}`}>{labelOf(r)}</span>
                            <span className="schat__row-last">{r.status === 'closed' && r.closeReason ? r.closeReason : r.last || t('Photo', 'फ़ोटो', '照片')}</span>
                            {r.unread > 0 && <i>{r.unread}</i>}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="schat__notice">{t('No closed chats yet.', 'अभी कोई बंद चैट नहीं।', '暂无已关闭的会话。')}</p>
                )}
              </>
            )}
          </>
        )}
      </section>

      <button
        ref={toggle}
        type="button"
        aria-expanded={open}
        aria-controls="support-panel"
        aria-label={title}
        className="support-trigger"
        onClick={() => setOpen((v) => !v)}
      >
        {/* It looks the same open and closed: one press opens the chat, the next one closes it. */}
        <Icon name="headset" size={22} />
        <span>{t('Support', 'सपोर्ट', '客服')}</span>
        {status?.online && <i className="live-dot is-on" role="img" aria-label={t('Online now', 'अभी ऑनलाइन', '在线')} />}
        {unread > 0 && <b>{unread}</b>}
      </button>
    </>
  )
}

function ThreadView({
  id,
  visible,
  status,
  onBack,
  onChanged,
  onHide,
}: {
  id: string
  visible: boolean
  status: SupportStatus | null
  onBack: () => void
  onChanged: () => void
  onHide: () => void
}) {
  const { t, date } = useLocale()
  const feed = useSupportThread('/support/chat', visible, id)
  const { thread } = feed
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  useSupportEvents(thread && thread.status !== 'closed' ? '/support/chat' : null, feed.pull)

  // Reading clears this chat's unread count; tell the list.
  useEffect(() => {
    if (feed.messages.length) onChanged()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feed.messages.length])

  const closeMine = async () => {
    setBusy(true)
    try {
      await call('POST', '/support/chat/close', { threadId: id })
      setConfirm(false)
      await feed.pull()
      onChanged()
    } catch {
      void feed.pull()
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <header className="schat__head schat__head--thread">
        <button type="button" data-back aria-label={t('All chats', 'सभी चैट', '全部会话')} onClick={onBack}>
          <Icon name="chevronLeft" size={20} />
        </button>
        <div>
          <strong title={thread?.subject}>{thread?.subject ?? '…'}</strong>
          <TicketId id={id} />
        </div>
        <button type="button" aria-label={t('Minimize chat', 'चैट छोटी करें', '最小化聊天')} onClick={onHide}>
          <Icon name="x" size={18} />
        </button>
      </header>
      {feed.error && (
        <div className="schat__error" role="alert">
          {feed.error}{' '}
          <button type="button" onClick={feed.pull}>
            {t('Retry', 'फिर से कोशिश करें', '重试')}
          </button>
        </div>
      )}
      <History feed={feed}>
        {thread && thread.status !== 'closed' && status && !status.online && feed.messages.at(-1)?.fromAdmin === false && <Away status={status} sent />}
        {thread?.status === 'pending' && status?.online && (
          <div role="status" className="schat__notice">
            <strong>{thread.kind === 'support' ? t('Waiting for support', 'सपोर्ट का इंतज़ार', '等待客服') : t('Waiting for approval', 'मंज़ूरी का इंतज़ार', '等待审核')}</strong>
            <p>{t('Add anything else below. You can close this window; your chat stays here.', 'नीचे और कुछ भी लिखें। विंडो बंद कर सकते हैं; चैट यहीं रहेगी।', '可以在下方补充信息。关闭窗口后会话仍会保留。')}</p>
          </div>
        )}
        {thread?.status === 'closed' && (
          <div className="schat__reason">
            <strong>
              {thread.outcome === 'approved'
                ? t('Approved', 'मंज़ूर', '已通过')
                : thread.outcome === 'declined'
                  ? t('Declined', 'अस्वीकृत', '未通过')
                  : thread.closeReason
                    ? t('Reason for closing', 'बंद होने का कारण', '关闭原因')
                    : t('Closed', 'बंद', '已关闭')}
            </strong>
            {thread.closeReason && <p>{thread.closeReason}</p>}
            {thread.closedAt && <time dateTime={thread.closedAt}>{date(thread.closedAt, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</time>}
          </div>
        )}
      </History>
      {thread && thread.status !== 'closed' && (
        <>
          {thread.expiresAt && (
            <small className="schat__expiry">
              {t('Closes if inactive until', 'निष्क्रिय रहने पर बंद होगी', '无活动时关闭于')}{' '}
              {date(thread.expiresAt, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
              {' · '}
              {confirm ? (
                <>
                  <button type="button" className="schat__link" disabled={busy} onClick={closeMine}>
                    {t('Yes, close it', 'हाँ, बंद करें', '确认关闭')}
                  </button>{' '}
                  <button type="button" className="schat__link" onClick={() => setConfirm(false)}>
                    {t('Keep open', 'खुली रखें', '保持打开')}
                  </button>
                </>
              ) : (
                <button type="button" className="schat__link" onClick={() => setConfirm(true)}>
                  {t('Problem solved? Close chat', 'समस्या हल? चैट बंद करें', '问题已解决？关闭会话')}
                </button>
              )}
            </small>
          )}
          <Composer key={thread.id} feed={feed} />
        </>
      )}
      {thread?.status === 'closed' && (
        <footer className="schat__closed" role="status">
          {t('Your chat has been closed', 'आपकी चैट बंद कर दी गई है', '您的会话已关闭')}
        </footer>
      )}
    </>
  )
}

function NewChat({
  email,
  status,
  canCancel,
  onCancel,
  onCreated,
  onHide,
}: {
  email: string
  status: SupportStatus | null
  canCancel: boolean
  onCancel: () => void
  onCreated: (id: string) => void
  onHide: () => void
}) {
  const { t } = useLocale()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (pending) return
    setError('')
    setPending(true)
    const data = Object.fromEntries(new FormData(e.currentTarget))
    try {
      const r = await call<{ thread: { id: string } }>('POST', '/support/chat/request', data)
      onCreated(r.thread.id)
    } catch (x) {
      setError((x as Error).message)
    } finally {
      setPending(false)
    }
  }
  return (
    <>
      <header className="schat__head schat__head--thread">
        {canCancel && (
          <button type="button" data-back aria-label={t('All chats', 'सभी चैट', '全部会话')} onClick={onCancel}>
            <Icon name="chevronLeft" size={20} />
          </button>
        )}
        <div>
          <strong>{t('New chat', 'नई चैट', '新会话')}</strong>
          <small>{t('One chat per problem helps us answer faster', 'हर समस्या की अलग चैट से जवाब जल्दी मिलता है', '每个问题单独开会话，回复更快')}</small>
        </div>
        <button type="button" aria-label={t('Minimize chat', 'चैट छोटी करें', '最小化聊天')} onClick={onHide}>
          <Icon name="x" size={18} />
        </button>
      </header>
      <form className="schat__request" onSubmit={submit}>
        <div className="schat__fields">
          {status && !status.online && <Away status={status} />}
          <label>
            {t('Subject', 'विषय', '主题')}
            <input name="subject" required minLength={3} maxLength={120} placeholder={t('Write your subject', 'अपना विषय लिखें', '填写主题')} autoFocus />
          </label>
          <label>
            {t('What happened?', 'क्या हुआ?', '发生了什么？')}
            <textarea name="reason" required minLength={10} maxLength={2000} rows={3} placeholder={t('Write your message', 'अपना संदेश लिखें', '填写内容')} />
          </label>
          <label>
            {t('Contact email', 'संपर्क ईमेल', '联系邮箱')}
            <input name="contactEmail" type="email" autoComplete="email" defaultValue={email} required maxLength={254} />
          </label>
          <PhoneField label={t('Backup phone', 'बैकअप नंबर', '备用电话')} name="phone" />
          {error && (
            <span className="schat__error" role="alert">
              {error}
            </span>
          )}
        </div>
        <footer className="schat__actions">
          {canCancel && (
            <button type="button" className="btn btn--ghost" onClick={onCancel}>
              {t('Cancel', 'रद्द करें', '取消')}
            </button>
          )}
          <button type="submit" className="btn btn--primary" disabled={pending}>
            {pending ? t('Starting…', 'शुरू हो रही है…', '正在创建…') : t('Start chat', 'चैट शुरू करें', '开始会话')}
          </button>
        </footer>
      </form>
    </>
  )
}
