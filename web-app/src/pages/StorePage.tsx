import { Entries } from '../components/Feedback'
import { getUser } from '../api'
import Loading from '../components/Loading'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { followStore, getStore, listProducts } from '../api'
import type { ProductPage, PublicStore, SortKey } from '../api/types'
import { AdminStoreActions } from '../components/AdminTools'
import { countryName } from '../components/PlaceFields'
import { BadgeList } from '../components/StoreBadges'
import Icon from '../components/Icon'
import { useReconnects } from '../lib/connection'
import Photo, { Face } from '../components/Photo'
import ProductCard from '../components/ProductCard'
import Select from '../components/Select'
import { useTitle } from '../lib/useTitle'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import NotFound from './NotFound'
import './StorePage.css'

/*
 * A store's public profile: who the seller is, how they've done, and every
 * offer they have on sale. This is the store's page, apart from the seller's
 * personal account and from the Seller Center where they manage it.
 */

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?'

export default function StorePage() {
  const { slug = '' } = useParams()
  return <StoreView key={slug} slug={slug} />
}

function StoreView({ slug }: { slug: string }) {
  const reconnects = useReconnects()
  const { t, date, language } = useLocale()
  const { me, toast } = useStore()
  const navigate = useNavigate()
  const [followBusy, setFollowBusy] = useState(false)
  const [info, setInfo] = useState<PublicStore | null>(null)
  const [missing, setMissing] = useState(false)
  const [page, setPage] = useState<ProductPage | null>(null)
  const [sort, setSort] = useState<SortKey>('popular')
  const [q, setQ] = useState('')
  const [error, setError] = useState('')
  const [infoError, setInfoError] = useState('')
  const [moreBusy, setMoreBusy] = useState(false)
  /** goes up with every new list, so that a late "show more" isn't added to another one */
  const list = useRef(0)
  useTitle(info?.store.name ?? t('Store', 'स्टोर', '店铺'))

  useEffect(() => {
    const ctrl = new AbortController()
    getStore(slug, ctrl.signal)
      .then((i) => {
        setInfo(i)
        setInfoError('')
      })
      .catch((e: Error & { status?: number }) => {
        if (e.name === 'AbortError') return
        if (e.status === 404) setMissing(true)
        else setInfoError(e.message)
      })
    return () => ctrl.abort()
  }, [slug, reconnects])

  useEffect(() => {
    list.current++
    const ctrl = new AbortController()
    const timer = setTimeout(
      () => {
        listProducts({ store: slug, sort, q: q.trim() || undefined }, ctrl.signal)
          .then((p) => {
            setPage(p)
            setError('')
          })
          .catch((e: Error) => {
            if (e.name !== 'AbortError') setError(e.message)
          })
      },
      q ? 250 : 0,
    )
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [slug, sort, q, reconnects])

  const showMore = async () => {
    if (!page) return
    const mine = list.current
    setMoreBusy(true)
    try {
      const next = await listProducts({ store: slug, sort, q: q.trim() || undefined, page: page.page + 1 })
      if (mine !== list.current) return
      setPage((p) => p && { ...next, items: [...p.items, ...next.items.filter((n) => !p.items.some((x) => x.product.id === n.product.id))] })
    } catch (x) {
      toast({ title: (x as Error).message, tone: 'error' })
    } finally {
      setMoreBusy(false)
    }
  }

  if (missing) return <NotFound />
  const store = info?.store
  const stats = info?.stats
  const mine = me?.stores?.some((s) => s.slug === slug) ?? me?.store?.slug === slug
  const toggleFollow = async () => {
    if (!me?.user || me.user.guest) return navigate(`/login?next=${encodeURIComponent(`/store/${slug}`)}`)
    if (!info) return
    setFollowBusy(true)
    try {
      const r = await followStore(slug, !info.following)
      setInfo((i) => (i ? { ...i, following: r.following, stats: { ...i.stats, followers: r.followers } } : i))
      if (r.following)
        toast({
          title: t('Following', 'फ़ॉलो कर रहे हैं', '已关注'),
          body: t(
            'You’ll get a notification when this store releases a new product.',
            'इस स्टोर का नया प्रोडक्ट आते ही आपको सूचना मिलेगी।',
            '这家店铺发布新商品时，你会收到通知。',
          ),
          tone: 'success',
        })
    } catch (x) {
      toast({ title: (x as Error).message, tone: 'error' })
    } finally {
      setFollowBusy(false)
    }
  }

  return (
    <main id="main" className="container spage">
      <section className="panel spage__head">
        {store?.cover && (
          <div className="cover">
            <Photo sources={[store.cover]} />
          </div>
        )}
        <div className="spage__id">
          <span className="spage__avatar" aria-hidden="true">
            <Face src={store?.logo}>{store ? initialsOf(store.name) : ''}</Face>
          </span>
          <div className="spage__who">
            <h1>
              {store?.name ?? '\u00a0'}
              {store && <BadgeList store={store} size={22} />}
            </h1>
            {store && (
              <div className="store-facts">
                <b className="spage__handle">@{store.slug}</b>
                {store.country && <span><Icon name="globe" size={15}/>{countryName(store.country,language)}</span>}
                <span><Icon name="calendar" size={15}/>{t('Selling since','बेच रहे हैं','入驻于')} {date(store.createdAt,{month:'short',year:'numeric'})}</span>
                {store.owner && <Link to={`/u/${store.owner}`}><Icon name="user" size={15}/>{t('Owner','मालिक','店主')} @{store.owner}</Link>}
              </div>
            )}
          </div>
          {store?.allowContact && store.owner && !mine && (
            <Link
              className="btn btn--ghost spage__manage"
              to={'/chats?to=' + encodeURIComponent(store.owner)}
            >
              <Icon name="chat" size={16} /> {t('Contact owner', 'मालिक से संपर्क करें', '联系店主')}
            </Link>
          )}
          {info && !mine && (
            <button
              type="button"
              className={`btn spage__manage ${info.following ? 'btn--ghost' : 'btn--primary'}`}
              onClick={toggleFollow}
              disabled={followBusy}
              aria-pressed={info.following}
            >
              <Icon name={info.following ? 'check' : 'plus'} size={15} />
              {info.following ? t('Following', 'फ़ॉलो कर रहे हैं', '已关注') : t('Follow', 'फ़ॉलो करें', '关注')}
            </button>
          )}
          {mine && store && (
            <Link to={`/sell/profile?store=${store.id}`} className="btn btn--ghost spage__manage">
              <Icon name="edit" size={15} /> {t('Edit store profile', 'स्टोर प्रोफ़ाइल बदलें', '编辑店铺资料')}
            </Link>
          )}
        </div>
        {stats && (
          <dl className="spage__stats">
            <div>
              <dt>{t('Rating', 'रेटिंग', '评分')}</dt>
              <dd>
                {stats.reviews ? (
                  <>
                    {stats.rating.toFixed(1)} <Icon name="star" size={15} /> <small>({stats.reviews})</small>
                  </>
                ) : (
                  <small>{t('No reviews yet', 'अभी कोई समीक्षा नहीं', '暂无评价')}</small>
                )}
              </dd>
            </div>
            <div>
              <dt>{t('Followers', 'फ़ॉलोअर', '关注者')}</dt>
              <dd>{stats.followers}</dd>
            </div>
            <div>
              <dt>{t('On sale', 'बिक्री पर प्रोडक्ट', '在售商品')}</dt>
              <dd>{stats.live}</dd>
            </div>
            <div>
              <dt>{t('Sold', 'बिके आइटम', '已售')}</dt>
              <dd>{stats.sold}</dd>
            </div>
            <div>
              <dt>{t('Delivered', 'डिलीवर हुए ऑर्डर', '已完成订单')}</dt>
              <dd>{stats.delivered}</dd>
            </div>
          </dl>
        )}
        {store?.about.trim() ? <p className="spage__about">{store.about}</p> : null}
      </section>

      {store && (
        <AdminStoreActions
          store={store}
          onChange={(next) => setInfo((i) => (i ? { ...i, store: { ...i.store, ...next } } : i))}
        />
      )}

      {store?.owner && <SellerReviews key={store.owner} owner={store.owner}/>}
      <section className="spage__offers">
        <header className="spage__bar">
          <h2>
            {t('Products', 'प्रोडक्ट', '商品')} {page ? <span>{page.total}</span> : null}
          </h2>
          <label className="spage__search">
            <Icon name="search" size={16} />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t('Search this store', 'इस स्टोर में खोजें', '在本店搜索')}
            />
          </label>
          <Select<SortKey>
            sheet
            align="end"
            value={sort}
            onChange={setSort}
            label={t('Sort', 'क्रम', '排序')}
            options={[
              { value: 'popular', label: t('Popular', 'लोकप्रिय', '热门') },
              { value: 'newest', label: t('Newest', 'नए', '最新') },
              { value: 'price-asc', label: t('Price: low to high', 'कीमत: कम से ज़्यादा', '价格从低到高') },
              { value: 'price-desc', label: t('Price: high to low', 'कीमत: ज़्यादा से कम', '价格从高到低') },
            ]}
          />
        </header>
        {infoError || error ? (
          <p className="form-error" role="alert">
            {infoError || error}
          </p>
        ) : !page ? (
          <Loading kind="cards" />
        ) : page.items.length ? (
          <div className="pgrid">
            <div className="pgrid__inner">
              {page.items.map((h) => (
                <ProductCard key={h.product.id} product={h.product} variantIndex={h.vi} />
              ))}
            </div>
            {page.page < page.pages && (
              <button type="button" className="btn btn--ghost spage__more" onClick={showMore} disabled={moreBusy}>
                {moreBusy ? t('Loading…', 'लोड हो रहा है…', '加载中…') : t('Show more', 'और दिखाएँ', '显示更多')}
              </button>
            )}
          </div>
        ) : (
          <p className="panel spage__empty">
            {q
              ? t('No products match your search.', 'आपकी खोज से कोई प्रोडक्ट मेल नहीं खाता।', '没有匹配的商品。')
              : t(
                  'This store has nothing on sale right now.',
                  'इस स्टोर में अभी कुछ बिक्री पर नहीं है।',
                  '这家店铺目前没有在售商品。',
                )}
          </p>
        )}
      </section>
    </main>
  )
}

function SellerReviews({owner}:{owner:string}){
  const [counts,setCounts]=useState<{up:number;down:number}>()
  const [open,setOpen]=useState(false)
  useEffect(()=>{
    const ctrl=new AbortController()
    getUser(owner,ctrl.signal).then(r=>setCounts(r.user.feedback.seller)).catch(()=>{})
    return ()=>ctrl.abort()
  },[owner])
  if(!counts)return null
  return <details className="panel seller-reviews" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary><b>Seller feedback</b><span>{counts.up} likes</span><span>{counts.down} dislikes</span></summary>
    {open && <Entries username={owner} side="seller"/>}
  </details>
}
