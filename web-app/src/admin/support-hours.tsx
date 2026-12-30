import { useEffect, useRef, useState, type FormEvent } from 'react'
import { call } from '../api'
import type { SupportSettings, SupportStatus } from '../api/types'
import { clock, useSupportStatus } from '../lib/support'
import { useStore } from '../state/store'
import { useAdmin } from './AdminApp'
import Icon from '../components/Icon'
import './market.css'

type Reply = { settings: SupportSettings; status: SupportStatus }
const PATH = '/admin/support/settings'

/** Online or offline: switched by hand, or following a daily schedule. The hours can be shown in both cases. */
export function SupportAvailability({ onSaved }: { onSaved?: () => unknown }) {
  const { handle } = useAdmin()
  const { toast } = useStore()
  const [data, setData] = useState<Reply | null>(null)
  const [draft, setDraft] = useState<SupportSettings | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  // Another admin, or the schedule, may switch it: read again as soon as that happens.
  const live = useSupportStatus()?.online
  useEffect(() => {
    const read = () => void call<Reply>('GET', PATH).then(setData, (e) => handle(e))
    read()
  }, [handle, live])
  if (!data) return <div className="sup-now" />
  const { settings, status } = data
  const auto = settings.mode === 'auto'

  const save = async (next: SupportSettings) => {
    setBusy(true)
    setError('')
    try {
      setData(await call<Reply>('PUT', PATH, next))
      dialog.current?.close()
      void onSaved?.()
      return true
    } catch (e) {
      const message = handle(e)
      setError(message)
      if (!dialog.current?.open) toast({ title: message, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (draft && (await save(draft))) toast({ title: 'Support hours saved', tone: 'success' })
  }
  const set = (part: Partial<SupportSettings>) => setDraft((d) => d && { ...d, ...part })

  return (
    <div className="sup-now">
      <span className="sup-now__state" role="status">
        <i className={'live-dot' + (status.online ? ' is-on' : '')} aria-hidden="true" />
        {status.online ? 'Online' : 'Offline'}
        {auto && (
          <small>
            Automatic, {clock(settings.from)} to {clock(settings.to)}
          </small>
        )}
      </span>
      {!auto && (
        <label className="adm-switch">
          <input type="checkbox" role="switch" aria-label="Show support as online" checked={settings.online} disabled={busy} onChange={(e) => save({ ...settings, online: e.target.checked })} />
          <span className="adm-switch__track" aria-hidden="true" />
        </label>
      )}
      <button
        type="button"
        className="adm-btn adm-btn--ghost adm-btn--sm"
        onClick={() => {
          setDraft(settings)
          setError('')
          dialog.current?.showModal()
        }}
      >
        <Icon name="clock" size={16} /> Hours
      </button>
      <dialog
        ref={dialog}
        className="adm-detail sup-hours"
        aria-label="Support hours"
        onClose={() => setDraft(null)}
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close()
        }}
      >
        {draft && (
          <>
            <header className="adm-card__head">
              <h2>Support hours</h2>
              <button type="button" aria-label="Close" onClick={() => dialog.current?.close()}>
                <Icon name="x" />
              </button>
            </header>
            <form onSubmit={submit}>
              <fieldset className="sup-mode">
                <legend>When do customers see you as online?</legend>
                <label>
                  <input type="radio" name="mode" checked={draft.mode === 'manual'} onChange={() => set({ mode: 'manual' })} />
                  <span>
                    <b>I switch it myself</b>
                    <small>Use the switch on the support page.</small>
                  </span>
                </label>
                <label>
                  <input type="radio" name="mode" checked={draft.mode === 'auto'} onChange={() => set({ mode: 'auto' })} />
                  <span>
                    <b>Automatic, every day</b>
                    <small>Goes online and offline by the times below.</small>
                  </span>
                </label>
              </fieldset>
              <div className="fee-row">
                <label className="adm-field">
                  <span>Opens</span>
                  <input type="time" required value={draft.from} onChange={(e) => set({ from: e.target.value })} />
                </label>
                <label className="adm-field">
                  <span>Closes</span>
                  <input type="time" required value={draft.to} onChange={(e) => set({ to: e.target.value })} />
                </label>
                <label className="adm-field">
                  <span>Replies start</span>
                  <input type="time" required value={draft.repliesFrom} onChange={(e) => set({ repliesFrom: e.target.value })} />
                </label>
              </div>
              <label className="sup-show">
                <input type="checkbox" checked={draft.showHours} onChange={(e) => set({ showHours: e.target.checked })} />
                <span>
                  <b>Show these hours in the support window</b>
                  <small>India time. Separate from being online.</small>
                </span>
              </label>
              {draft.from && draft.to && draft.repliesFrom && (
                <p className="sup-preview">
                  <b>A customer who writes while you’re offline sees</b>
                  Your message has been forwarded. No customer executive is available right now.{' '}
                  {draft.showHours || draft.mode === 'auto' ? `You’ll get a reply between ${clock(draft.repliesFrom)} and ${clock(draft.to)}.` : 'We’ll reply here as soon as we’re back.'}
                </p>
              )}
              {error && (
                <p className="adm-error" role="alert">
                  {error}
                </p>
              )}
              <div className="creq__do">
                <button type="submit" className="adm-btn adm-btn--primary" disabled={busy}>
                  {busy ? 'Saving…' : 'Save hours'}
                </button>
                <button type="button" className="adm-btn adm-btn--ghost" onClick={() => dialog.current?.close()}>
                  Cancel
                </button>
              </div>
            </form>
          </>
        )}
      </dialog>
    </div>
  )
}

/** The name the customer sees in this one chat. Every new chat starts with a different one. */
export function AgentName({ id, name, onSaved }: { id: string; name: string; onSaved: () => unknown }) {
  const { admin, handle } = useAdmin()
  const [draft, setDraft] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const own = admin?.name?.trim() ?? ''
  const save = async (next?: string) => {
    setBusy(true)
    setError('')
    try {
      await call('POST', `/admin/support/${encodeURIComponent(id)}/agent`, next ? { name: next } : {})
      setDraft(null)
      await onSaved()
    } catch (e) {
      setError(handle(e))
    } finally {
      setBusy(false)
    }
  }
  if (draft === null)
    return (
      <div className="agent">
        <span>
          Replying as <b>{name || own.split(/\s+/)[0] || 'Support'}</b>
        </span>
        <button type="button" className="agent__link" onClick={() => setDraft(name)}>
          Change name
        </button>
      </div>
    )
  return (
    <form
      className="agent"
      onSubmit={(e) => {
        e.preventDefault()
        if (draft.trim()) void save(draft.trim())
      }}
    >
      <input value={draft} onChange={(e) => setDraft(e.target.value)} minLength={2} maxLength={40} required aria-label="Name the customer sees" autoFocus />
      <button type="submit" className="adm-btn adm-btn--primary adm-btn--sm" disabled={busy}>
        Use it
      </button>
      <button type="button" className="agent__link" disabled={busy} onClick={() => save()}>
        Random name
      </button>
      {own && (
        <button type="button" className="agent__link" disabled={busy} onClick={() => save(own)}>
          My name
        </button>
      )}
      <button type="button" className="agent__link" disabled={busy} onClick={() => setDraft(null)}>
        Cancel
      </button>
      {error && <span role="alert">{error}</span>}
    </form>
  )
}
