import Loading from '../components/Loading'
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { categories, categoryById, getFollowing, listProducts } from '../api'
import type { CategoryId, Facet, ProductPage, SortKey } from '../api/types'
import { choiceKeys } from '../lib/choiceKeys'
import { categoriesLoaded, useCategories } from '../lib/categories'
import { symbols, useLocale } from '../state/locale'
import { useStore } from '../state/store'
import { useTitle } from '../lib/useTitle'
import CategoryIcon from '../components/art/CategoryIcon'
import { RetryButton } from '../components/Connection'
import { useReconnects } from '../lib/connection'
import { pageScroller } from '../lib/pageScroll'
import Icon from '../components/Icon'
import ProductCard from '../components/ProductCard'
import EmptyArt from '../components/art/EmptyArt'
import Select from '../components/Select'
import { BesideBack } from '../components/Back'
import NotFound from './NotFound'
import { SearchExtras, SearchTabs, useSearchScope } from './SearchResults'
import './Listing.css'

type Mode = 'category' | 'search' | 'deals' | 'popular' | 'following'

/** Pages of results seen lately, so Back shows them at once while a fresh copy loads. */
const seen = new Map<string, ProductPage>()

const MOBILE_FILTERS = '(max-width: 960px)'

const PRICE_PRESETS: [number | null, number | null][] = [
  [null, 250],
  [250, 1000],
  [1000, 5000],
  [5000, null],
]

const listParam = (v: string | null) => (v ? v.split(',').filter(Boolean) : [])
const numParam = (v: string | null) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined)

const MAX_PRICE = 2_000_000_000
/** A price bound from the address bar, by the same rules as the API: whole, not negative, or not there at all. */
const priceParam = (v: string | null) => {
  const n = numParam(v)
  return n != null && n >= 0 ? Math.min(MAX_PRICE, Math.round(n)) : undefined
}

function usePriceLabel() {
  const { money, t } = useLocale()
  return (min?: number | null, max?: number | null) => {
    if (min != null && max != null) return `${money(min)} – ${money(max)}`
    if (max != null) return t(`Up to ${money(max)}`, `${money(max)} तक`, `${money(max)} 及以下`)
    const amount = money(min ?? 0)
    return t(`${amount} and up`, `${amount} या ज़्यादा`, `${amount} 及以上`)
  }
}

function pageList(page: number, pages: number) {
  const keep = [...new Set([1, pages, page - 1, page, page + 1])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b)
  const out: (number | 'gap')[] = []
  keep.forEach((n, i) => {
    if (i && n - keep[i - 1] > 1) out.push('gap')
    out.push(n)
  })
  return out
}

/* --------------------------------- Filters -------------------------------- */

function Section({ title, children, extra }: { title: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <details className="fsec" open>
      <summary>
        <span>{title}</span>
        {extra}
        <Icon name="chevronDown" size={16} className="fsec__chev" />
      </summary>
      <div className="fsec__body">{children}</div>
    </details>
  )
}

function Check({ checked, onChange, label, count, radio, round }: { checked: boolean; onChange: () => void; label: ReactNode; count?: number; radio?: boolean; round?: boolean }) {
  return (
    <label className={`check${radio || round ? ' check--radio' : ''}`}>
      <input type="checkbox" checked={checked} onChange={onChange} />
      <span className="check__box" aria-hidden="true">
        <Icon name="check" size={12} strokeWidth={2.6} />
      </span>
      <span className="check__label">{label}</span>
      {count != null ? <span className="check__count tnum">{count}</span> : null}
    </label>
  )
}

/** How many names a filter shows before "Show more". */
const SHORT = 20

function FacetList({ facets, selected, onToggle, searchable }: { facets: Facet[]; selected: string[]; onToggle: (v: string) => void; searchable?: boolean }) {
  const [term, setTerm] = useState('')
  const [all, setAll] = useState(false)
  const { t } = useLocale()
  const searchBrands = t('Type to filter', 'नाम लिखकर खोजें', '输入名称筛选')
  const needle = term.trim().toLowerCase()
  // A to Z, so a buyer finds a name by where it stands
  const match = facets
    .filter((f) => f.name.toLowerCase().includes(needle))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))
  const head = all || needle ? match : match.slice(0, SHORT)
  const shown = [...head, ...match.filter((f) => selected.includes(f.name) && !head.includes(f))]
  return (
    <>
      {searchable && facets.length > 8 ? (
        <div className="fsearch">
          <Icon name="search" size={15} />
          <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder={searchBrands} aria-label={searchBrands} />
        </div>
      ) : null}
      <div className="checks">
        {shown.map((f) => (
          <Check key={f.name} round checked={selected.includes(f.name)} onChange={() => onToggle(f.name)} label={f.name} count={f.count} />
        ))}
        {!shown.length ? <p className="fsec__none">{t('No matches', 'कुछ नहीं मिला', '无匹配项')}</p> : null}
      </div>
      {!needle && match.length > SHORT ? (
        <button type="button" className="fsec__more" onClick={() => setAll((a) => !a)}>
          {all ? t('Show less', 'कम दिखाएँ', '收起') : t('Show more', 'और दिखाएँ', '显示更多')}
        </button>
      ) : null}
    </>
  )
}

function PriceFilter({ min, max, onApply }: { min?: number; max?: number; onApply: (min: number | null, max: number | null) => void }) {
  const { currency, toDisplay, toINR, t } = useLocale()
  const priceLabel = usePriceLabel()
  const digits = currency === 'USDT' ? 4 : currency === 'USD' ? 2 : 0
  const inputMode = digits ? 'decimal' : 'numeric'
  // Untouched bounds track live quotes. User edits stay in the selected currency until submitted.
  const [lo, setLo] = useState<string | null>(null)
  const [hi, setHi] = useState<string | null>(null)
  const display = (value?: number) => value == null ? '' : toDisplay(value).toFixed(digits)
  const valid = (value: string) => digits ? /^\d*\.?\d*$/.test(value) && (value.split('.')[1]?.length ?? 0) <= digits : /^\d*$/.test(value)
  const bound = (value: string | null, original?: number) => {
    if (value == null) return original ?? null
    if (!value || value === '.') return null
    return Math.min(MAX_PRICE, Math.round(toINR(Number(value))))
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const a = bound(lo, min)
    const b = bound(hi, max)
    setLo(null)
    setHi(null)
    if (a != null && b != null && a > b) onApply(b, a)
    else onApply(a, b)
  }
  return (
    <>
      <form className="price" onSubmit={submit}>
        <label>
          <input
            inputMode={inputMode}
            value={lo ?? display(min)}
            onChange={(e) => { if (valid(e.target.value)) setLo(e.target.value) }}
            placeholder={t('Min', 'न्यूनतम', '最低')}
            aria-label={t('Minimum price', 'न्यूनतम कीमत', '最低价')}
          />
        </label>
        <i aria-hidden="true">–</i>
        <label>
          <input
            inputMode={inputMode}
            value={hi ?? display(max)}
            onChange={(e) => { if (valid(e.target.value)) setHi(e.target.value) }}
            placeholder={t('Max', 'अधिकतम', '最高')}
            aria-label={t('Maximum price', 'अधिकतम कीमत', '最高价')}
          />
        </label>
        <button type="submit" className="price__go">
          {t('Apply price', 'कीमत लागू करें', '应用价格筛选')}
        </button>
      </form>
      <div className="checks">
        {PRICE_PRESETS.map(([a, b]) => {
          const on = (min ?? null) === a && (max ?? null) === b
          return <Check key={`${a}-${b}`} radio checked={on} onChange={() => (on ? onApply(null, null) : onApply(a, b))} label={priceLabel(a, b)} />
        })}
      </div>
    </>
  )
}

/* ---------------------------------- Page ---------------------------------- */

export default function Listing({ mode }: { mode: Mode }) {
  const { t, currency, money, language, category: localizedCategory } = useLocale()
  const priceLabel = usePriceLabel()
  const num = (n: number) => n.toLocaleString(language)
  const filters = t('Filters', 'फ़िल्टर', '筛选')
  const clear = t('Clear all', 'सभी हटाएँ', '全部清除')
  const sortBy = t('Sort by', 'क्रम', '排序方式')
  const offers = t('Top offers', 'बेहतरीन ऑफ़र', '精选优惠')
  const popularTitle = t('Most purchased', 'सबसे ज़्यादा ख़रीदे गए', '热销商品')
  const followingTitle = t('From stores you follow', 'आपके फ़ॉलो किए स्टोर से', '来自你关注的店铺')
  // the rail pages that aren't a category or a search
  const special = mode === 'deals' || mode === 'popular' || mode === 'following'
  const sorts: [SortKey, string][] = [
    ['relevance', t('Relevance', 'प्रासंगिकता', '相关度')],
    ['popular', t('Popularity', 'लोकप्रियता', '人气')],
    ['price-asc', t('Price — Low to High', 'कीमत — कम से ज़्यादा', '价格从低到高')],
    ['price-desc', t('Price — High to Low', 'कीमत — ज़्यादा से कम', '价格从高到低')],
    ['newest', t('Newest first', 'सबसे नए पहले', '最新上架')],
    ['discount', t('Discount', 'छूट', '折扣')],
    ['rating', t('Top rated', 'सबसे अच्छी रेटिंग', '评分最高')],
  ]
  const shortSort: Partial<Record<SortKey, string>> = {
    'price-asc': t('Lowest price', 'सबसे सस्ता', '价格最低'),
    'price-desc': t('Highest price', 'सबसे महँगा', '价格最高'),
  }
  const { category } = useParams()
  const [params, setParams] = useSearchParams()
  const [, scope] = useSearchScope()
  const [error, setError] = useState('')
  const [mobileFilters, setMobileFilters] = useState(() => window.matchMedia(MOBILE_FILTERS).matches)
  const drawer = useRef<HTMLDialogElement>(null)
  const closeFilters = useRef<HTMLButtonElement>(null)
  const top = useRef<HTMLDivElement>(null)
  const [allCats, setAllCats] = useState(false)
  const canSell = useStore().me?.store?.status === 'approved'
  useCategories()
  /** how many stores this shopper follows; only asked for when the Following page comes up empty */
  const [follows, setFollows] = useState<number | null>(null)

  const catId = (mode === 'category' ? category : params.get('cat') || undefined) as CategoryId | undefined
  const cat = catId && categoryById.has(catId) ? localizedCategory(catId) : undefined
  const q = mode === 'search' ? (params.get('q') ?? '').trim() : ''
  const store = mode === 'search' ? params.get('store') || undefined : undefined
  const brands = listParam(params.get('brand'))
  const regions = listParam(params.get('region'))
  const instant = params.get('instant') === '1'
  let min = priceParam(params.get('min'))
  let max = priceParam(params.get('max'))
  if (min != null && max != null && min > max) [min, max] = [max, min]
  const rating = numParam(params.get('rating'))
  const off = numParam(params.get('off'))
  const sortOptions = sorts.filter(([k]) => k !== 'relevance' || q)
  const sort = sortOptions.find(([k]) => k === params.get('sort'))?.[0] ?? (q ? 'relevance' : mode === 'deals' ? 'discount' : mode === 'following' ? 'newest' : 'popular')
  const page = numParam(params.get('page')) ?? 1
  const place = `${mode}|${category ?? ''}`
  const key = `${place}|${params.toString()}`
  const [data, setData] = useState<ProductPage | null>(() => seen.get(key) ?? null)
  const [loading, setLoading] = useState(true)
  const reconnects = useReconnects()
  const shownPlace = useRef(place)

  // Another page's products never stand in for this one's; a new filter on the same page keeps them, dimmed.
  useLayoutEffect(() => {
    const earlier = seen.get(key)
    if (earlier) setData(earlier)
    else if (shownPlace.current !== place) setData(null)
    shownPlace.current = place
  }, [key])

  useEffect(() => {
    if (mode === 'category' && !cat) return
    const ctrl = new AbortController()
    setLoading(!seen.has(key))
    setError('')
    const query = {
      category: cat?.id,
      store,
      q: q || undefined,
      deals: mode === 'deals',
      following: mode === 'following',
      brands,
      regions,
      delivery: instant ? ('instant' as const) : undefined,
      minPrice: min,
      maxPrice: max,
      minRating: rating,
      minOff: off,
      sort,
      page,
    }
    listProducts(query, ctrl.signal)
      .then((d) => {
        seen.delete(key)
        seen.set(key, d)
        if (seen.size > 30) seen.delete(seen.keys().next().value!)
        setData(d)
        setLoading(false)
      })
      .catch((e: Error) => {
        if (e.name === 'AbortError') return
        setError(e.message)
        setLoading(false)
      })
    return () => ctrl.abort()
    // `key` captures every input above
  }, [key, cat?.id, reconnects])

  const emptyFollowing = mode === 'following' && data?.total === 0
  useEffect(() => {
    if (!emptyFollowing) return
    const ctrl = new AbortController()
    getFollowing(ctrl.signal)
      .then((r) => setFollows(r.stores.length))
      .catch(() => undefined)
    return () => ctrl.abort()
  }, [emptyFollowing])

  useEffect(() => {
    const media = window.matchMedia(MOBILE_FILTERS)
    const updateLayout = () => setMobileFilters(media.matches)
    media.addEventListener('change', updateLayout)
    return () => media.removeEventListener('change', updateLayout)
  }, [])

  const title =
    mode === 'category'
      ? (cat?.name ?? '')
      : mode === 'deals'
        ? offers
        : mode === 'popular'
          ? popularTitle
          : mode === 'following'
            ? followingTitle
        : q
          ? t(`Results for “${q}”`, `“${q}” के नतीजे`, `“${q}”的搜索结果`)
          : max != null && min == null
            ? t(`Everything up to ${money(max)}`, `${money(max)} तक के सभी प्रोडक्ट`, `${money(max)} 及以下的商品`)
            : t('All products', 'सभी प्रोडक्ट', '全部商品')
  useTitle(title)

  if (mode === 'category' && !cat) {
    if (categoriesLoaded()) return <NotFound />
    return (
      <main id="main" className="container page">
        <div className="empty" role="alert">
          <h2>{t('Couldn’t load this category', 'यह श्रेणी लोड नहीं हो सकी', '无法加载此分类')}</h2>
          <RetryButton />
        </div>
      </main>
    )
  }

  const openFilters = () => {
    drawer.current?.showModal()
    closeFilters.current?.focus()
  }

  const update = (patch: Record<string, string | null>, resetPage = true) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) {
      if (v == null || v === '') next.delete(k)
      else next.set(k, v)
    }
    if (resetPage) next.delete('page')
    setParams(next)
  }
  const toggleIn = (k: 'brand' | 'region', value: string) => {
    const cur = listParam(params.get(k))
    const nextList = cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value]
    update({ [k]: nextList.join(',') || null })
  }
  const clearAll = () => {
    const next = new URLSearchParams()
    if (q) next.set('q', q)
    if (mode !== 'category' && catId) next.set('cat', catId)
    for (const k of ['in', 'store', 'sort']) if (params.get(k)) next.set(k, params.get(k)!)
    setParams(next)
  }
  const goPage = (n: number) => {
    update({ page: n <= 1 ? null : String(n) }, false)
    const el = top.current
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
    // on a wide screen the results scroll by themselves, on a small one the page does
    if (el && pageScroller() === el) el.scrollTo({ top: 0, behavior })
    else el?.scrollIntoView({ block: 'start', behavior })
  }

  const chips: { label: string; clear: () => void }[] = [
    ...brands.map((b) => ({ label: b, clear: () => toggleIn('brand', b) })),
    ...regions.map((r) => ({ label: r, clear: () => toggleIn('region', r) })),
    ...(instant ? [{ label: t('Instant delivery', 'तुरंत डिलीवरी', '即时发货'), clear: () => update({ instant: null }) }] : []),
    ...(min != null || max != null ? [{ label: priceLabel(min, max), clear: () => update({ min: null, max: null }) }] : []),
    ...(rating ? [{ label: t(`${rating}★ & above`, `${rating}★ या ज़्यादा`, `${rating}★ 及以上`), clear: () => update({ rating: null }) }] : []),
    ...(off ? [{ label: t(`${off}% off or more`, `${off}% या ज़्यादा छूट`, `至少优惠 ${off}%`), clear: () => update({ off: null }) }] : []),
  ]

  const facets = data?.facets
  // A seller may write a whole explanation as the region, which is nothing to filter by.
  const places = facets?.regions.filter((r) => r.name.length <= 30 && !/[,\n]/.test(r.name)) ?? []
  const total = data?.total ?? 0
  const start = data ? (data.page - 1) * 24 + 1 : 0
  const end = data ? start + data.items.length - 1 : 0
  /** Another category, with the filters that mean the same everywhere (not brand or region) and the sort kept. */
  const catLink = (id?: CategoryId) => {
    const next = new URLSearchParams()
    for (const k of ['min', 'max', 'instant', 'rating', 'off', 'sort']) if (params.get(k)) next.set(k, params.get(k)!)
    if (mode === 'category') return `${id ? `/c/${id}` : '/search'}${next.size ? `?${next}` : ''}`
    for (const k of ['in', 'store']) if (params.get(k)) next.set(k, params.get(k)!)
    if (q) next.set('q', q)
    if (id) next.set('cat', id)
    const qs = next.toString()
    return `${special ? `/${mode}` : '/search'}${qs ? `?${qs}` : ''}`
  }

  // A long category list starts short, so it can be open like the other filters without burying them.
  const CATS = 8
  const shownCats = allCats ? categories : categories.filter((c, i) => i < CATS || c.id === catId)

  const sidebar = (
    <>
      <div className="lside__head">
        <h2>{filters}</h2>
        {chips.length ? (
          <button type="button" className="lside__clear" onClick={clearAll}>
            {clear}
          </button>
        ) : null}
        <button ref={closeFilters} type="button" className="lside__close" onClick={() => drawer.current?.close()} aria-label={t('Close filters', 'फ़िल्टर बंद करें', '关闭筛选')}>
          <Icon name="x" size={18} />
        </button>
      </div>

      {facets && facets.brands.length > 0 ? (
        <Section title={t('Brands', 'ब्रांड', '品牌')}>
          <FacetList key={key.split('|').slice(0, 2).join('|')} facets={facets.brands} selected={brands} onToggle={(b) => toggleIn('brand', b)} searchable />
        </Section>
      ) : null}

      <Section title={t('Category', 'श्रेणी', '类别')} extra={cat ? <span className="fsec__pick">{cat.name}</span> : undefined}>
        <ul className="lcats">
          {mode !== 'category' ? (
            <li>
              <Link to={catLink()} className={!catId ? 'is-on' : ''}>
                {t('All categories', 'सभी श्रेणियाँ', '全部类别')}
              </Link>
            </li>
          ) : null}
          {shownCats.map((c) => (
            <li key={c.id}>
              <Link to={catLink(c.id)} className={c.id === catId ? 'is-on' : ''}>
                {localizedCategory(c.id).name}
              </Link>
            </li>
          ))}
        </ul>
        {categories.length > CATS ? (
          <button type="button" className="fsec__more" onClick={() => setAllCats((a) => !a)}>
            {allCats ? t('Show less', 'कम दिखाएँ', '收起') : t(`+ ${categories.length - shownCats.length} more`, `+ ${categories.length - shownCats.length} और`, `再显示 ${categories.length - shownCats.length} 项`)}
          </button>
        ) : null}
      </Section>

      <Section title={`${t('Price', 'कीमत', '价格')} (${symbols[currency]})`}>
        <PriceFilter key={`${currency}-${min}-${max}`} min={min} max={max} onApply={(a, b) => update({ min: a == null ? null : String(a), max: b == null ? null : String(b) })} />
      </Section>

      <Section title={t('Delivery', 'डिलीवरी', '发货方式')}>
        <label className="switch">
          <input type="checkbox" checked={instant} onChange={() => update({ instant: instant ? null : '1' })} />
          <span className="switch__track" aria-hidden="true" />
          <span className="switch__label">
            <Icon name="bolt" size={14} /> {t('Instant delivery only', 'सिर्फ़ तुरंत डिलीवरी', '仅即时发货')}
          </span>
        </label>
      </Section>

      <Section title={t('Customer rating', 'ग्राहकों की रेटिंग', '买家评分')}>
        <div className="checks">
          {[4.5, 4, 3].map((r) => (
            <Check
              key={r}
              radio
              checked={rating === r}
              onChange={() => update({ rating: rating === r ? null : String(r) })}
              label={
                <>
                  {r}
                  <Icon name="star" size={12} className="check__star" /> {t('& above', 'या ज़्यादा', '及以上')}
                </>
              }
            />
          ))}
        </div>
      </Section>

      <Section title={t('Discount', 'छूट', '折扣')}>
        <div className="checks">
          {[10, 20, 30, 50].map((d) => (
            <Check key={d} radio checked={off === d} onChange={() => update({ off: off === d ? null : String(d) })} label={t(`${d}% or more`, `${d}% या ज़्यादा`, `至少优惠 ${d}%`)} />
          ))}
        </div>
      </Section>

      {places.length > 1 ? (
        <Section title={t('Works in', 'उपलब्ध क्षेत्र', '适用地区')}>
          <FacetList facets={places} selected={regions} onToggle={(r) => toggleIn('region', r)} />
        </Section>
      ) : null}

      <div className="lside__foot">
        <button type="button" className="btn btn--primary btn--block" onClick={() => drawer.current?.close()}>
          {t(`Show ${num(total)} results`, `${num(total)} नतीजे दिखाएँ`, `查看 ${num(total)} 个结果`)}
        </button>
      </div>
    </>
  )

  return (
      <main id="main" className="container listing">
        {mobileFilters ? (
          <dialog
            ref={drawer}
            className="filter-dialog"
            aria-label={filters}
            onClick={(event) => {
              if (event.target === event.currentTarget) event.currentTarget.close()
            }}
          >
            <div className="lside">{sidebar}</div>
          </dialog>
        ) : (
          <aside className="lside" aria-label={filters}>
            {sidebar}
          </aside>
        )}

        <div className="lmain" ref={top} data-page-scroll>
          <section className="lhead">
            <BesideBack>
              <nav className="crumbs" aria-label={t('Breadcrumb', 'पेज का पथ', '面包屑导航')}>
                <Link to="/">{t('Home', 'होम', '首页')}</Link>
                <Icon name="chevronRight" size={13} />
                {mode === 'search' && cat ? (
                  <>
                    <Link to={`/c/${cat.id}`}>{cat.name}</Link>
                    <Icon name="chevronRight" size={13} />
                  </>
                ) : null}
                <span aria-current="page">{mode === 'category' ? cat?.name : special ? title : t('Search', 'खोज', '搜索')}</span>
              </nav>
            </BesideBack>
            <div className="lhead__row">
              {mode === 'category' && cat ? (
                <span className="lhead__icon">
                  <CategoryIcon id={cat.id} size={64} />
                </span>
              ) : special ? (
                <span className="lhead__icon">
                  <CategoryIcon id={mode === 'deals' ? 'offers' : mode} size={64} />
                </span>
              ) : null}
              <div className="lhead__text">
                <h1>{title}</h1>
                <p>
                  {mode === 'category'
                    ? cat?.blurb
                    : mode === 'deals'
                      ? t('Products priced at least 10% below their MRP.', 'एमआरपी पर कम से कम 10% छूट वाले प्रोडक्ट।', '比最高零售价低至少 10% 的商品。')
                      : mode === 'popular'
                        ? t('What buyers order most, across every store.', 'सभी स्टोर में खरीदारों के सबसे ज़्यादा ऑर्डर किए प्रोडक्ट।', '所有店铺中买家下单最多的商品。')
                      : mode === 'following'
                        ? t('Newest products from the stores you follow. Follow a store from its page.', 'आपके फ़ॉलो किए स्टोर के नए प्रोडक्ट। किसी स्टोर को उसके पेज से फ़ॉलो करें।', '你关注的店铺的最新商品。在店铺页即可关注。')
                      : store
                        ? t('Products from one store', 'एक ही स्टोर के प्रोडक्ट', '同一家店铺的商品')
                        : cat
                          ? t(`In ${cat.name}`, `${cat.name} में`, `类别：${cat.name}`)
                          : t('Across every category on imaginary', 'imaginary की सभी श्रेणियों में', '涵盖 imaginary 的全部类别')}
                </p>
              </div>
              {mode === 'category' && facets && facets.listings ? (
                <dl className="lhead__stats">
                  <div>
                    <dt>{t('Products', 'प्रोडक्ट', '商品')}</dt>
                    <dd className="tnum">{num(facets.listings)}</dd>
                  </div>
                  <div>
                    <dt>{t('Brands', 'ब्रांड', '品牌')}</dt>
                    <dd className="tnum">{facets.brands.length}</dd>
                  </div>
                  <div>
                    <dt>{t('From', 'शुरुआती कीमत', '起价')}</dt>
                    <dd className="tnum">{money(facets.priceMin)}</dd>
                  </div>
                </dl>
              ) : null}
            </div>
          </section>
          {mode === 'search' && (
            <>
              <SearchTabs counts={data ? { [scope]: total } : undefined} />
              {scope === 'all' && <SearchExtras />}
            </>
          )}

          {/* with nothing here and nothing picked there is nothing to filter */}
          {!error && (!data || total > 0 || chips.length > 0 || q) && <div className="lbar">
            <div className="lbar__count">
              {data && total ? (
                <span className="tnum">
                  {t(
                    `Showing ${num(start)}–${num(end)} of ${num(total)} results`,
                    `कुल ${num(total)} में से ${num(start)}–${num(end)} नतीजे`,
                    `共 ${num(total)} 个结果，显示第 ${num(start)}–${num(end)} 个`,
                  )}
                </span>
              ) : loading ? null : (
                t('No results', 'कोई नतीजा नहीं मिला', '暂无结果')
              )}
            </div>
            {/* nothing to sort when nothing matched; Filters stays, to undo them */}
            {total > 0 && <div className="lbar__sort" role="radiogroup" aria-label={sortBy} onKeyDown={choiceKeys}>
              <span className="lbar__label">{sortBy}</span>
              {sortOptions.map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={sort === k}
                  tabIndex={sort === k ? 0 : -1}
                  className={sort === k ? 'is-on' : ''}
                  onClick={() => update({ sort: k })}
                >
                  {label}
                </button>
              ))}
            </div>}
            <div className="lbar__mobile">
              <button type="button" className="btn btn--ghost btn--sm" aria-haspopup="dialog" onClick={openFilters}>
                <Icon name="sliders" size={16} /> {filters}{chips.length ? ` · ${chips.length}` : ''}
              </button>
              {total > 0 && <Select
                className="lbar__select"
                label={sortBy}
                heading={sortBy}
                prefix={<Icon name="sort" size={16} />}
                value={sort}
                options={sortOptions.map(([k, label]) => ({ value: k, label, short: shortSort[k] }))}
                onChange={(k) => update({ sort: k })}
                align="end"
                minWidth={220}
                sheet
              />}
            </div>
          </div>}

          {!error && data && q && (data.corrected || (!data.total && data.similar)) ? (
            <p className="lnote" role="status">
              {data.corrected
                ? t(`Nothing found for “${q}”. Showing results for “${data.corrected}”.`, `“${q}” से कुछ नहीं मिला। “${data.corrected}” के नतीजे दिखा रहे हैं।`, `没有找到“${q}”，正在显示“${data.corrected}”的结果。`)
                : data.similar!.kind === 'similar'
                  ? t(`No exact match for “${q}”. These come close.`, `“${q}” हूबहू नहीं मिला। ये इससे मिलते-जुलते हैं।`, `没有与“${q}”完全匹配的商品，以下较为接近。`)
                  : chips.length
                    ? t(`Nothing matches “${q}” with these filters. Have a look at these instead.`, `इन फ़िल्टर के साथ “${q}” नहीं मिला। इनमें से कुछ देखें।`, `在当前筛选条件下没有与“${q}”匹配的商品，不妨看看这些。`)
                    : t(`Nothing matches “${q}”. Have a look at these instead.`, `“${q}” से कुछ नहीं मिला। इनमें से कुछ देखें।`, `没有与“${q}”匹配的商品，不妨看看这些。`)}
            </p>
          ) : null}

          {chips.length ? (
            <div className="lchips">
              {chips.map((c) => (
                <button key={c.label} type="button" className="lchip" onClick={c.clear}>
                  {c.label}
                  <Icon name="x" size={13} strokeWidth={2.2} />
                </button>
              ))}
              <button type="button" className="lchips__clear" onClick={clearAll}>
                {clear}
              </button>
            </div>
          ) : null}

          {error ? (
            <div className="empty" role="alert">
              <h2>{t('Couldn’t load products', 'प्रोडक्ट लोड नहीं हो पाए', '无法加载商品')}</h2>
              <p>{error}</p>
              <div className="empty__actions">
                <RetryButton />
              </div>
            </div>
          ) : !data ? (
            <Loading kind="cards" />
          ) : data.items.length ? (
            <div className={`pgrid${loading ? ' is-loading' : ''}`} aria-busy={loading}>
              <div className="pgrid__inner">
                {data.items.map((h) => (
                  <ProductCard key={h.product.id} product={h.product} variantIndex={h.vi} />
                ))}
              </div>
            </div>
          ) : data.similar ? null : (
            <div className="empty">
              <EmptyArt name={chips.length || q ? 'search' : 'shop'} />
              <h2>
                {chips.length || q
                  ? t('No products found', 'कोई प्रोडक्ट नहीं मिला', '暂时没有匹配的商品')
                  : mode === 'popular'
                    ? t('No best sellers yet', 'अभी कोई बेस्टसेलर नहीं है', '暂无热销商品')
                    : mode === 'deals'
                      ? t('No offers right now', 'अभी कोई ऑफ़र नहीं है', '暂无优惠')
                      : mode !== 'following'
                        ? cat
                          ? t(`No products in ${cat.name} yet`, `${cat.name} में अभी कोई प्रोडक्ट नहीं है`, `${cat.name} 暂无商品`)
                          : t('No products yet', 'अभी कोई प्रोडक्ट नहीं है', '暂无商品')
                  : follows === 0
                    ? t('You aren’t following any stores yet', 'आप अभी किसी स्टोर को फ़ॉलो नहीं करते', '你还没有关注任何店铺')
                    : t('No products from stores you follow', 'आपके फ़ॉलो किए स्टोर में कोई प्रोडक्ट नहीं', '你关注的店铺暂无商品')}
              </h2>
              <p>
                {chips.length
                  ? t('Try removing a filter or two, or widen the price range.', 'कुछ फ़िल्टर हटाएँ या कीमत का दायरा बढ़ाएँ।', '请尝试减少筛选条件或扩大价格范围。')
                  : q
                    ? t(`We couldn’t find anything for “${q}”. Check the spelling or try a broader term.`, `“${q}” के लिए कुछ नहीं मिला। वर्तनी जाँचें या कोई और शब्द खोजें।`, `未找到与“${q}”相关的商品。请检查拼写或换个关键词。`)
                    : mode === 'following'
                      ? follows === 0
                        ? t('Follow a store from its page and its products will show up here.', 'किसी स्टोर को उसके पेज से फ़ॉलो करें, उसके प्रोडक्ट यहाँ दिखेंगे।', '在店铺页关注后，其商品会显示在这里。')
                        : t('New products will show up here as soon as those stores publish them.', 'वे स्टोर जैसे ही नए प्रोडक्ट डालेंगे, वे यहाँ दिखेंगे।', '这些店铺发布新商品后会显示在这里。')
                      : mode === 'popular'
                        ? t('Products show up here once buyers start ordering them.', 'खरीदार ऑर्डर करने लगेंगे तो प्रोडक्ट यहाँ दिखेंगे।', '买家下单后，商品会显示在这里。')
                        : mode === 'deals'
                          ? t('Products with a discount of 10% or more show up here.', '10% या ज़्यादा छूट वाले प्रोडक्ट यहाँ दिखेंगे।', '优惠 10% 以上的商品会显示在这里。')
                          : canSell
                            ? t('Your store is open: publish a product and it will show here.', 'आपका स्टोर खुला है: प्रोडक्ट प्रकाशित करें, वह यहाँ दिखेगा।', '您的店铺已开通，发布商品后会显示在这里。')
                            : t('Products will show here as soon as sellers publish them.', 'विक्रेताओं के प्रोडक्ट आते ही यहाँ दिखेंगे।', '卖家发布商品后会显示在这里。')}
              </p>
              <div className="empty__actions">
                {chips.length ? (
                  <button type="button" className="btn btn--ink" onClick={clearAll}>
                    {t('Clear all filters', 'सभी फ़िल्टर हटाएँ', '清除所有筛选条件')}
                  </button>
                ) : null}
                {mode === 'following' ? (
                  <Link to="/categories" className={`btn ${chips.length ? 'btn--ghost' : 'btn--ink'}`}>
                    {t('All categories', 'सभी श्रेणियाँ', '全部类别')}
                  </Link>
                ) : (
                  <Link to={canSell ? '/sell/products/new' : '/sell'} className="btn btn--ghost">
                    {canSell ? t('Publish a product', 'प्रोडक्ट प्रकाशित करें', '发布商品') : t('Start selling', 'बेचना शुरू करें', '开始销售')}
                  </Link>
                )}
              </div>
              {categories.some((c) => c.id !== catId) && <div className="empty__try">
                <span className="eyebrow">{t('Browse other categories', 'अन्य श्रेणियाँ', '其他类别')}</span>
                <div>
                  {categories
                    .filter((c) => c.id !== catId)
                    .map((c) => (
                      <Link key={c.id} to={`/c/${c.id}`} className="empty__link">
                        {localizedCategory(c.id).name}
                      </Link>
                    ))}
                </div>
              </div>}
            </div>
          )}

          {!error && data?.similar ? (
            <section className={`lsimilar${loading ? ' is-loading' : ''}`} aria-busy={loading}>
              <h2>{data.similar.kind === 'similar' ? t('Similar products', 'मिलते-जुलते प्रोडक्ट', '相似商品') : t('You may like', 'शायद आपको पसंद आए', '你可能喜欢')}</h2>
              <div className="pgrid__inner">
                {data.similar.items.map((h) => (
                  <ProductCard key={h.product.id} product={h.product} variantIndex={h.vi} />
                ))}
              </div>
            </section>
          ) : null}

          {data && data.pages > 1 ? (
            <nav className="pager" aria-label={t('Pages', 'पेज', '分页')}>
              <span className="pager__info">
                {t(`Page ${data.page} of ${data.pages}`, `पेज ${data.page} / ${data.pages}`, `第 ${data.page} 页，共 ${data.pages} 页`)}
              </span>
              <div className="pager__nums">
                <button type="button" className="pager__step" disabled={data.page <= 1} onClick={() => goPage(data.page - 1)}>
                  <Icon name="chevronLeft" size={16} /> <span>{t('Previous', 'पिछला', '上一页')}</span>
                </button>
                {pageList(data.page, data.pages).map((n, i) =>
                  n === 'gap' ? (
                    <span key={`g${i}`} className="pager__gap">
                      …
                    </span>
                  ) : (
                    <button key={n} type="button" className={`pager__num${n === data.page ? ' is-on' : ''}`} aria-current={n === data.page ? 'page' : undefined} onClick={() => goPage(n)}>
                      {n}
                    </button>
                  ),
                )}
                <button type="button" className="pager__step" disabled={data.page >= data.pages} onClick={() => goPage(data.page + 1)}>
                  <span>{t('Next', 'अगला', '下一页')}</span> <Icon name="chevronRight" size={16} />
                </button>
              </div>
            </nav>
          ) : null}
        </div>
      </main>
  )
}
