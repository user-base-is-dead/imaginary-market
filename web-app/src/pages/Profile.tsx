import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { profileApi } from '../api'
import type { DealTotals, TradeSummary } from '../api/types'
import { openSupport } from '../components/SupportChat'
import Icon from '../components/Icon'
import DeleteDialog from '../components/DeleteDialog'
import Fold from '../components/Fold'
import WalletForm from '../components/WalletForm'
import ProfileShell from '../components/ProfileShell'
import { FeedbackList, Impression } from '../components/Feedback'
import { useReconnects } from '../lib/connection'
import { num } from '../lib/format'
import { useTitle } from '../lib/useTitle'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import './Profile.css'

/** My own totals: what I sold and bought, and what others said. */
function useSummary() {
  const [summary, setSummary] = useState<TradeSummary | null>(null)
  const [error, setError] = useState('')
  const reconnects = useReconnects()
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
    <div className="skel" style={{ height: 160, borderRadius: 10 }} />
  )

function Deals({ title, deals, to, go, option }: { title: string; deals: DealTotals; to: string; go: string; option?: boolean }) {
  const { t, money } = useLocale()
  const n = num(deals.count)
  const rest = [
    deals.open > 0 && t(`${num(deals.open)} open`, `${num(deals.open)} जारी`, `${num(deals.open)} 笔进行中`),
    deals.disputed > 0 && t(`${num(deals.disputed)} disputed`, `${num(deals.disputed)} विवाद में`, `${num(deals.disputed)} 笔有争议`),
  ].filter(Boolean)
  return (
    <Link className="panel profile__deals" to={to} replace={option}>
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

export default function Profile() {
  const { t } = useLocale()
  const { me } = useStore()
  const { summary, error } = useSummary()
  useTitle(t('Your profile', 'आपकी प्रोफ़ाइल', '我的资料'))
  const stores = me?.stores ?? []
  const mainStore = stores.find((s) => s.status === 'approved') ?? stores[0]
  // A single approved store needs no list: the "My store" tile is enough.
  const listed = stores.length > 1 || stores.some((s) => s.status !== 'approved') ? stores : []
  const orders = t('See orders', 'ऑर्डर देखें', '查看订单')

  return (
    <ProfileShell>
      {!summary ? (
        <Waiting error={error} />
      ) : (
        <>
          <Impression totals={summary.feedback} own />
          <div className="profile__trade">
            <Deals
              title={t('You sold', 'आपने बेचा', '我卖出的')}
              deals={summary.sold}
              to={mainStore ? `/sell/orders?store=${mainStore.id}` : '/sell?store=new'}
              go={mainStore ? orders : t('Start selling', 'बेचना शुरू करें', '开始出售')}
            />
            <Deals title={t('You bought', 'आपने खरीदा', '我买到的')} deals={summary.bought} to="/account" go={orders} option />
          </div>
          <p className="profile__private">
            <Icon name="lock" size={13} /> {t('Only you see the amounts. Others see just the counts.', 'रकम सिर्फ़ आपको दिखती है। दूसरों को सिर्फ़ गिनती दिखती है।', '金额只有你能看到，别人只能看到笔数。')}
          </p>
        </>
      )}

      <nav className="profile__tiles" aria-label={t('Shortcuts', 'शॉर्टकट', '快捷入口')}>
        <Link className="panel" to="/wishlist">
          <Icon name="heart" size={22} />
          {t('Wishlist', 'पसंदीदा', '心愿单')}
        </Link>
        {mainStore ? (
          <Link className="panel" to={`/sell?store=${mainStore.id}`}>
            <Icon name="store" size={22} />
            {t('My store', 'मेरा स्टोर', '我的店铺')}
          </Link>
        ) : (
          <Link className="panel" to="/sell?store=new">
            <Icon name="plus" size={22} />
            {t('Start selling', 'बेचना शुरू करें', '开始出售')}
          </Link>
        )}
        {/* opens the live chat right here, no page change */}
        <button type="button" className="panel" onClick={openSupport}>
          <Icon name="headset" size={22} />
          {t('Customer support', 'कस्टमर सपोर्ट', '客服')}
        </button>
      </nav>

      {mainStore && (
        <div className="panel profile__stores">
          {listed.map((s) => (
            <Link key={s.id} to={`/sell?store=${s.id}`}>
              <Icon name="store" size={18} />
              <span>
                @{s.slug}
                {s.status === 'pending' && (s.applicationMessages.at(-1)?.by === 'admin'
                  ? t(' · Reply needed',' · जवाब दें',' · 等待回复') : t(' · Pending',' · समीक्षा जारी',' · 审核中'))}
                {s.status === 'rejected' && t(' · Declined',' · अस्वीकृत',' · 未通过')}
              </span>
            </Link>
          ))}
          <Link to="/sell?store=new">
            <Icon name="plus" size={18} />
            <span>{t('Apply for another store', 'एक और स्टोर खोलें', '申请新店铺')}</span>
          </Link>
        </div>
      )}
    </ProfileShell>
  )
}

export function ProfileDetails() {
  const { t } = useLocale()
  const { me, setMe, toast } = useStore()
  const user = me?.user
  useTitle(t('My details', 'मेरी जानकारी', '我的信息'))
  const [username, setUsername] = useState(user?.username ?? '')
  const [name, setName] = useState(user?.name ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [leaving, setLeaving] = useState(false)
  if (!user) return null

  const dirty = username !== user.username || name.trim() !== user.name
  const validHandle = /^[a-z0-9_]{3,20}$/.test(username)
  const valid = validHandle && Boolean(name.trim())

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!dirty || !valid) return
    setBusy(true)
    setError('')
    try {
      const r = await profileApi.save({ username, name: name.trim() })
      setMe({ ...me, user: r.user, store: me?.store ?? null })
      toast({ title: t('Profile updated', 'प्रोफ़ाइल बदल गई', '资料已更新'), body: `${r.user.name} · @${r.user.username}` })
      setName(r.user.name)
      setUsername(r.user.username)
    } catch (x) {
      setError((x as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <ProfileShell>
      <form className="panel profile__form" onSubmit={save}>
        <h2>{t('Your details', 'आपकी जानकारी', '你的信息')}</h2>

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

        <div className="field">
          <label htmlFor="profile-email">{t('Email', 'ईमेल', '电子邮箱')}</label>
          <div className="profile__locked">
            <input id="profile-email" value={user.email} readOnly aria-describedby="email-note" />
            <button type="button" className="btn btn--ghost" onClick={openSupport}>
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
                setError('')
              }}
            >
              {t('Cancel', 'रद्द करें', '取消')}
            </button>
          </div>
        )}
      </form>

      <WalletForm />

      <Fold
        icon="settings"
        title={t('Account settings', 'अकाउंट सेटिंग्स', '账号设置')}
        note={t('More options for your account', 'आपके अकाउंट के और विकल्प', '更多账号选项')}
      >
        <div className="danger-zone">
          <div>
            <h3>{t('Delete your account', 'अपना अकाउंट डिलीट करें', '删除账号')}</h3>
            <p>{t('Removes your profile, your stores and everything in them.', 'आपकी प्रोफ़ाइल, आपके स्टोर और उनका सब कुछ हट जाएगा।', '删除你的资料、店铺及其全部内容。')}</p>
          </div>
          <button type="button" className="btn btn--danger" onClick={() => setLeaving(true)}>
            <Icon name="trash" /> {t('Delete account', 'अकाउंट डिलीट करें', '删除账号')}
          </button>
        </div>
      </Fold>
      {leaving && (
        <DeleteDialog
          title={t('Delete your account?', 'अपना अकाउंट डिलीट करें?', '删除你的账号？')}
          points={[
            t('Your name, email, wishlist, chats and stores are removed.', 'आपका नाम, ईमेल, विशलिस्ट, चैट और स्टोर हट जाएँगे।', '你的姓名、邮箱、心愿单、聊天和店铺都会被删除。'),
            t('You lose access to codes in past orders. Save them first.', 'पुराने ऑर्डर के कोड फिर नहीं दिखेंगे। पहले उन्हें सेव कर लें।', '你将无法再查看以往订单中的兑换码，请先保存。'),
            t('Order records and reviews stay, under the name “Deleted user”.', 'ऑर्डर के रिकॉर्ड और समीक्षाएँ “Deleted user” नाम से रहेंगी।', '订单记录和评价会以“Deleted user”的名义保留。'),
            t('Unpaid orders are canceled. Paid ones must be finished first.', 'बिना भुगतान वाले ऑर्डर रद्द होंगे। भुगतान वाले पहले पूरे होने चाहिए।', '未付款订单会取消，已付款订单须先完成。'),
          ]}
          label={t('Enter your password to confirm', 'पक्का करने के लिए पासवर्ड लिखें', '输入密码以确认')}
          password
          confirm={t('Delete forever', 'हमेशा के लिए डिलीट करें', '永久删除')}
          onClose={() => setLeaving(false)}
          onConfirm={async (password) => {
            await profileApi.remove(password)
            localStorage.removeItem('im.cart')
            window.location.assign('/')
          }}
        />
      )}
    </ProfileShell>
  )
}

export function ProfileFeedback() {
  const { t } = useLocale()
  const { me } = useStore()
  const { summary, error } = useSummary()
  useTitle(t('Your feedback', 'आपका फ़ीडबैक', '我的评价'))
  const username = me?.user?.username
  // orders exist only once a store is approved
  const store = me?.stores?.find((s) => s.status === 'approved') ?? me?.stores?.[0]
  const open = store?.status === 'approved'
  return (
    <ProfileShell>
      {!summary || !username ? (
        <Waiting error={error} />
      ) : (
        <>
          <Impression totals={summary.feedback} own />
          <FeedbackList username={username} totals={summary.feedback} />
          {summary.feedback.seller.up + summary.feedback.seller.down + summary.feedback.buyer.up + summary.feedback.buyer.down === 0 && (
            <div className="profile__trade">
              <Link className="panel profile__deals" to={store ? `/sell${open ? '/orders' : ''}?store=${store.id}` : '/sell?store=new'}>
                <h2>{t('As a seller', 'विक्रेता के रूप में', '作为卖家')}</h2>
                <small>{t('Sell and deliver a product, then the buyer can rate you.', 'प्रोडक्ट बेचकर डिलीवर करें, फिर खरीदार आपको रेट कर सकता है।', '卖出并交付商品后，买家可以评价你。')}</small>
                <span>
                  {open ? t('See orders', 'ऑर्डर देखें', '查看订单') : store ? t('My store', 'मेरा स्टोर', '我的店铺') : t('Start selling', 'बेचना शुरू करें', '开始出售')} <Icon name="chevronRight" size={14} />
                </span>
              </Link>
              <Link className="panel profile__deals" to="/account" replace>
                <h2>{t('As a buyer', 'खरीदार के रूप में', '作为买家')}</h2>
                <small>{t('Buy something, then the seller can rate you.', 'कुछ खरीदें, फिर विक्रेता आपको रेट कर सकता है।', '购买商品后，卖家可以评价你。')}</small>
                <span>
                  {t('My orders', 'मेरे ऑर्डर', '我的订单')} <Icon name="chevronRight" size={14} />
                </span>
              </Link>
            </div>
          )}
        </>
      )}
    </ProfileShell>
  )
}
