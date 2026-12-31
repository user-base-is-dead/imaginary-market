import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocale } from '../state/locale'
import Icon from './Icon'
import PasswordInput from './PasswordInput'
import './confirm.css'

/** Asks for proof (a typed name or the password) before something is deleted for good. */
export default function DeleteDialog({
  title,
  points,
  label,
  match,
  password,
  confirm,
  onConfirm,
  onClose,
}: {
  title: string
  points: string[]
  label: string
  /** what has to be typed before the button works */
  match?: string
  password?: boolean
  confirm: string
  onConfirm: (typed: string) => Promise<void>
  onClose: () => void
}) {
  const { t } = useLocale()
  const ref = useRef<HTMLDialogElement>(null)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const d = ref.current
    d?.showModal()
    return () => d?.close()
  }, [])
  const Field = password ? PasswordInput : 'input'
  const ready = match ? typed.trim().replace(/^@/, '').toLowerCase() === match : Boolean(typed)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!ready || busy) return
    setBusy(true)
    setError('')
    try {
      await onConfirm(typed.trim())
    } catch (x) {
      setError((x as Error).message)
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={ref}
      className="ask ask--delete"
      aria-labelledby="delete-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose()
      }}
    >
      <form className="ask__box" onSubmit={submit}>
        <h2 id="delete-title">{title}</h2>
        <ul>
          {points.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        <label className="field">
          <span>{label}</span>
          <Field
            autoComplete={password ? 'current-password' : 'off'}
            autoCapitalize="none"
            spellCheck={false}
            value={typed}
            autoFocus
            onChange={(e) => {
              setTyped(e.target.value)
              setError('')
            }}
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            <Icon name="info" size={15} /> {error}
          </p>
        )}
        <div className="ask__actions">
          <button type="button" className="ask__cancel" disabled={busy} onClick={onClose}>
            {t('Cancel', 'रद्द करें', '取消')}
          </button>
          <button type="submit" className="ask__ok ask__ok--danger" disabled={!ready || busy}>
            {busy ? t('Deleting…', 'डिलीट हो रहा है…', '正在删除…') : confirm}
          </button>
        </div>
      </form>
    </dialog>
  )
}
