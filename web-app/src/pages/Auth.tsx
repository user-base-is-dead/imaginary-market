import { useState, type FormEvent } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router'
import { auth } from '../api'
import { useTitle } from '../lib/useTitle'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import './Account.css'
import './Profile.css' // the "@" box in front of the username

/** Only same-site paths, so a crafted link can't bounce someone to another site after sign-in. */
export function safeNext(raw: string | null) {
  if (!raw?.startsWith('/')) return '/'
  try {
    // Read the way the browser will: "/\\evil.com" is another site to it too.
    const to = new URL(raw, window.location.origin)
    return to.origin === window.location.origin && !to.pathname.startsWith('//') ? to.pathname + to.search + to.hash : '/'
  } catch {
    return '/'
  }
}

export const verifyPath = (next: string) => `/verify${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`

/** "Asha Rao" becomes "asha_rao". A name without Latin letters gives nothing, so the person types their own. */
const usernameFrom = (name: string) => {
  const plain = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  if (!/[a-z]/.test(plain)) return ''
  return plain.replace(/[^a-z0-9_\s]/g, '').trim().replace(/\s+/g, '_').slice(0, 20)
}

export default function Auth({ mode }: { mode: 'login' | 'register' }) {
  const { t } = useLocale()
  const signIn = t('Sign in', 'साइन इन करें', '登录')
  const create = t('Create account', 'खाता बनाएँ', '注册账号')
  const { me, setMe } = useStore()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const [name, setName] = useState('')
  // Follows the name until the person types a username of their own.
  const [ownUsername, setUsername] = useState<string>()
  const username = ownUsername ?? usernameFrom(name)
  const [email, setEmail] = useState('')
  const [visible, setVisible] = useState(false)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [codeSent, setCodeSent] = useState(false)
  useTitle(mode === 'login' ? signIn : create)

  // Signed in: new and unconfirmed accounts go type their code first, then on to `next`.
  // Someone who bought as a guest may still sign in or make an account.
  if (me?.user && !me.user.guest)
    return me.user.emailVerified ? <Navigate to={next} replace /> : <Navigate to={verifyPath(next)} state={{ codeSent }} replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (mode === 'login') setMe(await auth.login({ email, password }))
      else {
        const { codeSent: sent, ...result } = await auth.register({ name, username, email, password })
        setCodeSent(sent)
        setMe(result)
      }
    } catch (x) {
      setError((x as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const buying = next.startsWith('/buy/')
  const other = `${mode === 'login' ? '/register' : '/login'}${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`

  return (
    <main id="main" className="container auth">
      <form className="panel auth__card" onSubmit={submit}>
        <h1>{mode === 'login' ? t('Welcome back', 'फिर से स्वागत है', '欢迎回来') : create}</h1>
        {mode === 'login' ? <p className="auth__lead">{t('Sign in to your orders, chats and wallet.', 'अपने ऑर्डर, चैट और वॉलेट के लिए साइन इन करें।', '登录后即可查看订单、聊天和钱包。')}</p> : null}
        {mode === 'register' ? (
          <>
            <p className="auth__lead">{t('It takes a minute. We’ll email you a code to confirm.', 'बस एक मिनट लगेगा। पक्का करने के लिए हम आपको ईमेल पर एक कोड भेजेंगे।', '只需一分钟。我们会发邮件给你一个验证码。')}</p>
            <label className="field">
              <span>{t('Your name', 'आपका नाम', '姓名')}</span>
              <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required maxLength={80} />
            </label>
          </>
        ) : null}
        <label className="field">
          <span>{t('Email', 'ईमेल', '电子邮箱')}</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        </label>
        <div className="field auth__password">
          <label htmlFor="password">{t('Password', 'पासवर्ड', '密码')}</label>
          <input
            id="password"
            type={visible ? 'text' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            minLength={mode === 'register' ? 8 : undefined}
            required
          />
          <button type="button" aria-controls="password" onClick={() => setVisible(!visible)}>
            {visible ? t('Hide', 'छिपाएँ', '隐藏') : t('Show', 'दिखाएँ', '显示')}
          </button>
          {mode === 'register' ? <small>{t('At least 8 characters.', 'कम से कम 8 अक्षर।', '至少 8 个字符。')}</small> : null}
        </div>
        {mode === 'register' ? (
          <label className="field">
            <span>{t('Username', 'यूज़रनेम', '用户名')}</span>
            <span className="profile__at">
              <i aria-hidden="true">@</i>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s/g, '_').replace(/[^a-z0-9_]/g, ''))}
                autoComplete="username"
                required
                minLength={3}
                maxLength={20}
                pattern="[a-z0-9_]{3,20}"
                title={t('3–20 letters, numbers or _', '3–20 अक्षर, अंक या _', '3–20 位字母、数字或 _')}
                spellCheck={false}
                autoCapitalize="none"
              />
            </span>
            <small>{t('This is how others see you. You can change it.', 'दूसरों को आप इसी नाम से दिखेंगे। आप इसे बदल सकते हैं।', '别人看到的就是这个名字，你可以修改。')}</small>
          </label>
        ) : null}
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        <button type="submit" className="btn btn--primary btn--lg btn--block" disabled={busy}>
          {busy ? t('Please wait…', 'कृपया इंतज़ार करें…', '请稍候…') : mode === 'login' ? signIn : create}
        </button>
        <Link className="btn btn--ghost btn--lg btn--block" to={buying ? next + (next.includes('?') ? '&' : '?') + 'guest=1' : me?.user ? '/account' : '/'}>
          {buying ? t('Continue as guest', 'गेस्ट के रूप में जारी रखें', '以访客身份继续') : me?.user ? t('Back to my guest orders', 'मेरे गेस्ट ऑर्डर पर वापस', '返回我的访客订单') : t('Look around without an account', 'बिना खाते के स्टोर देखें', '不登录，先逛逛')}
        </Link>
        <p className="auth__switch">
          {mode === 'login' ? t('New here?', 'पहली बार आए हैं?', '还没有账号？') : t('Already have an account?', 'पहले से खाता है?', '已有账号？')} <Link to={other}>{mode === 'login' ? create : signIn}</Link>
        </p>
      </form>
    </main>
  )
}
