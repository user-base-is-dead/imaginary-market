import { localizedMessage } from '../lib/messages'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import Icon from './Icon'
import './Toast.css'

export default function Toasts() {
  const { t: translate } = useLocale()
  const { toasts, dismissToast } = useStore()
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast${t.tone === 'success' ? ' toast--success' : t.tone === 'error' ? ' toast--error' : ''}`}>
          <span className="toast__icon">
            <Icon name={t.tone === 'success' ? 'check' : 'info'} size={15} strokeWidth={2.2} />
          </span>
          <div className="toast__text">
            <b>{localizedMessage(t.title)}</b>
            {t.body ? <p>{localizedMessage(t.body)}</p> : null}
          </div>
          {t.action ? (
            <button
              type="button"
              className="toast__act"
              onClick={() => {
                dismissToast(t.id)
                t.action!.run()
              }}
            >
              {t.action.label}
            </button>
          ) : null}
          <button type="button" className="toast__x" onClick={() => dismissToast(t.id)} aria-label={translate('Dismiss', 'बंद करें', '关闭')}>
            <Icon name="x" size={15} />
          </button>
        </div>
      ))}
    </div>
  )
}
