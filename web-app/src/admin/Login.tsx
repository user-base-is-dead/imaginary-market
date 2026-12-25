import { useState, type FormEvent } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router'
import { adminApi } from '../api'
import Icon from '../components/Icon'
import { useTitle } from '../lib/useTitle'
import { useAdmin } from './AdminApp'

/** Only paths inside the admin panel, so a crafted link can't send you elsewhere after sign-in. */
const safeNext = (raw: string | null) => (raw && raw.startsWith('/admin') && !raw.startsWith('//') ? raw : '/admin')

export default function Login() {
  const { admin, setAdmin } = useAdmin()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useTitle('Admin sign in')

  if (admin) return <Navigate to={next} replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      setAdmin((await adminApi.login({ email, password })).admin)
    } catch (x) {
      setError((x as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="adm-login">
      <section className="adm-login__panel">
        <form className="adm-login__card" onSubmit={submit}>
          <Wordmark />
          <div>
            <h1>Admin sign in</h1>
            <p className="adm-login__lead">Use your administrator account to continue.</p>
          </div>
          <label className="adm-field">
            <span>Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="username"
              required
              autoFocus
            />
          </label>
          <label className="adm-field">
            <span>Password</span>
            <span className="adm-field__pw">
              <input
                type={show ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
              <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>
                {show ? 'Hide' : 'Show'}
              </button>
            </span>
          </label>

          {error ? (
            <p className="adm-error" role="alert">
              <Icon name="info" size={16} /> {error}
            </p>
          ) : null}

          <button type="submit" className="adm-btn adm-btn--primary adm-btn--lg" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
            {!busy && <Icon name="arrowRight" size={17} />}
          </button>
          <p className="adm-login__foot">
            <Link to="/">Back to store</Link>
          </p>
        </form>
      </section>
    </main>
  )
}

/** The admin logo; onDark uses the light version of the wordmark, for dark bars. */
export function Wordmark({ onDark = false }: { onDark?: boolean } = {}) {
  return (
    <span className={'adm-wordmark' + (onDark ? ' is-dark' : '')}>
      <img src={onDark ? '/imaginary.png' : '/imaginary-ink.png'} width={118} height={25} alt="imaginary" />
      Admin
    </span>
  )
}
