import Loading from '../components/Loading'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { profileApi } from '../api'
import type { DealTotals, TradeSummary } from '../api/types'
import { openSupport } from '../components/SupportChat'
import Icon from '../components/Icon'
import { currentUser, getPrivacy, saveBio, setPrivacy, type ChatUser } from '../chats/api/users.js'
import { setStyleChoice, setThemeChoice } from '../chats/utils/theme.js'
import { useThemeChoice } from '../lib/themeChoice'
import { chatUserChanged } from '../lib/chatUser'
import WalletForm from '../components/WalletForm'
import ProfileCard from '../components/ProfileCard'
import ProfileShell from '../components/ProfileShell'
import { FeedbackList, Impression } from '../components/Feedback'
import { useFresh, useReconnects } from '../lib/connection'
import { num } from '../lib/format'
import { useTitle } from '../lib/useTitle'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import './Profile.css'

/** My own totals: what I sold and bought, and what others said. */
function useSummary() {
  const [summary, setSummary] = useState<TradeSummary | null>(null)
  const [error, setError] = useState('')
  const reconnects = useFresh()
  useEffect(() => {
    profileApi
      .summary()
      .then((r) => {
        setSummary(r.summary)
        setError('')
      })
      .catch((e: Error) => setError(e.message))
  }, [reconnects])
  return { summary, error }
}

const Waiting = ({ error }: { error: string }) =>
  error ? (
    <p className="form-error" role="alert">
      {error}
    </p>
  ) : (
    <Loading />
  )

function Deals({ title, deals, to, go }: { title: string; deals: DealTotals; to: string; go: string }) {
  const { t, money } = useLocale()
  const n = num(deals.count)
  const rest = [
    deals.open > 0 && t(`${num(deals.open)} open`, `${num(deals.open)} जारी`, `${num(deals.open)} 笔进行中`),
    deals.disputed > 0 && t(`${num(deals.disputed)} disputed`, `${num(deals.disputed)} विवाद में`, `${num(deals.disputed)} 笔有争议`),
  ].filter(Boolean)
  return (
    <Link className="panel profile__deals" to={to}>
      <h2>{title}</h2>
      <p>{deals.count === 1 ? t('1 finished deal', '1 पूरा सौदा', '1 笔已完成交易') : t(`${n} finished deals`, `${n} पूरे सौदे`, `${n} 笔已完成交易`)}</p>
      <b className="tnum">{money(deals.amount)}</b>
      {rest.length > 0 && <small className="tnum">{rest.join(' · ')}</small>}
      <span>
        {go} <Icon name="chevronRight" size={14} />
      </span>
    </Link>
  )
}

/** My profile: on a phone just the list, on a wide screen my deals beside it. */
export default function Profile() {
  const { t } = useLocale()
  useTitle(t('Your profile', 'आपकी प्रोफ़ाइल', '我的资料'))
  return (
    <ProfileShell home title={t('Your profile', 'आपकी प्रोफ़ाइल', '我的资料')}>
      <Trades />
    </ProfileShell>
  )
}

export function ProfileFeedback() {
  const { t } = useLocale()
  const title = t('Sales and feedback', 'बिक्री और फ़ीडबैक', '交易与评价')
  useTitle(title)
  return (
    <ProfileShell title={title}>
      <Trades />
    </ProfileShell>
  )
}

function Trades() {
  const { t } = useLocale()
  const { me } = useStore()
  const { summary, error } = useSummary()
  const username = me?.user?.username
  // orders exist only once a store is approved
  const store = me?.stores?.find((s) => s.status === 'approved') ?? me?.stores?.[0]
  const orders = t('See orders', 'ऑर्डर देखें', '查看订单')
  if (!summary || !username) return <Waiting error={error} />
  const { seller, buyer } = summary.feedback
  return (
    <>
      <div className="profile__trade">
        <Deals
          title={t('You sold', 'आपने बेचा', '我卖出的')}
          deals={summary.sold}
          to={store ? (store.status === 'approved' ? `/sell/orders?store=${store.id}` : `/sell?store=${store.id}`) : '/sell?store=new'}
          go={!store ? t('Start selling', 'बेचना शुरू करें', '开始出售') : store.status === 'approved' ? orders : t('My store', 'मेरा स्टोर', '我的店铺')}
        />
        <Deals title={t('You bought', 'आपने खरीदा', '我买到的')} deals={summary.bought} to="/account" go={orders} />
      </div>
      <p className="profile__private">
        <Icon name="lock" size={13} /> {t('Only you see the amounts. Others see just the counts.', 'रकम सिर्फ़ आपको दिखती है। दूसरों को सिर्फ़ गिनती दिखती है।', '金额只有你能看到，别人只能看到笔数。')}
      </p>
      <Impression totals={summary.feedback} own />
      {seller.up + seller.down + buyer.up + buyer.down > 0 && <FeedbackList username={username} totals={summary.feedback} />}
    </>
  )
}

export function ProfileWallet() {
  const { t } = useLocale()
  const title = t('Payout wallet', 'पेआउट वॉलेट', '收款钱包')
  useTitle(title)
  return (
    <ProfileShell title={title}>
      <WalletForm />
    </ProfileShell>
  )
}

/** Who sees when I was last here: Chats keeps it, and its Settings show the same switch. */
export function ProfilePrivacy() {
  const { t } = useLocale()
  const { toast } = useStore()
  const title = t('Privacy', 'प्राइवेसी', '隐私')
  useTitle(title)
  const [show, setShow] = useState<boolean | null>(null)
  const [error, setError] = useState('')
  const reconnects = useReconnects()
  useEffect(() => {
    getPrivacy().then(
      (r) => {
        setShow(r.showLastSeen)
        setError('')
      },
      (e: Error) => setError(e.message),
    )
  }, [reconnects])
  const change = async (next: boolean) => {
    setShow(next)
    try {
      setShow((await setPrivacy(next)).showLastSeen)
    } catch (e) {
      setShow(!next)
      toast({ title: (e as Error).message, tone: 'error' })
    }
  }
  return (
    <ProfileShell title={title}>
      {show === null ? (
        <Waiting error={error} />
      ) : (
        <section className="panel">
          <label className="switch profile__option">
            <span>
              <b>{t('Last seen and online', 'पिछली बार कब आए और ऑनलाइन', '上次上线与在线状态')}</b>
              <small>{t('People in chats see when you are online and when you were last here.', 'चैट में लोग देख सकते हैं कि आप कब ऑनलाइन हैं और पिछली बार कब आए थे।', '聊天中的人可以看到你何时在线及上次上线时间。')}</small>
            </span>
            <input type="checkbox" checked={show} onChange={(e) => void change(e.target.checked)} />
            <span className="switch__track" aria-hidden="true" />
          </label>
        </section>
      )}
    </ProfileShell>
  )
}

/** Light or dark and color style, for the whole site. In the Android app its own Settings have this. */
export function ProfileAppearance() {
  const { t } = useLocale()
  const title = t('Appearance', 'थीम', '外观')
  useTitle(title)
  const { theme, choices, style, styles } = useThemeChoice()
  return (
    <ProfileShell title={title}>
      <h3 className="profile__groupLabel">{t('Mode', 'मोड', '模式')}</h3>
      <section className="panel" role="radiogroup" aria-label={t('Mode', 'मोड', '模式')}>
        {choices.map(([id, name]) => (
          <label key={id} className="profile__option">
            <span>{name}</span>
            <input
              type="radio"
              name="theme"
              checked={theme === id}
              onChange={() => setThemeChoice(id)}
            />
          </label>
        ))}
      </section>
      <h3 className="profile__groupLabel">{t('Theme', 'थीम', '主题')}</h3>
      <section className="panel" role="radiogroup" aria-label={t('Theme', 'थीम', '主题')}>
        {styles.map(([id, name, hint]) => (
          <label key={id} className="profile__option">
            <span>
              <b>{name}</b>
              <small>{hint}</small>
            </span>
            <input
              type="radio"
              name="style"
              checked={style === id}
              onChange={() => setStyleChoice(id)}
            />
          </label>
        ))}
      </section>
      <p className="profile__private">{t('Used in Buy & Sell, Chats and Wallet.', 'ख़रीदें और बेचें, चैट और वॉलेट, तीनों में लागू होती है।', '用于买卖、聊天和钱包。')}</p>
    </ProfileShell>
  )
}

export function ProfileDetails() {
  const { t } = useLocale()
  const { me, setMe, toast } = useStore()
  const user = me?.user
  useTitle(t('My profile', 'मेरी प्रोफ़ाइल', '我的资料'))
  const [username, setUsername] = useState(user?.username ?? '')
  const [name, setName] = useState(user?.name ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Chats keeps the bio. Without it the rest of the page still works.
  const [chat, setChat] = useState<ChatUser | null>(null)
  const [bio, setBio] = useState('')
  useEffect(() => {
    let active = true
    currentUser().then(
      (u) => {
        if (!active) return
        setChat(u)
        setBio(u.bio)
      },
      () => undefined,
    )
    return () => {
      active = false
    }
  }, [])
  // Changed on another device while this page is open: a field nobody touched here follows.
  const last = useRef({ username: user?.username ?? '', name: user?.name ?? '' })
  useEffect(() => {
    const was = last.current
    const now = { username: user?.username ?? '', name: user?.name ?? '' }
    last.current = now
    setUsername((v) => (v === was.username ? now.username : v))
    setName((v) => (v === was.name ? now.name : v))
  }, [user?.username, user?.name])
  if (!user) return null

  const renamed = username !== user.username || name.trim() !== user.name
  const newBio = chat !== null && bio.trim() !== chat.bio
  const dirty = renamed || newBio
  const validHandle = /^[a-z0-9_]{3,20}$/.test(username)
  const valid = validHandle && Boolean(name.trim())

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!dirty || !valid) return
    setBusy(true)
    setError('')
    try {
      if (renamed) {
        const r = await profileApi.save({ username, name: name.trim() })
        setMe({ ...me, user: r.user, store: me?.store ?? null })
        setName(r.user.name)
        setUsername(r.user.username)
      }
      if (newBio) {
        const next = await saveBio(bio.trim())
        setChat(next)
        setBio(next.bio)
        chatUserChanged(next)
      }
      toast({ title: t('Profile updated', 'प्रोफ़ाइल बदल गई', '资料已更新'), tone: 'success' })
    } catch (x) {
      setError((x as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <ProfileShell title={t('My profile', 'मेरी प्रोफ़ाइल', '我的资料')}>
      <ProfileCard edit />
      <form className="panel profile__form" onSubmit={save}>
        <div className="profile__pair">
          <label className="field">
            <span>{t('Name', 'नाम', '姓名')}</span>
            <input
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                setError('')
              }}
              required
              maxLength={80}
              autoComplete="name"
            />
            <small>{t('Other people see your username, not this name.', 'दूसरों को आपका यूज़रनेम दिखता है, यह नाम नहीं।', '别人看到的是用户名，不是这个姓名。')}</small>
          </label>

          <label className="field">
            <span>{t('Username', 'यूज़रनेम', '用户名')}</span>
            <span className="profile__at">
              <i aria-hidden="true">@</i>
              <input
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))
                  setError('')
                }}
                required
                minLength={3}
                maxLength={20}
                autoComplete="username"
                spellCheck={false}
                autoCapitalize="none"
                aria-invalid={!validHandle}
              />
            </span>
            <small>{t('This is how others see you. 3–20 letters, numbers or _.', 'दूसरों को आप इसी नाम से दिखते हैं। 3–20 अक्षर, अंक या _।', '别人看到的名字。3–20 位字母、数字或 _。')}</small>
          </label>
        </div>

        {chat && (
          <label className="field">
            <span>{t('Bio', 'बायो', '个人简介')}</span>
            <input value={bio} onChange={(e) => setBio(e.target.value)} maxLength={140} />
            <small>{t('A line about you, shown in chats.', 'आपके बारे में एक लाइन, चैट में दिखती है।', '一句话介绍自己，显示在聊天中。')}</small>
          </label>
        )}

        <div className="field">
          <label htmlFor="profile-email">{t('Email', 'ईमेल', '电子邮箱')}</label>
          <div className="profile__locked">
            <input id="profile-email" value={user.email} readOnly aria-describedby="email-note" />
            <button type="button" className="btn btn--ghost" onClick={() => openSupport()}>
              <Icon name="headset" />
              {t('Ask support', 'सपोर्ट से कहें', '联系客服')}
            </button>
          </div>
          <small id="email-note">
            <Icon name="lock" size={13} /> {t('Only customer support can change your email.', 'ईमेल सिर्फ़ कस्टमर सपोर्ट बदल सकता है।', '邮箱只能由客服修改。')}
          </small>
        </div>

        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        {(dirty || busy) && (
          <div className="profile__actions">
            <button type="submit" className="btn btn--primary" disabled={busy || !valid}>
              {busy ? t('Saving…', 'सहेज रहे हैं…', '保存中…') : t('Save changes', 'बदलाव सहेजें', '保存更改')}
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              disabled={busy}
              onClick={() => {
                setUsername(user.username)
                setName(user.name)
                setBio(chat?.bio ?? '')
                setError('')
              }}
            >
              {t('Cancel', 'रद्द करें', '取消')}
            </button>
          </div>
        )}
      </form>

      {chat && (
        <section className="panel profile__form profile__copy">
          <span>
            {t('Account ID', 'अकाउंट ID', '账号 ID')} <b className="tnum">{chat.id}</b>
          </span>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => void navigator.clipboard.writeText(chat.id).then(() => toast({ title: t('Copied', 'कॉपी हो गया', '已复制'), tone: 'success' }), () => undefined)}
          >
            {t('Copy', 'कॉपी करें', '复制')}
          </button>
        </section>
      )}
    </ProfileShell>
  )
}
