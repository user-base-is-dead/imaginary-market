import Loading from '../components/Loading'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { getUser } from '../api'
import type { PublicUser } from '../api/types'
import { AdminUserActions } from '../components/AdminTools'
import StoreBadges from '../components/StoreBadges'
import Icon from '../components/Icon'
import Photo, { Face } from '../components/Photo'
import { FeedbackList, Impression } from '../components/Feedback'
import { useReconnects } from '../lib/connection'
import { num } from '../lib/format'
import { useTitle } from '../lib/useTitle'
import { avatarTone } from '../lib/avatarTone'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import NotFound from './NotFound'
import { initialsOf } from './SearchResults'
import './SearchResults.css'

/** Someone's public page: username, join date, deal counts, feedback and stores. Never their name, email or amounts. */
export default function UserPage() {
  const { username = '' } = useParams()
  return <PublicProfile key={username} username={username} />
}

function PublicProfile({ username }: { username: string }) {
  const { t, date } = useLocale()
  const { me } = useStore()
  const [user, setUser] = useState<PublicUser | null>(null)
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState('')
  const reconnects = useReconnects()
  useTitle('@' + username)

  useEffect(() => {
    const ctrl = new AbortController()
    setError('')
    getUser(username, ctrl.signal)
      .then((r) => setUser(r.user))
      .catch((e: Error & { status?: number }) => {
        if (e.name === 'AbortError') return
        if (e.status === 404) setMissing(true)
        else setError(e.message)
      })
    return () => ctrl.abort()
  }, [username, reconnects])

  if (missing) return <NotFound />
  return (
    <main id="main" className="container upage">
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : !user ? (
        <Loading />
      ) : (
        <>
          <section className="panel upage__card">
            {user.cover && (
              <div className="cover upage__cover">
                <Photo sources={[user.cover]} />
              </div>
            )}
            <span className="hit__avatar is-user upage__avatar" style={user.avatar ? undefined : { background: avatarTone(user.username), color: '#fff' }}>
              <Face src={user.avatar}>{user.username.slice(0, 1).toUpperCase()}</Face>
            </span>
            <div className="upage__who">
              <h1>@{user.username}</h1>
              <p>
                {user.store ? t('Seller', 'विक्रेता', '卖家') : t('Buyer', 'खरीदार', '买家')} ·{' '}
                {t('Member since', 'सदस्य', '加入于')} {date(user.createdAt, { month: 'long', year: 'numeric' })}
              </p>
            </div>
            {user.username === me?.user?.username && (
              <Link className="btn btn--ghost btn--sm" to="/profile/details">
                {t('Edit profile', 'प्रोफ़ाइल बदलें', '编辑资料')}
              </Link>
            )}
            <dl className="upage__stats">
              <div>
                <dt>{t('Sold', 'बेचे', '卖出')}</dt>
                <dd className="tnum">{num(user.stats.sold)}</dd>
              </div>
              <div>
                <dt>{t('Bought', 'खरीदे', '买到')}</dt>
                <dd className="tnum">{num(user.stats.bought)}</dd>
              </div>
              <div>
                <dt>{t('Reviews', 'लिखी समीक्षाएँ', '发表评价')}</dt>
                <dd className="tnum">{num(user.stats.reviews)}</dd>
              </div>
            </dl>
          </section>
          <AdminUserActions key={'admin-' + user.username} username={user.username} onPhotosGone={() => setUser({ ...user, avatar: null, cover: null })} />
          <Impression totals={user.feedback} />
          {user.stores.length > 0 && (
            <section className="panel upage__store">
              <span className="upage__label">
                {t('Stores', 'स्टोर', '店铺')} · {num(user.stores.length)}
              </span>
              {user.stores.map((store) => (
                <div className="upage__row" key={store.slug}>
                  <Link to={`/store/${store.slug}`} className="hit">
                    <span className="hit__avatar">
                      <Face src={store.logo}>{initialsOf(store.name)}</Face>
                    </span>
                    <span className="hit__body">
                      <b>
                        {store.name}
                        <StoreBadges store={store} />
                      </b>
                      <small>@{store.slug}</small>
                    </span>
                    <Icon name="chevronRight" size={16} className="hit__go" />
                  </Link>
                  {store.allowContact && user.username !== me?.user?.username && (
                    <Link
                      className="btn btn--ghost btn--sm"
                      to={'/chats?to=' + encodeURIComponent(user.username)}
                    >
                      <Icon name="chat" size={16} /> {t('Contact owner', 'मालिक से संपर्क करें', '联系店主')}
                    </Link>
                  )}
                </div>
              ))}
            </section>
          )}
          <FeedbackList key={user.username} username={user.username} totals={user.feedback} />
        </>
      )}
    </main>
  )
}
