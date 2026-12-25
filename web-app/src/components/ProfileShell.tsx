import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink } from 'react-router'
import { getUser, profileApi } from '../api'
import type { PublicUser } from '../api/types'
import { useReconnects } from '../lib/connection'
import { num } from '../lib/format'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import { percent } from './Feedback'
import Icon from './Icon'
import Photo, { Face, PhotoButton } from './Photo'
import '../pages/Profile.css'

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?'

/** Kept between the five pages, so the panel doesn't go blank each time one opens. */
let known: PublicUser | null = null

/** The panel's facts, the same ones others see on the public page. */
function Info({ username }: { username: string }) {
  const { t, date } = useLocale()
  const [user, setUser] = useState(known?.username === username ? known : null)
  const reconnects = useReconnects()
  useEffect(() => {
    const ctrl = new AbortController()
    getUser(username, ctrl.signal)
      .then((r) => setUser((known = r.user)))
      .catch(() => undefined) // only extra facts: the page itself reports a lost connection
    return () => ctrl.abort()
  }, [username, reconnects])
  const all = user && { up: user.feedback.seller.up + user.feedback.buyer.up, down: user.feedback.seller.down + user.feedback.buyer.down }
  return (
    <dl className="profile__info">
      <div className="profile__counts">
        <div>
          <dt>{t('Sold', 'बेचे', '卖出')}</dt>
          <dd className="tnum">{user && num(user.stats.sold)}</dd>
        </div>
        <div>
          <dt>{t('Bought', 'खरीदे', '买到')}</dt>
          <dd className="tnum">{user && num(user.stats.bought)}</dd>
        </div>
      </div>
      <div>
        <dt>{t('Feedback', 'फ़ीडबैक', '评价')}</dt>
        <dd>{all && (all.up + all.down ? t(`${percent(all)}% positive`, `${percent(all)}% पसंद`, `好评率 ${percent(all)}%`) : t('None yet', 'अभी कोई नहीं', '暂无'))}</dd>
      </div>
      {user && user.stores.length > 0 && (
        <div>
          <dt>{t('Store', 'स्टोर', '店铺')}</dt>
          {user.stores.map((s) => (
            <dd key={s.slug}>
              <Link to={`/store/${s.slug}`}>{s.name}</Link>
            </dd>
          ))}
        </div>
      )}
      <div>
        <dt>{t('Member since', 'सदस्य बने', '加入时间')}</dt>
        <dd>{user && date(user.createdAt, { dateStyle: 'medium' })}</dd>
      </div>
    </dl>
  )
}

/** Shared by the five profile pages: who you are on the left, your options and the open one on the right. */
export default function ProfileShell({ children }: { children: ReactNode }) {
  const { t } = useLocale()
  const { me, signOut } = useStore()
  const user = me?.user
  if (!user) return null
  const options = [
    { to: '/profile', icon: 'user', name: t('Overview', 'सारांश', '概览') },
    { to: '/account', icon: 'bag', name: t('My orders', 'मेरे ऑर्डर', '我的订单') },
    { to: '/profile/feedback', icon: 'thumbUp', name: t('Feedback', 'फ़ीडबैक', '评价') },
    { to: '/profile/details', icon: 'settings', name: t('My details', 'मेरी जानकारी', '我的信息') },
    { to: '/profile/security', icon: 'shield', name: t('Security', 'सुरक्षा', '安全') },
  ] as const

  return (
    <main id="main" className="container page profile">
      <section className="panel profile__card">
        <div className="cover profile__cover">
          {user.cover && <Photo sources={[user.cover]} />}
          <PhotoButton
            wide
            photo={user.cover}
            title={t('Background', 'बैकग्राउंड', '背景图')}
            label={user.cover ? t('Change background', 'बैकग्राउंड बदलें', '更换背景') : t('Add background', 'बैकग्राउंड जोड़ें', '添加背景')}
            save={(f) => profileApi.savePhoto('cover', f)}
            remove={() => profileApi.removePhoto('cover')}
          />
        </div>
        <div className="profile__id">
          <div className="profile__avatar">
            <Face src={user.avatar}>
              <span aria-hidden="true">{initials(user.name)}</span>
            </Face>
            <PhotoButton
              photo={user.avatar}
              title={t('Profile photo', 'प्रोफ़ाइल फ़ोटो', '头像')}
              label={user.avatar ? t('Change photo', 'फ़ोटो बदलें', '更换头像') : t('Add a photo', 'फ़ोटो जोड़ें', '添加头像')}
              save={(f) => profileApi.savePhoto('avatar', f)}
              remove={() => profileApi.removePhoto('avatar')}
            />
          </div>
          <div className="profile__who">
            <h1>{user.name}</h1>
            <Link className="profile__handle" to={`/u/${user.username}`} title={t('See how others see you', 'देखें दूसरों को आप कैसे दिखते हैं', '查看别人看到的你')}>
              @{user.username}
            </Link>
          </div>
          <Info username={user.username} />
          <div className="profile__acts">
            <Link className="btn btn--ghost profile__public" to={`/u/${user.username}`}>
              <Icon name="eye" size={16} /> {t('Public profile', 'पब्लिक प्रोफ़ाइल', '公开主页')}
            </Link>
            <button type="button" className="btn btn--ghost profile__out" onClick={signOut}>
              {t('Sign out', 'साइन आउट करें', '退出登录')}
            </button>
          </div>
        </div>
      </section>

      <div className="profile__main">
        {/* NavLink marks the open page with aria-current */}
        <nav className="panel profile__tabs" aria-label={t('Your profile', 'आपकी प्रोफ़ाइल', '我的资料')}>
          {options.map((o) => (
            <NavLink key={o.to} to={o.to} end replace>
              <Icon name={o.icon} size={18} />
              {o.name}
            </NavLink>
          ))}
        </nav>
        {children}
      </div>
    </main>
  )
}
