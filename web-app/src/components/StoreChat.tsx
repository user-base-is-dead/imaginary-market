import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { StoreEntry } from '../api/types'
import { chatId } from '../lib/storeChat'
import { useLocale } from '../state/locale'
import { enterSends } from './ChatParts'
import Icon from './Icon'
import './SupportThread.css'
import './StoreChat.css'

/** The chat's number, copied with one press. */
export function StoreChatId({ storeId }: { storeId: string }) {
  const { t } = useLocale()
  const [copied, setCopied] = useState(false)
  const id = chatId(storeId)
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1800)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <button
      type="button"
      className="st-id"
      aria-label={t('Copy chat ID', 'चैट आईडी कॉपी करें', '复制会话编号') + ' ' + id}
      onClick={() => void navigator.clipboard?.writeText(id).then(() => setCopied(true), () => undefined)}
    >
      {copied ? t('Copied', 'कॉपी किया', '已复制') : id}
      <Icon name={copied ? 'check' : 'copy'} size={13} />
    </button>
  )
}

/** The whole history of a store's chat, seen from one of its two sides. */
export function StoreLog({ application, entries, side, seller, children }: { application: string; entries: StoreEntry[]; side: 'admin' | 'seller'; /** the seller's @name, for the admin */ seller?: string; children?: ReactNode }) {
  const { t, date } = useLocale()
  const box = useRef<HTMLDivElement>(null)
  const sticky = useRef(true)
  useLayoutEffect(() => {
    if (sticky.current && box.current) box.current.scrollTop = box.current.scrollHeight
  }, [entries.length])
  const events = {
    approved: t('Store approved', 'स्टोर मंज़ूर हुआ', '店铺已通过审核'),
    rejected: t('Application turned down', 'आवेदन अस्वीकृत हुआ', '申请未通过'),
    suspended: t('Store suspended', 'स्टोर रोक दिया गया', '店铺已停用'),
    reopened: t('Store open again', 'स्टोर फिर से खुल गया', '店铺已重新开放'),
    answered: 'Marked as answered',
    again: t('Application opened again', 'आवेदन फिर से खोला गया', '申请已重新打开'),
  }
  const tags: Partial<Record<NonNullable<StoreEntry['kind']>, string>> = {
    appeal: t('Appeal', 'अपील', '申诉'),
    kept: t('Appeal answered: stays suspended', 'अपील का जवाब: स्टोर रुका रहेगा', '申诉答复：维持停用'),
  }
  const when = (at: string) => (
    <time dateTime={at}>{date(at, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</time>
  )
  const lines: { by: 'admin' | 'seller'; text: string; at?: string; tag?: string; event?: string }[] = [
    ...(application ? [{ by: 'seller' as const, text: application, tag: t('Application', 'आवेदन', '申请') }] : []),
    // What an admin ticks off for themself is no news for the seller.
    ...entries.filter((m) => side === 'admin' || m.kind !== 'answered').map((m) =>
      m.by === 'event' ? { by: 'admin' as const, text: m.text, at: m.at, event: events[m.kind as keyof typeof events] } : { by: m.by, text: m.text, at: m.at, tag: m.kind && tags[m.kind] },
    ),
  ]
  return (
    <div
      className="st-log"
      role="log"
      aria-live="polite"
      ref={box}
      onScroll={(e) => {
        const el = e.currentTarget
        sticky.current = el.scrollHeight - el.scrollTop - el.clientHeight < 55
      }}
    >
      {lines.map((m, i) =>
        m.event ? (
          <div key={i} className="stc-event">
            <b>{m.event}</b>
            {m.text && <span>{m.text}</span>}
            {m.at && when(m.at)}
          </div>
        ) : (
          <article key={i} className={'st-line' + (m.by === side ? ' st-line--sent' : '')}>
            {m.tag && <span className="stc-tag">{m.tag}</span>}
            <p>{m.text}</p>
            <small>
              <span>{m.by === side ? t('You', 'आप', '你') : m.by === 'admin' ? 'imaginary' : '@' + seller}</span>
              {m.at && when(m.at)}
            </small>
          </article>
        ),
      )}
      {!lines.length && <p className="stc-none">{side === 'admin' ? 'No messages yet. Write to the seller below.' : t('No messages yet. Ask us anything about your store.', 'अभी कोई संदेश नहीं। अपने स्टोर के बारे में कुछ भी पूछें।', '还没有消息。有关店铺的问题都可以在这里问我们。')}</p>}
      {children}
    </div>
  )
}

/** One box to write in. The text stays when sending fails. */
export function StoreWrite({ send, label, placeholder, action, autoFocus }: { send: (text: string) => Promise<unknown>; label: string; placeholder: string; action?: string; autoFocus?: boolean }) {
  const { t } = useLocale()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (busy || !text.trim()) return
    setBusy(true)
    setError('')
    try {
      await send(text.trim())
      setText('')
    } catch (x) {
      setError((x as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="st-compose" onSubmit={submit}>
      {error && <p role="alert">{error}</p>}
      <textarea
        rows={1}
        maxLength={1000}
        enterKeyHint="enter"
        aria-label={label}
        placeholder={placeholder}
        value={text}
        autoFocus={autoFocus}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && enterSends()) void submit(e)
        }}
      />
      <button type="submit" disabled={busy || !text.trim()}>
        {action ?? t('Send', 'भेजें', '发送')}
        <Icon name="send" className="ci-plain" size={18} />
      </button>
    </form>
  )
}
