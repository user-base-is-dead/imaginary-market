import { useEffect, useState, type FormEvent } from 'react'
import { Navigate, useLocation, useSearchParams } from 'react-router'
import { auth } from '../api'
import { Mark } from '../components/Brand'
import { useTitle } from '../lib/useTitle'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import { safeNext } from './Auth'
import './Account.css'

const RESEND_SECONDS = 60

/** Where a new account types the 6-digit code we emailed it. Shown only to signed-in, unverified users. */
export default function Verify() {
  const { t } = useLocale()
  const title = t('Verify your email', 'अपना ईमेल सत्यापित करें', '验证你的邮箱')
  const { me, setMe, toast } = useStore()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const location = useLocation()
  const justSent = (location.state as { codeSent?: boolean } | null)?.codeSent === true
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(justSent)
  const [wait, setWait] = useState(justSent ? RESEND_SECONDS : 0)
  const [error, setError] = useState('')
  useTitle(title)

  useEffect(() => {
    if (wait <= 0) return
    const id = window.setTimeout(() => setWait((w) => w - 1), 1000)
    return () => window.clearTimeout(id)
  }, [wait])

  if (me?.user?.emailVerified) return <Navigate to={next} replace />

  const send = async () => {
    setSending(true)
    setError('')
    try {
      const r = await auth.sendCode()
      if (r.alreadyVerified) {
        setMe(await auth.me())
        return
      }
      setSent(true)
      setWait(r.resendIn ?? RESEND_SECONDS)
      toast({ title: t('Code sent', 'कोड भेज दिया गया', '验证码已发送'), tone: 'success' })
    } catch (x) {
      setError((x as Error).message)
    } finally {
      setSending(false)
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      setMe(await auth.verify(code))
      toast({ title: t('Email verified', 'ईमेल सत्यापित हो गया', '邮箱已验证'), tone: 'success' })
    } catch (x) {
      setError((x as Error).message)
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  const email = me?.user?.email ?? ''

  return (
    <main id="main" className="container auth">
      <form className="panel auth__card" onSubmit={submit}>
        <Mark size={44} />
        <h1>{title}</h1>
        <p className="auth__lead">
          {sent
            ? t(`We sent a 6-digit code to ${email}. It expires in 10 minutes.`, `हमने ${email} पर 6 अंकों का कोड भेजा है। यह 10 मिनट में एक्सपायर हो जाएगा।`, `我们已向 ${email} 发送了 6 位验证码，10 分钟内有效。`)
            : t(`Confirm ${email} to place orders and open a store. We’ll email you a 6-digit code.`, `ऑर्डर करने और स्टोर खोलने के लिए ${email} सत्यापित करें। हम आपको 6 अंकों का कोड ईमेल करेंगे।`, `验证 ${email} 后即可下单和开店。我们会向你发送 6 位验证码。`)}
        </p>
        {sent ? (
          <label className="field">
            <span>{t('Verification code', 'सत्यापन कोड', '验证码')}</span>
            <input
              className="otp-input"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              maxLength={6}
              required
              autoFocus
            />
            <small>{t('Can’t find it? Check your spam folder.', 'नहीं मिला? स्पैम फ़ोल्डर देखें।', '找不到？请查看垃圾邮件文件夹。')}</small>
          </label>
        ) : null}
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        {sent ? (
          <>
            <button type="submit" className="btn btn--primary btn--lg btn--block" disabled={busy || code.length !== 6}>
              {busy ? t('Checking…', 'जाँच हो रही है…', '正在验证…') : t('Verify', 'सत्यापित करें', '验证')}
            </button>
            <p className="auth__switch">
              {t('Didn’t get it?', 'कोड नहीं मिला?', '没有收到？')}{' '}
              <button type="button" className="linkbtn" onClick={send} disabled={sending || wait > 0}>
                {wait > 0 ? t(`Resend in ${wait}s`, `${wait} सेकंड में दोबारा भेजें`, `${wait} 秒后重新发送`) : t('Resend code', 'कोड दोबारा भेजें', '重新发送')}
              </button>
            </p>
          </>
        ) : (
          <button type="button" className="btn btn--primary btn--lg btn--block" onClick={send} disabled={sending}>
            {sending ? t('Sending…', 'भेजा जा रहा है…', '正在发送…') : t('Send code', 'कोड भेजें', '发送验证码')}
          </button>
        )}
      </form>
    </main>
  )
}
