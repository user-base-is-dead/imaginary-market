import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { securityApi, type SignedInDevice, type SignInPlace } from '../api'
import { ask } from '../components/confirm'
import Fold from '../components/Fold'
import Icon from '../components/Icon'
import ProfileShell from '../components/ProfileShell'
import { useReconnects } from '../lib/connection'
import { DEVICES_CHANGED, goodbye, leave, stay } from '../lib/leaving'
import { useTitle } from '../lib/useTitle'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import './Security.css'

/** Noted every few minutes, so anything this recent is in use. */
const NOW = 7 * 60_000
type Data = Awaited<ReturnType<typeof securityApi.list>>

export default function Security() {
  const { t } = useLocale()
  const { toast } = useStore()
  useTitle(t('Security', 'सुरक्षा', '安全'))
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const reconnects = useReconnects()

  const load = useCallback(
    () =>
      securityApi.list().then(
        (r) => {
          setData(r)
          setError('')
        },
        (e: Error) => setError(e.message),
      ),
    [],
  )
  useEffect(() => {
    void load()
    const again = () => void (document.hidden || load())
    const timer = window.setInterval(again, 60_000)
    window.addEventListener(DEVICES_CHANGED, again)
    document.addEventListener('visibilitychange', again)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener(DEVICES_CHANGED, again)
      document.removeEventListener('visibilitychange', again)
    }
  }, [load, reconnects])

  const cancel = t('Cancel', 'रद्द करें', '取消')
  const run = async (key: string, title: string, body: string, confirm: string, which: Parameters<typeof securityApi.signOut>[0], done: string) => {
    if (!(await ask({ title, body, confirm, cancel }))) return
    setBusy(key)
    const all = 'scope' in which && which.scope === 'all'
    if (all) leave()
    try {
      await securityApi.signOut(which)
      if (all) return goodbye()
      await load()
      toast({ title: done, tone: 'success' })
    } catch (e) {
      if (all) stay()
      toast({ title: t('Couldn’t sign out', 'साइन आउट नहीं हुआ', '退出失败'), body: (e as Error).message, tone: 'error' })
      void load()
    } finally {
      setBusy('')
    }
  }
  const signOut = t('Sign out', 'साइन आउट करें', '退出登录')
  const one = (d: SignedInDevice) =>
    run(d.id, t('Sign out this device?', 'यह डिवाइस साइन आउट करें?', '退出这台设备？'), t('It will need your password to sign in again.', 'दोबारा साइन इन के लिए पासवर्ड लगेगा।', '再次登录需要输入密码。'), signOut, { session: d.id }, t('Device signed out', 'डिवाइस साइन आउट हो गया', '设备已退出'))
  const others = () =>
    run('others', t('Sign out all other devices?', 'बाकी सभी डिवाइस साइन आउट करें?', '退出其他所有设备？'), t('Only this one stays signed in.', 'सिर्फ़ यही डिवाइस साइन इन रहेगा।', '只有这台设备保持登录。'), signOut, { scope: 'others' }, t('Other devices signed out', 'बाकी डिवाइस साइन आउट हो गए', '其他设备已退出'))
  const all = () =>
    run('all', t('Sign out of all devices?', 'सभी डिवाइस से साइन आउट करें?', '退出所有设备？'), t('This one too. You will need your password to sign in again.', 'यह डिवाइस भी। दोबारा साइन इन के लिए पासवर्ड लगेगा।', '包括这台设备。再次登录需要输入密码。'), signOut, { scope: 'all' }, '')

  const old = data ? data.sessions.filter((d) => !d.places.length).length : 0
  const known = data && [...data.sessions.flatMap((s) => s.places), ...data.earlier].some((p) => !p.local)
  return (
    <ProfileShell>
      <section className="panel devices" aria-busy={!data && !error}>
        <div>
          <h2>{t('Where you’re signed in', 'आप कहाँ-कहाँ साइन इन हैं', '已登录的设备')}</h2>
          <p>{t('See something you don’t know? Sign it out and change your password.', 'कुछ अनजान दिखे तो उसे साइन आउट करें और पासवर्ड बदलें।', '发现陌生设备？请将其退出并修改密码。')}</p>
        </div>
        {error && !data && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {data && (
          <ul className="devices__list">
            {data.sessions.filter((d) => d.places.length > 0).map((d) => (
              <Device key={d.id} device={d} busy={busy === d.id} onSignOut={() => one(d)} />
            ))}
            {old > 0 && (
              <li className="device">
                <Kind type="computer" />
                <div className="device__body">
                  <h3>{t(old === 1 ? '1 older sign-in' : `${old} older sign-ins`, `${old} पुराने साइन इन`, `${old} 个较早的登录`)}</h3>
                  <div className="place">
                    <p>{t('From before devices were listed. Each shows its device and place here the next time it is used.', 'ये इस सूची से पहले के हैं। अगली बार इस्तेमाल होते ही डिवाइस और जगह यहाँ दिखेगी।', '这些登录早于此列表，下次使用时会显示设备和位置。')}</p>
                  </div>
                </div>
              </li>
            )}
          </ul>
        )}
        {data && (
          <div className="devices__all">
            {data.sessions.some((d) => !d.current) && (
              <button type="button" className="btn btn--ghost" disabled={Boolean(busy)} onClick={others}>
                {t('Sign out all others', 'बाकी सब साइन आउट करें', '退出其他设备')}
              </button>
            )}
            <button type="button" className="btn btn--danger" disabled={Boolean(busy)} onClick={all}>
              {t('Sign out of all devices', 'सभी डिवाइस से साइन आउट', '退出所有设备')}
            </button>
          </div>
        )}
        <p className="devices__about">
          {t('The place comes from the internet address, so the city can be a little off.', 'जगह इंटरनेट पते से पता चलती है, इसलिए शहर थोड़ा अलग हो सकता है।', '位置根据网络地址推测，城市可能略有偏差。')}
          {known && (
            <>
              {' '}
              <a href="https://db-ip.com" target="_blank" rel="noreferrer">
                IP Geolocation by DB-IP
              </a>
            </>
          )}
        </p>
      </section>

      {data && data.earlier.length > 0 && (
        <Fold
          icon="clock"
          title={t('Earlier sign-ins', 'पुराने साइन इन', '以往登录')}
          note={t('Devices that are signed out now, last 90 days', 'जो डिवाइस अब साइन आउट हैं, पिछले 90 दिन', '最近 90 天内已退出的设备')}
        >
          <ul className="devices__list">
            {data.earlier.map((p) => (
              <li key={p.id} className="device">
                <Kind type={p.type} />
                <div className="device__body">
                  <DeviceName place={p} kind={p.kind} />
                  <Place place={p} />
                </div>
              </li>
            ))}
          </ul>
        </Fold>
      )}

      <PasswordForm />
    </ProfileShell>
  )
}

const Kind = ({ type }: { type: SignInPlace['type'] }) => (
  <span className="device__icon">
    <Icon name={type === 'computer' ? 'monitor' : 'phone'} size={20} />
  </span>
)

function DeviceName({ place, kind, current }: { place: SignInPlace; kind: 'shop' | 'admin'; current?: boolean }) {
  const { t } = useLocale()
  const { browser, system } = place
  return (
    <h3>
      {browser && system ? t(`${browser} on ${system}`, `${browser} · ${system}`, `${system} · ${browser}`) : browser || system || t('Unknown device', 'अनजान डिवाइस', '未知设备')}
      {current && <em className="is-here">{t('This device', 'यह डिवाइस', '本设备')}</em>}
      {kind === 'admin' && <em>{t('Admin panel', 'एडमिन पैनल', '管理后台')}</em>}
    </h3>
  )
}

function Device({ device, busy, onSignOut }: { device: SignedInDevice; busy: boolean; onSignOut: () => void }) {
  const { t } = useLocale()
  const [latest, ...before] = device.places
  return (
    <li className="device">
      <Kind type={latest.type} />
      <div className="device__body">
        <DeviceName place={latest} kind={device.kind} current={device.current} />
        <Place place={latest} live={device.current || Date.now() - Date.parse(latest.seenAt) < NOW} />
        {before.length > 0 && (
          <ol className="device__before">
            {before.map((p) => (
              <li key={p.id}>
                <Place place={p} was={p.browser !== latest.browser || p.system !== latest.system} />
              </li>
            ))}
          </ol>
        )}
      </div>
      {!device.current && (
        <button type="button" className="btn btn--ghost device__out" disabled={busy} onClick={onSignOut}>
          {t('Sign out', 'साइन आउट करें', '退出登录')}
        </button>
      )}
    </li>
  )
}

/** One place a device was used from, with when and through which provider. */
function Place({ place: p, live, was }: { place: SignInPlace; live?: boolean; was?: boolean }) {
  const { t, date, language } = useLocale()
  const country = p.country && new Intl.DisplayNames([language], { type: 'region' }).of(p.country)
  const where = [p.city, p.region !== p.city && p.region, country].filter(Boolean).join(', ')
  const seen = date(p.seenAt, { dateStyle: 'medium', timeStyle: 'short' })
  return (
    <div className="place">
      <p>
        <b>{where || t('Unknown place', 'जगह पता नहीं', '未知位置')}</b>
        <span className={live ? 'is-live' : undefined}>{live ? t('Active now', 'अभी चालू', '正在使用') : t(`Last used ${seen}`, `पिछली बार ${seen}`, `上次使用 ${seen}`)}</span>
      </p>
      <p>
        {was && <span>{[p.browser, p.system].filter(Boolean).join(' · ')}</span>}
        <span>{p.local ? t('Local network, so the city can’t be known', 'लोकल नेटवर्क, इसलिए शहर पता नहीं चल सकता', '本地网络，无法得知城市') : `IP ${p.ip}`}</span>
        {!p.local && p.network && <span>{p.network}</span>}
        <span>{t(`First seen ${date(p.firstAt, { dateStyle: 'medium', timeStyle: 'short' })}`, `पहली बार ${date(p.firstAt, { dateStyle: 'medium', timeStyle: 'short' })}`, `首次使用 ${date(p.firstAt, { dateStyle: 'medium', timeStyle: 'short' })}`)}</span>
      </p>
      {p.vpn && (
        <p className="place__vpn">
          <Icon name="alert" size={15} />
          <span>
            <b>{t('Looks like a VPN or proxy.', 'VPN या प्रॉक्सी जैसा लगता है।', '疑似 VPN 或代理。')}</b>{' '}
            {p.vpn === 'network'
              ? t('This address belongs to a company that rents out servers.', 'यह पता सर्वर किराए पर देने वाली कंपनी का है।', '该地址属于出租服务器的公司。')
              : t('The device’s clock is set to another part of the world.', 'डिवाइस की घड़ी किसी दूसरे देश के समय पर है।', '设备时钟设在另一个地区。')}
          </span>
        </p>
      )}
    </div>
  )
}

function PasswordForm() {
  const { t } = useLocale()
  const { toast, me } = useStore()
  const [open, setOpen] = useState(false)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const close = () => {
    setOpen(false)
    setCurrent('')
    setNext('')
    setError('')
    setVisible(false)
  }
  const save = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await securityApi.password(current, next)
      close()
      toast({
        title: t('Password changed', 'पासवर्ड बदल गया', '密码已修改'),
        body: t('Every other device was signed out.', 'बाकी सभी डिवाइस साइन आउट हो गए।', '其他设备均已退出。'),
        tone: 'success',
      })
    } catch (x) {
      setError((x as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const type = visible ? 'text' : 'password'
  return (
    <section className="panel devices">
      <div className="devices__head">
        <div>
          <h2>{t('Password', 'पासवर्ड', '密码')}</h2>
          <p>{t('Changing it signs out every other device.', 'बदलने पर बाकी सभी डिवाइस साइन आउट हो जाते हैं।', '修改后，其他设备都会退出登录。')}</p>
        </div>
        {!open && (
          <button type="button" className="btn btn--ghost" onClick={() => setOpen(true)}>
            {t('Change password', 'पासवर्ड बदलें', '修改密码')}
          </button>
        )}
      </div>
      {open && (
        <form className="devices__password" onSubmit={save}>
          {/* tells password managers whose password this is */}
          <input type="text" name="username" autoComplete="username" value={me?.user?.email ?? ''} readOnly hidden />
          <div className="profile__pair">
            <label className="field">
              <span>{t('Current password', 'मौजूदा पासवर्ड', '当前密码')}</span>
              <input type={type} autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required maxLength={200} autoFocus />
            </label>
            <label className="field">
              <span>{t('New password', 'नया पासवर्ड', '新密码')}</span>
              <input type={type} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={8} maxLength={200} />
              <small>{t('At least 8 characters.', 'कम से कम 8 अक्षर।', '至少 8 个字符。')}</small>
            </label>
          </div>
          <label className="devices__show">
            <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
            {t('Show passwords', 'पासवर्ड दिखाएँ', '显示密码')}
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="profile__actions">
            <button type="submit" className="btn btn--primary" disabled={busy}>
              {busy ? t('Saving…', 'सहेज रहे हैं…', '保存中…') : t('Change password', 'पासवर्ड बदलें', '修改密码')}
            </button>
            <button type="button" className="btn btn--ghost" disabled={busy} onClick={close}>
              {t('Cancel', 'रद्द करें', '取消')}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
