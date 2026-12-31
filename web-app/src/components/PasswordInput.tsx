import { useState, type InputHTMLAttributes } from 'react'
import { useLocale } from '../state/locale'
import Icon from './Icon'
import './PasswordInput.css'

/** A password field with an eye at its end that shows or hides what is typed. */
export default function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const { t } = useLocale()
  const [shown, setShown] = useState(false)
  return (
    <span className="pw">
      <input {...props} type={shown ? 'text' : 'password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      <button
        type="button"
        aria-label={shown ? t('Hide password', 'पासवर्ड छिपाएँ', '隐藏密码') : t('Show password', 'पासवर्ड दिखाएँ', '显示密码')}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setShown(!shown)}
      >
        <Icon name={shown ? 'eyeOff' : 'eye'} size={20} />
      </button>
    </span>
  )
}
