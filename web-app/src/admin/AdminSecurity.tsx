import { useEffect, useState, type FormEvent } from 'react'
import { call, type SignedInDevice } from '../api'
import { useAdmin } from './AdminApp'
import { PageHead } from './Layout'
import './AdminSecurity.css'
import PasswordInput from '../components/PasswordInput'

export default function AdminSecurity() {
  const { handle, admin } = useAdmin()
  const [devices, setDevices] = useState<SignedInDevice[]>([])
  const [revision, refresh] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  useEffect(() => {
    const ctrl = new AbortController()
    call<{ sessions: SignedInDevice[] }>('GET', '/admin/security', undefined, ctrl.signal)
      .then((r) => setDevices(r.sessions))
      .catch((e) => {
        if (!ctrl.signal.aborted) setMessage(handle(e))
      })
    return () => ctrl.abort()
  }, [revision, handle])
  async function change(path: string, data: object, done: string) {
    setBusy(true)
    setMessage('')
    try {
      await call('POST', '/admin/security/' + path, data)
      setMessage(done)
      refresh((n) => n + 1)
      return true
    } catch (e) {
      setMessage(handle(e))
      return false
    } finally {
      setBusy(false)
    }
  }
  async function password(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const fields = new FormData(form)
    if (fields.get('next') !== fields.get('repeat')) return setMessage('The new passwords do not match.')
    if (await change('password', { current: fields.get('current'), next: fields.get('next') }, 'Password changed. Other sessions signed out.'))
      form.reset()
  }
  return (
    <>
      <PageHead title="Devices and password" sub={'Admin panel · @' + admin?.username} />
      {message && <p role="status">{message}</p>}
      <div className="admin-security">
        <section>
          <h2>Admin sessions</h2>
          {devices.map((s) => {
            const place = s.places[0]
            return (
              <article key={s.id}>
                <div>
                  <b>{place ? [place.browser, place.system].filter(Boolean).join(' · ') : 'Device'}</b>
                  <p>
                    {place && [place.city, place.country].filter(Boolean).join(', ')} {new Date(place?.seenAt ?? s.startedAt).toLocaleString()}
                  </p>
                </div>
                {s.current ? (
                  <small>This device</small>
                ) : (
                  <button className="adm-btn adm-btn--ghost" disabled={busy} onClick={() => change('sign-out', { session: s.id }, 'Device signed out.')}>
                    Sign out
                  </button>
                )}
              </article>
            )
          })}
        </section>
        <form onSubmit={password}>
          <h2>Change password</h2>
          <p>This password also signs you into the shop. Changing it signs out all other sessions for this account.</p>
          <label>
            Current password
            <PasswordInput name="current" autoComplete="current-password" required maxLength={200} />
          </label>
          <label>
            New password
            <PasswordInput name="next" autoComplete="new-password" required minLength={8} maxLength={200} />
          </label>
          <label>
            Repeat new password
            <PasswordInput name="repeat" autoComplete="new-password" required minLength={8} maxLength={200} />
          </label>
          <button className="adm-btn adm-btn--primary" disabled={busy}>
            Change password
          </button>
        </form>
      </div>
    </>
  )
}
