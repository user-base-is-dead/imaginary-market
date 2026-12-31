import { useEffect, useRef, useState, type FormEvent } from 'react'
import { adminApi } from '../api'
import type { AdminUser } from '../api/types'
import Icon from '../components/Icon'
import { useStore } from '../state/store'
import { useAdmin } from './AdminApp'
import './categories.css'

/*
 * Accounts made by an admin. There is one kind of account: the email and
 * password set here sign in to the shop, and with the Admin role the very
 * same login opens this panel too.
 */

const handleOf = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 20)

/** A strong random password the admin can copy and hand over. */
function makePassword() {
  const abc = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(14))
  return Array.from(bytes, (b) => abc[b % abc.length]).join('')
}

function PasswordField({ value, onChange, label, required }: { value: string; onChange: (v: string) => void; label: string; required?: boolean }) {
  const [shown, setShown] = useState(false)
  const { toast } = useStore()
  return (
    <label className="adm-field">
      <span>{label}</span>
      <span className="acc-pass">
        <input
          type={shown ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required={required}
          minLength={value || required ? 8 : undefined}
          maxLength={200}
          autoComplete="new-password"
          placeholder={required ? 'At least 8 characters' : 'Leave empty to keep the current one'}
        />
        <button type="button" onClick={() => setShown((s) => !s)} aria-label={shown ? 'Hide password' : 'Show password'}>
          <Icon name={shown ? 'eyeOff' : 'eye'} size={18} />
        </button>
        <button
          type="button"
          onClick={() => {
            onChange(makePassword())
            setShown(true)
          }}
        >
          Generate
        </button>
        {value && (
          <button
            type="button"
            onClick={() => navigator.clipboard?.writeText(value).then(() => toast({ title: 'Password copied', tone: 'success' }))}
          >
            Copy
          </button>
        )}
      </span>
    </label>
  )
}

type Draft = { name: string; username: string; email: string; password: string; role: 'buyer' | 'admin'; confirmed: boolean }

/** Makes a new account, or changes the access of an existing one. */
export function AccountDialog({ open, user, onClose, onSaved }: { open: boolean; user?: AdminUser; onClose: () => void; onSaved: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { handle, admin } = useAdmin()
  const { toast } = useStore()
  const blank: Draft = { name: '', username: '', email: '', password: '', role: 'buyer', confirmed: true }
  const [d, setD] = useState<Draft>(blank)
  const [userTouched, setUserTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const self = user?.id === admin?.id

  useEffect(() => {
    if (open) {
      setD(
        user
          ? { name: user.name, username: user.username ?? '', email: user.email, password: '', role: user.role, confirmed: user.emailVerified }
          : blank,
      )
      setUserTouched(Boolean(user))
      setError('')
      if (!dialog.current?.open) dialog.current?.showModal()
    } else dialog.current?.close()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((o) => ({ ...o, [k]: v }))
  const username = userTouched ? d.username : handleOf(d.name)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (user) {
        await adminApi.updateUser(user.id, {
          name: d.name,
          ...(d.username && d.username !== user.username && { username: d.username }),
          ...(d.email !== user.email && { email: d.email }),
          ...(d.role !== user.role && { role: d.role }),
          ...(d.confirmed !== user.emailVerified && { confirmed: d.confirmed }),
          ...(d.password && { password: d.password }),
        })
        toast({ title: 'Account updated', body: d.password ? 'The new password works now; old sign-ins were ended.' : d.email, tone: 'success' })
      } else {
        await adminApi.createUser({ ...d, username })
        toast({
          title: d.role === 'admin' ? 'Admin account created' : 'Account created',
          body: `${d.email} can sign in now${d.role === 'admin' ? ' to the shop and the admin panel' : ''}.`,
          tone: 'success',
        })
      }
      onSaved()
      dialog.current?.close()
    } catch (err) {
      setError(handle(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog ref={dialog} className="adm-detail cat-editor" aria-label={user ? 'Manage account' : 'Create account'} onClose={onClose}>
      <header className="adm-card__head">
        <h2>{user ? `Manage ${user.name}` : 'Create account'}</h2>
        <button type="button" aria-label="Close" onClick={() => dialog.current?.close()}>
          <Icon name="x" />
        </button>
      </header>
      <form onSubmit={submit} className="cat-form">
        <p className="acc-note">
          <Icon name="info" size={16} />
          One login for everything: this email and password sign in on the shop. With the Admin role, the same login also opens this admin panel.
        </p>
        <div className="cat-form__row">
          <label className="adm-field">
            <span>Full name</span>
            <input value={d.name} onChange={(e) => set('name', e.target.value)} required maxLength={80} autoFocus />
          </label>
          <label className="adm-field">
            <span>Username</span>
            <input
              value={username}
              onChange={(e) => {
                setUserTouched(true)
                set('username', e.target.value.toLowerCase())
              }}
              required
              pattern="[a-z0-9_]{3,20}"
              title="3 to 20 lowercase letters, numbers or underscores"
              maxLength={20}
            />
          </label>
        </div>
        <label className="adm-field">
          <span>Email (sign-in ID)</span>
          <input type="email" value={d.email} onChange={(e) => set('email', e.target.value)} required maxLength={254} autoComplete="off" />
        </label>
        <PasswordField value={d.password} onChange={(v) => set('password', v)} label={user ? 'New password' : 'Password'} required={!user} />

        <fieldset className="acc-roles">
          <legend>Access</legend>
          {(
            [
              ['buyer', 'Shop account', 'Can buy, and open a store to sell. No admin panel.'],
              ['admin', 'Admin', 'Everything a shop account can do, plus this admin panel with the same login.'],
            ] as const
          ).map(([k, name, note]) => (
            <label key={k} className={'acc-role' + (d.role === k ? ' is-on' : '')}>
              <input type="radio" name="role" checked={d.role === k} disabled={self && k === 'buyer'} onChange={() => set('role', k)} />
              <span>
                <b>{name}</b>
                <small>{note}</small>
              </span>
            </label>
          ))}
          {self && <small className="acc-hint">You can’t remove your own admin access.</small>}
        </fieldset>

        <label className="acc-check">
          <input type="checkbox" checked={d.confirmed} onChange={(e) => set('confirmed', e.target.checked)} />
          Email is confirmed (no code needed at first sign-in)
        </label>

        {error && (
          <p className="adm-error" role="alert">
            {error}
          </p>
        )}
        <div className="cat-form__actions">
          <button type="button" className="adm-btn" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button type="submit" className="adm-btn adm-btn--primary" disabled={busy}>
            {busy ? 'Saving…' : user ? 'Save changes' : 'Create account'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
