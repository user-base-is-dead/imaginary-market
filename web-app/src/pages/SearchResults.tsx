import Loading from '../components/Loading'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { searchStores, searchUsers } from '../api'
import type { SearchScope, StoreHit, UserHit } from '../api/types'
import { isScope, searchUrl, useScopeLabels } from '../components/Header'
import StoreBadges from '../components/StoreBadges'
import Icon from '../components/Icon'
import { Face } from '../components/Photo'
import { BesideBack } from '../components/Back'
import { num } from '../lib/format'
import { avatarTone } from '../lib/avatarTone'
import { useReconnects } from '../lib/connection'
import { useTitle } from '../lib/useTitle'
import { useLocale } from '../state/locale'
import Listing from './Listing'
import './SearchResults.css'

/*
 * Search looks through products, stores and users. The scope picked in the
 * search box comes along as ?in=…, and the same choice sits on top of the
 * results as tabs, so it can be changed after searching too.
 */

export function useSearchScope(): [string, SearchScope] {
  const [params] = useSearchParams()
  const scope = params.get('in')
  return [params.get('q')?.trim() ?? '', isScope(scope) ? scope : 'all']
}

/** All · Products · Stores · Users, above the results. */
export function SearchTabs({ counts }: { counts?: Partial<Record<SearchScope, number>> }) {
  const [q, scope] = useSearchScope()
  const labels = useScopeLabels()
  const { t } = useLocale()
  return (
    <nav className="stabs" aria-label={t('Search in', 'इसमें खोजें', '搜索范围')}>
      {(['all', 'products', 'stores', 'users'] as const).map((s) => (
        <Link key={s} to={searchUrl(q, s)} className={'stabs__tab' + (s === scope ? ' is-on' : '')} aria-current={s === scope ? 'page' : undefined} replace>
          {labels[s]}
          {counts?.[s] != null && <span className="tnum">{num(counts[s]!)}</span>}
        </Link>
      ))}
    </nav>
  )
}

export function initialsOf(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join('') || '?'
  )
}

export function StoreCard({ s }: { s: StoreHit }) {
  const { t } = useLocale()
  return (
    <Link to={`/store/${s.slug}`} className="hit">
      <span className="hit__avatar">
        <Face src={s.logo}>{initialsOf(s.name)}</Face>
      </span>
      <span className="hit__body">
        <b>
          {s.name}
          <StoreBadges store={s} />
        </b>
        <small>
          {t(`${s.live} ${s.live === 1 ? 'product' : 'products'}`, `${s.live} प्रोडक्ट`, `${s.live} 件商品`)} · {t(`${num(s.sold)} sold`, `${num(s.sold)} बिके`, `已售 ${num(s.sold)}`)}
          {s.reviews ? ` · ★ ${s.rating.toFixed(1)}` : ''}
        </small>
        {s.about && <span className="hit__about">{s.about}</span>}
      </span>
      <Icon name="chevronRight" size={16} className="hit__go" />
    </Link>
  )
}

export function UserCard({ u }: { u: UserHit }) {
  const { t, date } = useLocale()
  return (
    <Link to={`/u/${u.username}`} className="hit">
      <span className="hit__avatar is-user" style={u.avatar ? undefined : { background: avatarTone(u.username), color: '#fff' }}>
        <Face src={u.avatar}>{u.username.slice(0, 1).toUpperCase()}</Face>
      </span>
      <span className="hit__body">
        <b>@{u.username}</b>
        <small>
          {u.store ? t(`Seller · ${u.store.name}`, `विक्रेता · ${u.store.name}`, `卖家 · ${u.store.name}`) : t('Buyer', 'खरीदार', '买家')} ·{' '}
          {t('joined', 'जुड़े', '加入于')} {date(u.createdAt, { month: 'short', year: 'numeric' })}
        </small>
      </span>
      <Icon name="chevronRight" size={16} className="hit__go" />
    </Link>
  )
}

/** On the All tab: the best matching stores and users, above the products. */
export function SearchExtras() {
  const [q] = useSearchScope()
  const { t } = useLocale()
  const labels = useScopeLabels()
  const [stores, setStores] = useState<{ items: StoreHit[]; total: number; near: boolean } | null>(null)
  const [users, setUsers] = useState<{ items: UserHit[]; total: number } | null>(null)
  const reconnects = useReconnects()
  useEffect(() => {
    setStores(null)
    setUsers(null)
  }, [q])
  useEffect(() => {
    if (!q) return
    const ctrl = new AbortController()
    searchStores(q, 1, ctrl.signal).then(setStores).catch(() => undefined)
    // people whose name is only close to it would be noise next to products
    searchUsers(q, 1, ctrl.signal).then((r) => setUsers(r.near ? null : r)).catch(() => undefined)
    return () => ctrl.abort()
  }, [q, reconnects])
  const blocks = [
    ['stores', stores, (s: StoreHit) => <StoreCard key={s.id} s={s} />],
    ['users', users, (u: UserHit) => <UserCard key={u.username} u={u} />],
  ] as const
  if (!stores?.total && !users?.total) return null
  return (
    <div className="sextras">
      {blocks.map(([kind, res, card]) =>
        res?.total ? (
          <section key={kind} className="sextras__block">
            <header>
              <h2>
                {kind === 'stores' && stores?.near ? t('Similar stores', 'मिलते-जुलते स्टोर', '相似店铺') : labels[kind]} <span className="tnum">{num(res.total)}</span>
              </h2>
              {res.total > 3 && (
                <Link to={searchUrl(q, kind)} replace>
                  {t('See all', 'सभी देखें', '查看全部')} <Icon name="chevronRight" size={14} />
                </Link>
              )}
            </header>
            <div className="hits">{(res.items as (StoreHit & UserHit)[]).slice(0, 3).map((x) => card(x))}</div>
          </section>
        ) : null,
      )}
    </div>
  )
}

/** The Stores or Users tab: a full, paged list of matches. */
function SideResults({ kind }: { kind: 'stores' | 'users' }) {
  const [q] = useSearchScope()
  const { t } = useLocale()
  const labels = useScopeLabels()
  const asked = kind + ' ' + q
  // The page and the results belong to what was searched for; another search starts with neither.
  const [at, setAt] = useState({ asked, page: 1 })
  const page = at.asked === asked ? at.page : 1
  const setPage = (n: number) => setAt({ asked, page: n })
  const [found, setFound] = useState<{ key: string; items: (StoreHit | UserHit)[]; total: number; near: boolean }>()
  const key = asked + ' ' + page
  const res = !q ? { items: [], total: 0, near: false } : found?.key === key ? found : null
  const [error, setError] = useState('')
  const reconnects = useReconnects()
  useTitle(q ? `${labels[kind]}: ${q}` : labels[kind])
  useEffect(() => {
    if (!q) return
    const ctrl = new AbortController()
    setError('')
    ;(kind === 'stores' ? searchStores(q, page, ctrl.signal) : searchUsers(q, page, ctrl.signal))
      .then((r) => setFound({ key, ...r }))
      .catch((e: Error) => e.name !== 'AbortError' && setError(e.message))
    return () => ctrl.abort()
  }, [key, reconnects])
  const pages = res ? Math.max(1, Math.ceil(res.total / 24)) : 1

  return (
      <main id="main" className="container sresults">
        <BesideBack>
          <nav className="crumbs" aria-label={t('Breadcrumb', 'पेज का पथ', '面包屑导航')}>
            <Link to="/">{t('Home', 'होम', '首页')}</Link>
            <Icon name="chevronRight" size={13} />
            <span aria-current="page">{t('Search', 'खोज', '搜索')}</span>
          </nav>
        </BesideBack>
        <header className="sresults__head">
          <h1>{q ? `“${q}”` : t('Search', 'खोज', '搜索')}</h1>
          <p>
            {res?.near
              ? t('No exact match. These names come close.', 'हूबहू नाम नहीं मिला। ये मिलते-जुलते हैं।', '没有完全匹配的名称，以下较为接近。')
              : res
              ? t(`${num(res.total)} ${res.total === 1 ? (kind === 'stores' ? 'store' : 'user') : labels[kind].toLowerCase()} found`, `${num(res.total)} ${labels[kind]} मिले`, `找到 ${num(res.total)} 个${labels[kind]}`)
              : ' '}
          </p>
        </header>
        <SearchTabs counts={res ? { [kind]: res.total } : undefined} />
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : !res ? (
          <Loading kind="rows" />
        ) : res.items.length ? (
          <>
            <div className="hits hits--grid">
              {res.items.map((x) => (kind === 'stores' ? <StoreCard key={(x as StoreHit).id} s={x as StoreHit} /> : <UserCard key={(x as UserHit).username} u={x as UserHit} />))}
            </div>
            {pages > 1 && (
              <div className="sresults__pages">
                <button type="button" className="btn btn--ghost btn--sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  {t('Previous', 'पिछला', '上一页')}
                </button>
                <span className="tnum">
                  {page} / {pages}
                </span>
                <button type="button" className="btn btn--ghost btn--sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                  {t('Next', 'अगला', '下一页')}
                </button>
              </div>
            )}
          </>
        ) : (
          <section className="sresults__empty">
            <Icon name="search" size={28} />
            <h2>{q ? t(`No ${labels[kind].toLowerCase()} match “${q}”`, `“${q}” से कोई ${labels[kind]} नहीं मिला`, `没有与“${q}”匹配的${labels[kind]}`) : t('Type something to search', 'खोजने के लिए कुछ लिखें', '输入关键词开始搜索')}</h2>
            <p>{kind === 'users' ? t('Users are found by their username.', 'यूज़र उनके यूज़रनेम से मिलते हैं।', '用户按用户名搜索。') : t('Stores are found by their name.', 'स्टोर उनके नाम से मिलते हैं।', '店铺按名称搜索。')}</p>
          </section>
        )}
      </main>
  )
}

/** /search: products (with stores and users on top for All), or only stores, or only users. */
export default function SearchPage() {
  const [, scope] = useSearchScope()
  if (scope === 'stores' || scope === 'users') return <SideResults kind={scope} />
  return <Listing mode="search" />
}
