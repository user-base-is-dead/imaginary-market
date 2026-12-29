import { useEffect, useState } from 'react'
import { call } from '../api'
import { useRateFeed } from '../state/locale'
import Icon from './Icon'
import './ListingTools.css'

export function PriceEntry({ value, change, field }: { value: string; change: (v: string) => void; field: string }) {
  const { rates } = useRateFeed()
  const [editing, setEditing] = useState<{ code: string; text: string; rate: number }>()
  return (
    <div className="quote-fields" data-field={field}>
      {(['USD', 'USDT', 'INR', 'CNY'] as const).map((code) => {
        const rate = code === 'INR' ? 1 : rates?.inrPerUnit[code]
        const current = editing?.code === code ? editing : null
        return (
          <label key={code}>
            <span>{code}</span>
            <input
              aria-label={'Price in ' + code}
              inputMode="decimal"
              disabled={!rate}
              placeholder={rate ? '0' : 'Unavailable'}
              value={current ? current.text : rate && value ? (Number(value) / rate).toFixed(code === 'INR' ? 0 : code === 'USDT' ? 4 : 2) : ''}
              onFocus={(e) => {
                setEditing({ code, text: e.target.value, rate: rate! })
                e.target.select()
              }}
              onBlur={() => setEditing(undefined)}
              onChange={(e) => {
                const text = e.target.value.replace(',', '.')
                if (!/^\d{0,9}(\.\d{0,4})?$/.test(text)) return
                const base = current?.rate ?? rate!
                setEditing({ code, text, rate: base })
                change(text && text !== '.' ? String(Math.round(Number(text) * base)) : '')
              }}
            />
          </label>
        )
      })}
    </div>
  )
}

export function StockBoxes({ name, entries, change }: { name: string; entries: string[]; change: (entries: string[]) => void }) {
  const [qty, setQty] = useState('1')
  function resize(n: number) {
    if (n < 1 || n > 100 || !Number.isInteger(n)) return
    if (entries.slice(n).some((v) => v.trim())) return
    change(Array.from({ length: n }, (_, i) => entries[i] ?? ''))
  }
  return (
    <div className="units">
      <b>
        {name} · {entries.filter((v) => v.trim()).length} ready to add
      </b>
      <div className="unit-controls">
        <label>
          Quantity <input type="number" min={1} max={100} value={qty} onChange={(e) => setQty(e.target.value)} />
        </label>
        <button type="button" className="btn btn--ghost" disabled={entries.slice(Number(qty)).some((v) => v.trim())} onClick={() => resize(Number(qty))}>
          Set boxes
        </button>
        <button type="button" className="btn btn--ghost" disabled={entries.length >= 100} onClick={() => resize(entries.length + 1)}>
          <Icon name="plus" size={16} /> Add one
        </button>
      </div>
      <p className="muted">
        One complete delivery per box. Only the buyer receives it after payment confirmation. Empty boxes are skipped. Save up to 100 at once.
      </p>
      <div className="unit-scroll">
        {entries.map((entry, i) => (
          <label className="field" key={i}>
            <span>#{i + 1}</span>
            <textarea
              autoComplete="off"
              spellCheck={false}
              rows={3}
              maxLength={4000}
              placeholder="Code, login or redemption instructions"
              value={entry}
              onChange={(e) => change(entries.map((v, j) => (i === j ? e.target.value : v)))}
            />
          </label>
        ))}
      </div>
    </div>
  )
}

type Message = { id: string; staff: boolean; message: string; at: string }
export function ReviewChat({ id, admin = false }: { id: string; admin?: boolean }) {
  const path = (admin ? '/admin/listing-review/messages/' : '/seller/listing-review/') + id
  const [messages, setMessages] = useState<Message[]>([])
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [revision, refresh] = useState(0)
  useEffect(() => {
    const ctrl = new AbortController()
    const load = () =>
      call<{ messages: Message[] }>('GET', path, undefined, ctrl.signal)
        .then((r) => setMessages(r.messages))
        .catch((e) => {
          if (!ctrl.signal.aborted) setError(e.message)
        })
    void load()
    const timer = setInterval(() => {
      if (!document.hidden) void load()
    }, 15000)
    return () => {
      clearInterval(timer)
      ctrl.abort()
    }
  }, [path, revision])
  async function send() {
    setBusy(true)
    try {
      await call('POST', path, { message: text })
      setError('')
      setText('')
      refresh((n) => n + 1)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="listing-chat">
      <b>Listing review chat</b>
      {!messages.length && <small>Ask about this listing here. Keep delivery details private.</small>}
      <div className="listing-log">
        {messages
          .slice()
          .reverse()
          .map((m) => (
            <article key={m.id} className={m.staff ? 'staff' : ''}>
              <small>
                {m.staff ? 'Admin' : 'Seller'} · {new Date(m.at).toLocaleString()}
              </small>
              <p>{m.message}</p>
            </article>
          ))}
      </div>
      <textarea
        aria-label="Review message"
        placeholder={admin ? 'Ask the seller a question' : 'Message the reviewer'}
        value={text}
        disabled={busy}
        maxLength={2000}
        onChange={(e) => setText(e.target.value)}
      />
      {error && <p role="alert">{error}</p>}
      <button type="button" className={admin ? 'adm-btn adm-btn--ghost' : 'btn btn--ghost'} disabled={busy || !text.trim()} onClick={send}>
        Send message
      </button>
    </div>
  )
}
