import Notices from './Notices'
import Loading from './Loading'
import { Suspense, lazy, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { Link, matchPath, useLocation, useNavigate, useSearchParams } from 'react-router'
import { categories, getRecommended, suggest } from '../api'
import type { Product, SearchScope, StoreHit, Suggestions } from '../api/types'
import type { Section } from '../lib/sections'
import { useLocale } from '../state/locale'
import Preferences from './Preferences'
import { useStore } from '../state/store'
import { needsReply, storeChatPath } from '../lib/storeNews'
import CategoryIcon, { type RailId } from './art/CategoryIcon'
import { Logo, Mark } from './Brand'
import StoreBadges from './StoreBadges'
import Icon from './Icon'
import { openSupport } from './SupportChat'
import ModeSwitch from './ModeSwitch'
import { Face } from './Photo'
import ProductImage, { stageTint } from './ProductImage'
import { useSupportStatus, useSupportUnread } from '../lib/support'
import { useCategories } from '../lib/categories'
import AccountAvatar from './AccountAvatar'
import { useAndroidRelease } from './AppDownload'
import './Header.css'

const AppTools = lazy(() => import('./AppTools'))

const SCOPES: SearchScope[] = ['all', 'products', 'stores', 'users']
export const isScope = (v: string | null): v is SearchScope => SCOPES.includes(v as SearchScope)

/** "/search?q=…" plus the scope, left out when it's All. */
export const searchUrl = (term: string, scope: SearchScope = 'all') =>
  `/search?q=${encodeURIComponent(term)}${scope !== 'all' ? `&in=${scope}` : ''}`

export function useScopeLabels() {
  const { t } = useLocale()
  return {
    all: t('All', 'सभी', '全部'),
    products: t('Products', 'प्रोडक्ट', '商品'),
    stores: t('Stores', 'स्टोर', '店铺'),
    users: t('Users', 'यूज़र', '用户'),
  } satisfies Record<SearchScope, string>
}

const SCOPE_ICON: Record<SearchScope, 'grid' | 'tag' | 'store' | 'user'> = { all: 'grid', products: 'tag', stores: 'store', users: 'user' }

/**
 * What the search looks through. A fixed-width button with its own menu, so
 * choosing a scope never changes the width of the search box.
 */
/** `onOpen`: the suggestions under the search box make way, as both would lie in the same spot. */
function ScopeMenu({ value, onChange, onOpen }: { value: SearchScope; onChange: (s: SearchScope) => void; onOpen: () => void }) {
  const { t } = useLocale()
  const labels = useScopeLabels()
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(SCOPES.indexOf(value))
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const hints: Record<SearchScope, string> = {
    all: t('Everything', 'सब कुछ', '全部内容'),
    products: t('Products', 'प्रोडक्ट', '商品'),
    stores: t('Stores by name', 'स्टोर का नाम', '按店铺名称'),
    users: t('People by username', 'यूज़रनेम से', '按用户名'),
  }

  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])

  const pick = (s: SearchScope) => {
    setOpen(false)
    onChange(s)
  }

  return (
    <div
      className="scope"
      ref={box}
      onBlur={(e) => {
        if (!box.current?.contains(e.relatedTarget)) setOpen(false)
      }}
    >
      <button
        ref={button}
        type="button"
        className="scope__btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${t('Search in', 'इसमें खोजें', '搜索范围')}: ${labels[value]}`}
        onClick={() => {
          setHi(SCOPES.indexOf(value))
          if (!open) onOpen()
          setOpen(!open)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            if (!open) {
              setHi(SCOPES.indexOf(value))
              onOpen()
              setOpen(true)
              return
            }
            setHi((i) => (i + (e.key === 'ArrowDown' ? 1 : SCOPES.length - 1)) % SCOPES.length)
          } else if (open && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault()
            pick(SCOPES[hi])
          } else if (e.key === 'Escape') {
            setOpen(false)
          }
        }}
      >
        <span className="scope__label">{labels[value]}</span>
        <Icon name="chevronDown" size={14} className="scope__chev" />
      </button>
      {open && (
        <ul className="scope__menu" role="listbox" aria-label={t('Search in', 'इसमें खोजें', '搜索范围')} onMouseDown={(e) => e.preventDefault()}>
          {SCOPES.map((s, i) => (
            <li
              key={s}
              role="option"
              aria-selected={s === value}
              className={`scope__opt${i === hi ? ' is-hi' : ''}`}
              onMouseEnter={() => setHi(i)}
              onClick={() => pick(s)}
            >
              <span className="scope__icon">
                <Icon name={SCOPE_ICON[s]} size={16} />
              </span>
              <span className="scope__text">
                <b>{labels[s]}</b>
                <small>{hints[s]}</small>
              </span>
              {s === value && <Icon name="check" size={15} className="scope__check" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

type Recommended = Awaited<ReturnType<typeof getRecommended>>
/** Kept per person and scope, so opening the box again shows them at once while a fresh list loads. */
const recommendedSeen = new Map<string, Recommended>()
/** What was searched on this device, newest first. */
const SEARCHES = 'im.searches'
const MOST_SEARCHES = 5
function readSearches(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(SEARCHES) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, MOST_SEARCHES) : []
  } catch {
    return []
  }
}
function saveSearches(list: string[]) {
  try {
    localStorage.setItem(SEARCHES, JSON.stringify(list))
  } catch {
    /* storage blocked: nothing is remembered */
  }
}
const NO_HITS: Suggestions = { products: [], stores: [], users: [], similar: null, corrected: null }

function SearchBox() {
  const { t, category, money } = useLocale()
  const { me } = useStore()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const location = useLocation()
  const onSearch = location.pathname === '/search'
  const query = onSearch ? params.get('q') ?? '' : ''
  const urlScope = onSearch && isScope(params.get('in')) ? (params.get('in') as SearchScope) : 'all'
  const labels = useScopeLabels()
  const [scope, setScope] = useState<SearchScope>(urlScope)
  const [q, setQ] = useState(query)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [hits, setHits] = useState(NO_HITS)
  const recKey = `${me?.user?.id ?? ''}|${scope}`
  const [recommended, setRecommended] = useState<Record<string, Recommended>>({})
  const wrap = useRef<HTMLFormElement>(null)
  const input = useRef<HTMLInputElement>(null)

  const [shortHint, setShortHint] = useState(false)
  const trimmed = q.trim()
  const lower = trimmed.toLowerCase()
  const showCats = scope === 'all' || scope === 'products'
  const cats = !showCats ? [] : trimmed ? categories.filter((c) => lower.split(/\s+/).some((w) => (c.name + ' ' + category(c.id).name).toLowerCase().includes(w))).slice(0, 2) : categories
  const similar = hits.similar?.products ?? []
  const [recent, setRecent] = useState(readSearches)
  const forget = (list: string[]) => {
    saveSearches(list)
    setRecent(list)
    setActive(-1)
  }
  // recommendations only fill the place of recent searches while there are none
  const rec = recent.length ? { products: [], stores: [] } : recommended[recKey] ?? recommendedSeen.get(recKey)
  useEffect(() => {
    if (!query.trim()) return
    const next = [query.trim(), ...readSearches().filter((x) => x.toLowerCase() !== query.trim().toLowerCase())].slice(0, MOST_SEARCHES)
    saveSearches(next)
    setRecent(next)
  }, [query])
  // in the order they are shown, for the arrow keys
  const options = trimmed
    ? [
        ...hits.products.map((p) => `/p/${p.slug}`),
        ...hits.stores.map((s) => `/store/${s.slug}`),
        ...hits.users.map((u) => `/u/${u.username}`),
        ...cats.map((c) => `/c/${c.id}`),
        ...similar.map((p) => `/p/${p.slug}`),
        searchUrl(trimmed, scope),
      ]
    : [...recent.map((r) => searchUrl(r, scope)), ...(rec?.products ?? []).map((p) => `/p/${p.slug}`), ...(rec?.stores ?? []).map((s) => `/store/${s.slug}`), ...cats.map((c) => `/c/${c.id}`)]

  function dismiss() {
    setOpen(false)
    setActive(-1)
  }

  // ask the server for matches, a beat after typing stops
  useEffect(() => {
    if (!trimmed) {
      setHits(NO_HITS)
      return
    }
    const ctrl = new AbortController()
    const timer = window.setTimeout(() => {
      suggest(trimmed, scope, ctrl.signal)
        .then(setHits)
        .catch(() => undefined)
    }, 150)
    return () => {
      window.clearTimeout(timer)
      ctrl.abort()
    }
  }, [trimmed, scope])

  // what to show before anything is typed, asked for when the box is opened
  const idle = open && !trimmed && !recent.length && scope !== 'users'
  useEffect(() => {
    if (!idle) return
    let gone = false
    getRecommended(scope)
      .catch(() => recommendedSeen.get(recKey) ?? { products: [], stores: [] })
      .then((r) => {
        recommendedSeen.set(recKey, r)
        if (!gone) setRecommended((all) => ({ ...all, [recKey]: r }))
      })
    return () => {
      gone = true
    }
  }, [idle, recKey])

  useEffect(() => {
    const field = input.current!
    const resize = new ResizeObserver(([entry]) => setShortHint(entry.contentRect.width < 305))
    resize.observe(field)
    const shortcut = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== '/' || e.ctrlKey || e.altKey || e.metaKey) return
      if (document.querySelector('dialog[open]') || document.activeElement?.matches('input, textarea, select, [contenteditable]')) return
      e.preventDefault()
      field.focus()
      setOpen(true)
    }
    document.addEventListener('keydown', shortcut)
    return () => {
      resize.disconnect()
      document.removeEventListener('keydown', shortcut)
    }
  }, [])

  useEffect(() => {
    dismiss()
    setQ(query)
    if (onSearch) setScope(urlScope)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, query, urlScope])

  useEffect(() => {
    if (open && active >= 0) {
      document.getElementById(`suggest-${active}`)?.scrollIntoView({ block: 'nearest' })
    }
  }, [open, active])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const url = open && active >= 0 ? options[active] : trimmed && searchUrl(trimmed, scope)
    if (!url) {
      input.current?.focus()
      setOpen(true)
      return
    }
    dismiss()
    input.current?.blur()
    navigate(url)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setOpen(true)
      setActive((i) => (e.key === 'ArrowDown' ? Math.min(options.length - 1, i + 1) : Math.max(-1, i - 1)))
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      dismiss()
    }
  }

  // The input owns focus. Only the highlighted suggestion follows the arrow keys.
  const option = (i: number) => ({
    id: `suggest-${i}`,
    role: 'option',
    'aria-selected': i === active,
    tabIndex: -1,
    to: options[i],
    onClick: dismiss,
  })

  const placeholder = {
    all: shortHint ? t('Products, stores, users…', 'प्रोडक्ट, स्टोर, यूज़र…', '商品、店铺、用户…') : t('Search products, stores or users', 'प्रोडक्ट, स्टोर या यूज़र खोजें', '搜索商品、店铺或用户'),
    products: t('Search products', 'प्रोडक्ट खोजें', '搜索商品'),
    stores: t('Search stores by name', 'स्टोर का नाम खोजें', '按名称搜索店铺'),
    users: t('Search users by username', 'यूज़रनेम से खोजें', '按用户名搜索'),
  }[scope]

  const nStores = hits.stores.length
  const nProducts = hits.products.length
  const nothing = !nProducts && !nStores && !hits.users.length
  const nCats = nProducts + nStores + hits.users.length

  const heading = (text: string) => (
    <div className="suggest__label" role="presentation">
      {text}
    </div>
  )
  const productRow = (p: Product, i: number) => (
    <Link key={p.id} {...option(i)} className="suggest__row">
      <span className="suggest__thumb" style={stageTint(p.category)}>
        <ProductImage image={p.image} category={p.category} size="sm" seed={p.brand} />
      </span>
      <span>
        <span className="suggest__title">{p.title}</span>
        <span className="suggest__sub">
          {p.variants[0] ? `${p.store.name} · ${p.variants[0].label}` : p.store.name}
        </span>
      </span>
      <span className="suggest__price tnum">{p.variants[0] ? money(p.variants[0].price) : ''}</span>
    </Link>
  )
  const storeRow = (s: StoreHit, i: number) => (
    <Link key={s.id} {...option(i)} className="suggest__row">
      <span className="suggest__avatar">
        <Face src={s.logo}>{initialsOf(s.name)}</Face>
      </span>
      <span>
        <span className="suggest__title">
          {s.name} <StoreBadges store={s} />
        </span>
        <span className="suggest__sub">
          {t(`${s.live} ${s.live === 1 ? 'product' : 'products'}`, `${s.live} प्रोडक्ट`, `${s.live} 件商品`)}
          {s.reviews ? ` · ★ ${s.rating.toFixed(1)}` : ''}
        </span>
      </span>
      <span className="suggest__kind">{t('Store', 'स्टोर', '店铺')}</span>
    </Link>
  )

  return (
    <form
      className="search"
      role="search"
      ref={wrap}
      onSubmit={submit}
      onBlur={(event) => {
        if (!wrap.current?.contains(event.relatedTarget)) dismiss()
      }}
    >
      <ScopeMenu
        value={scope}
        onOpen={dismiss}
        onChange={(s) => {
          setScope(s)
          setActive(-1)
          input.current?.focus()
          setOpen(true)
        }}
      />
      <input
        ref={input}
        value={q}
        onChange={(e) => {
          setQ(e.target.value)
          setActive(-1)
          setOpen(true)
        }}
        onClick={() => setOpen(true)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        role="combobox"
        aria-autocomplete="list"
        aria-activedescendant={open && active >= 0 ? `suggest-${active}` : undefined}
        aria-label={placeholder}
        aria-expanded={open}
        aria-controls={open ? 'search-suggest' : undefined}
        autoComplete="off"
        spellCheck={false}
      />
      {q && (
        <button
          className="search__clear"
          type="button"
          aria-label={t('Clear search', 'खोज साफ़ करें', '清除搜索')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setQ('')
            setActive(-1)
            setOpen(true)
            input.current?.focus()
          }}
        >
          <Icon name="x" size={17} strokeWidth={2} />
        </button>
      )}
      <button className="search__go" type="submit" aria-label={t('Search', 'खोजें', '搜索')}>
        <Icon name="search" size={19} strokeWidth={2} />
      </button>

      {open ? (
        <div className="suggest" id="search-suggest" role="listbox" aria-label={t('Search suggestions', 'खोज सुझाव', '搜索建议')} onMouseDown={(e) => e.preventDefault()}>
          {!trimmed ? (
            <>
              {recent.length > 0 && (
                <div className="suggest__recent" role="presentation">
                  <div className="suggest__label">{t('Recent searches', 'हाल की खोज', '最近搜索')}</div>
                  <button type="button" onClick={() => forget([])}>
                    {t('Clear', 'हटाएँ', '清除')}
                  </button>
                  {recent.map((r, i) => (
                    <div key={r} className="suggest__past" role="presentation">
                      <Link {...option(i)}>
                        <Icon name="clock" size={17} />
                        <span>{r}</span>
                      </Link>
                      <button type="button" tabIndex={-1} aria-label={t(`Remove ${r}`, `${r} हटाएँ`, `删除${r}`)} onClick={() => forget(recent.filter((x) => x !== r))}>
                        <Icon name="x" size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {!recent.length && scope !== 'users' && (!rec || rec.products.length + rec.stores.length > 0) && heading(t('Recommended for you', 'आपके लिए सुझाव', '为你推荐'))}
              {scope !== 'users' && !rec && <Loading small />}
              {rec?.products.map((p, i) => productRow(p, recent.length + i))}
              {rec?.stores.map((s, i) => storeRow(s, recent.length + rec.products.length + i))}
              {cats.length > 0 && heading(t('Browse categories', 'श्रेणियाँ देखें', '浏览分类'))}
              {cats.length > 0 && (
                <div className="suggest__topics" role="presentation">
                  {cats.map((c, i) => (
                    <Link key={c.id} {...option(recent.length + (rec ? rec.products.length + rec.stores.length : 0) + i)} className="suggest__topic">
                      <Icon name="grid" size={16} />
                      {category(c.id).name}
                    </Link>
                  ))}
                </div>
              )}
              {(scope === 'users' || (rec && !options.length)) && (
                <div className="suggest__empty" role="status">
                  {scope === 'users'
                    ? t('Type a username to find someone.', 'किसी को खोजने के लिए यूज़रनेम लिखें।', '输入用户名来查找用户。')
                    : t('Recommendations show here once stores add products.', 'स्टोर प्रोडक्ट डालेंगे तो सुझाव यहाँ दिखेंगे।', '店铺上架商品后，这里会显示推荐。')}
                </div>
              )}
            </>
          ) : (
            <>
              {nProducts > 0 && heading(hits.corrected ? t(`Results for “${hits.corrected}”`, `“${hits.corrected}” के नतीजे`, `“${hits.corrected}”的结果`) : labels.products)}
              {hits.products.map(productRow)}
              {nStores > 0 && heading(labels.stores)}
              {hits.stores.map((s, i) => storeRow(s, nProducts + i))}
              {hits.users.length > 0 && heading(labels.users)}
              {hits.users.map((u, i) => (
                <Link key={u.username} {...option(nProducts + nStores + i)} className="suggest__row">
                  <AccountAvatar className="suggest__avatar is-user" user={u} />
                  <span>
                    <span className="suggest__title">@{u.username}</span>
                    <span className="suggest__sub">{u.store ? t(`Seller · ${u.store.name}`, `विक्रेता · ${u.store.name}`, `卖家 · ${u.store.name}`) : t('Buyer', 'खरीदार', '买家')}</span>
                  </span>
                  <span className="suggest__kind">{t('User', 'यूज़र', '用户')}</span>
                </Link>
              ))}
              {cats.map((c, i) => (
                <Link key={c.id} {...option(nCats + i)} className="suggest__cat">
                  <Icon name="grid" size={16} /> {t('All in', 'सभी देखें', '查看全部')} <b>{category(c.id).name}</b>
                </Link>
              ))}
              {nothing && hits !== NO_HITS && (
                <div className="suggest__empty" role="status">
                  {scope === 'all' ? t('No exact match.', 'हूबहू कुछ नहीं मिला।', '没有完全匹配的结果。') : t(`No ${labels[scope].toLowerCase()} match.`, 'हूबहू कुछ नहीं मिला।', '没有完全匹配的结果。')}
                </div>
              )}
              {similar.length > 0 && heading(hits.similar!.kind === 'similar' ? t('Similar products', 'मिलते-जुलते प्रोडक्ट', '相似商品') : t('You may like', 'शायद आपको पसंद आए', '你可能喜欢'))}
              {similar.map((p, i) => productRow(p, nCats + cats.length + i))}
              <Link {...option(options.length - 1)} className="suggest__all">
                <Icon name="search" size={16} /> {t('Search', 'खोजें', '搜索')} {scope !== 'all' && <b>{labels[scope]}</b>} {t('for', '', '')} “{trimmed}”
                <Icon name="arrowRight" size={16} />
              </Link>
            </>
          )}
        </div>
      ) : null}
    </form>
  )
}

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?'

/** Categories the shopper has picked, oldest first. Kept for the tab, so a reload doesn't lose them. */
const PICKED = 'im-picked-categories'
function readPicked(): string[] {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(PICKED) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}
function savePicked(ids: string[]) {
  try {
    sessionStorage.setItem(PICKED, JSON.stringify(ids))
  } catch {
    /* storage blocked: the chips just don't outlive this page */
  }
}

export function CategoryNav() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { t, category } = useLocale()
  const list = useCategories()
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState('')
  const nav = useRef<HTMLElement>(null)
  const row = useRef<HTMLDivElement>(null)
  const [overflow, setOverflow] = useState(false)
  const [picked, setPicked] = useState(readPicked)

  // Fade the right edge only while there is more to scroll to.
  useEffect(() => {
    const el = row.current
    if (!el) return
    const check = () => setOverflow(el.scrollWidth - el.scrollLeft - el.clientWidth > 4)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    el.addEventListener('scroll', check, { passive: true })
    return () => {
      ro.disconnect()
      el.removeEventListener('scroll', check)
    }
  }, [list.length, picked.length])

  // Opening a category, from anywhere, adds its chip to the right of the earlier ones.
  const current = matchPath('/c/:id', pathname)?.params.id
  useEffect(() => {
    if (!current) return
    const now = readPicked()
    const next = now.includes(current) ? now : [...now, current]
    savePicked(next)
    setPicked(next)
  }, [current])
  const chips = picked.flatMap((id) => list.find((c) => c.id === id) ?? [])
  useEffect(() => {
    row.current?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [pathname, chips.length])

  const unpick = (id: string) => {
    const next = readPicked().filter((x) => x !== id)
    savePicked(next)
    setPicked(next)
    if (id === current) navigate('/')
  }
  /** A second click on something already chosen undoes it. Ctrl/Cmd-click still opens a tab. */
  const undo = (on: boolean, action: () => void) => (e: MouseEvent) => {
    if (!on || e.ctrlKey || e.metaKey || e.shiftKey) return
    e.preventDefault()
    action()
  }

  // Close the full list on navigation, outside clicks and Escape.
  useEffect(() => {
    setOpen(false)
    setFilter('')
  }, [pathname])
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => {
      if (!nav.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  const special: { id: RailId; label: string; to: string; icon: 'store' | 'bolt' }[] = [
    { id: 'following', label: t('Following', 'फ़ॉलो किए', '关注'), to: '/following', icon: 'store' },
    { id: 'popular', label: t('Most purchased', 'सबसे ज़्यादा ख़रीदे', '热销'), to: '/popular', icon: 'bolt' },
  ]
  const androidApp = useAndroidRelease()
  const needle = filter.trim().toLowerCase()
  const shown = needle ? list.filter((c) => `${c.name} ${category(c.id).name} ${c.blurb}`.toLowerCase().includes(needle)) : list
  const allLabel = t('All categories', 'सभी श्रेणियाँ', '全部分类')

  return (
    <nav className="catnav" ref={nav} aria-label={t('Categories', 'श्रेणियाँ', '分类')}>
      <div className="container catnav__inner">
        <button type="button" className="catnav__all" aria-expanded={open} aria-controls="catmenu" onClick={() => setOpen((o) => !o)}>
          <Icon name="menu" size={17} />
          <span>{allLabel}</span>
          <Icon name="chevronDown" size={14} />
        </button>
        <div className={`catnav__row${overflow ? ' is-fading' : ''}`} ref={row}>
          {chips.map((c) => {
            const name = category(c.id).short
            const on = c.id === current
            return (
              <span key={c.id} className={`catnav__chip${on ? ' is-active' : ''}`}>
                <Link to={`/c/${c.id}`} aria-current={on ? 'page' : undefined} onClick={undo(on, () => unpick(c.id))}>
                  {name}
                </Link>
                <button type="button" aria-label={t(`Remove ${name}`, `${name} हटाएँ`, `移除 ${name}`)} onClick={() => unpick(c.id)}>
                  <Icon name="x" size={13} strokeWidth={2.2} />
                </button>
              </span>
            )
          })}
          {chips.length > 0 && <span className="catnav__sep" aria-hidden="true" />}
          {androidApp && (
            <a href={androidApp.downloadUrl} download className="catnav__link catnav__link--special catnav__app" aria-label={t('Download Android app', 'Android ऐप डाउनलोड करें', '下载 Android 应用')}>
              <Icon name="phone" size={15} /> {t('App', 'ऐप', '应用')}
            </a>
          )}
          {special.map((it) => {
            const on = !!matchPath(it.to, pathname)
            return (
              <Link
                key={it.id}
                to={it.to}
                className={`catnav__link catnav__link--special${on ? ' is-active' : ''}`}
                aria-current={on ? 'page' : undefined}
                onClick={undo(on, () => navigate('/'))}
              >
                <Icon name={it.icon} size={15} /> {it.label}
              </Link>
            )
          })}
          {list.length > chips.length && <span className="catnav__sep" aria-hidden="true" />}
          {list
            .filter((c) => !chips.includes(c))
            .map((c) => (
              <Link key={c.id} to={`/c/${c.id}`} className="catnav__link">
                {category(c.id).short}
              </Link>
            ))}
        </div>
        <SellLink className="catnav__sell" />
      </div>

      {open && (
        <div className="catmenu" id="catmenu">
          <div className="container catmenu__inner">
            <div className="catmenu__top">
              <h2>{allLabel}</h2>
              {list.length > 12 && (
                <input
                  className="catmenu__filter"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder={t('Find a category', 'श्रेणी खोजें', '查找分类')}
                  aria-label={t('Find a category', 'श्रेणी खोजें', '查找分类')}
                  autoFocus
                />
              )}
            </div>
            {shown.length ? (
              <ul className="catmenu__grid">
                {shown.map((c) => (
                  <li key={c.id}>
                    <Link
                      to={`/c/${c.id}`}
                      className={`catmenu__item${chips.includes(c) ? ' is-picked' : ''}`}
                      onClick={undo(chips.includes(c), () => unpick(c.id))}
                    >
                      <span className="catmenu__icon">
                        <CategoryIcon id={c.id as RailId} size={26} />
                      </span>
                      <span style={{ minWidth: 0 }}>
                        <b>{category(c.id).name}</b>
                        {c.blurb && <small>{category(c.id).blurb}</small>}
                      </span>
                      {chips.includes(c) && <Icon name="check" size={16} className="catmenu__check" />}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="catmenu__empty">
                {list.length ? t('No category matches.', 'कोई श्रेणी नहीं मिली।', '没有匹配的分类。') : t('No categories yet.', 'अभी कोई श्रेणी नहीं है।', '暂无分类。')}
              </p>
            )}
          </div>
        </div>
      )}
    </nav>
  )
}
/** `signingIn`: the part isn't open yet, so its tools stay away. */
/** The way to my store, or to opening one. On a phone it sits in the category bar: the header has no room for it. */
function SellLink({ className }: { className: string }) {
  const { t } = useLocale()
  const { me } = useStore()
  const waiting = needsReply(me?.stores)
  const label = me?.store ? t('My store', 'मेरा स्टोर', '我的店铺') : t('Sell', 'बेचें', '出售')
  return (
    <Link to={waiting ? storeChatPath(waiting) : '/sell'} className={className} title={label}>
      <Icon name="store" />
      <span className="sell__name">{label}</span>
      {waiting && <span className="hdr__badge hdr__badge--dot" role="img" aria-label={t('New message about your store', 'आपके स्टोर के बारे में नया संदेश', '有关店铺的新消息')}>!</span>}
    </Link>
  )
}

/** Customer support, on every page, for everybody. It opens over the page: components/SupportChat. */
export function SupportButton() {
  const { t } = useLocale()
  const unread = useSupportUnread()
  const online = Boolean(useSupportStatus()?.online)
  const title = t('Customer support', 'कस्टमर सपोर्ट', '客服')
  return (
    <button type="button" className="hdr__action hdr__action--support" aria-haspopup="dialog" aria-controls="support-panel" title={title} aria-label={title + (unread ? `, ${unread}` : '')} onClick={() => openSupport()}>
      <Icon name="headset" />
      {unread > 0 ? <span className="hdr__badge">{unread > 9 ? '9+' : unread}</span> : online && <i className="live-dot is-on" role="img" aria-label={t('Online now', 'अभी ऑनलाइन', '在线')} />}
    </button>
  )
}

export default function Header({ section = 'shop', signingIn = false }: { section?: Section; signingIn?: boolean }) {
  // Chats and Wallet have a slim header of their own: no search.
  const app = section !== 'shop'
  const { t } = useLocale()
  const { wishlist, me } = useStore()
  const androidApp = useAndroidRelease()
  const user = me?.user
  const signedInAs = user && (user.guest ? t('Your orders', 'आपके ऑर्डर', '我的订单') : user.name.trim() || `@${user.username}`)
  const accountLabel = me ? t('Sign in', 'साइन इन', '登录') : t('Account', 'खाता', '账户')
  return (
    <>
      <header className={'hdr' + (app ? ' hdr--app' : '')}>
        <div className="container hdr__inner">
          <div className="hdr__start">
            <Link to="/" className="hdr__logo" aria-label={t('Imaginary Market — home', 'Imaginary Market — होम', 'Imaginary Market — 首页')}>
              <Logo onWhite />
              <Logo className="logo--night" />
              <Mark size={32} />
            </Link>
            <ModeSwitch />
          </div>
          {!app && <SearchBox />}
          <nav className="hdr__actions" aria-label={t('Account', 'खाता', '账户')}>
            {app && !signingIn ? (
              <Suspense fallback={null}>
                <AppTools section={section} />
              </Suspense>
            ) : (
              !app && <Preferences />
            )}
            {!app && androidApp && (
              <a
                href={androidApp.downloadUrl}
                download
                className="hdr__action hdr__action--app"
                title={t(`Download Android app (v${androidApp.versionName})`, `Android ऐप डाउनलोड करें (v${androidApp.versionName})`, `下载 Android 应用 (v${androidApp.versionName})`)}
                aria-label={t('Download Android app', 'Android ऐप डाउनलोड करें', '下载 Android 应用')}
              >
                <Icon name="phone" />
                <span>{t('App', 'ऐप', '应用')}</span>
              </a>
            )}
            {!app && <SellLink className="hdr__action hdr__action--sell" />}
            {user && !user.guest && <Notices key={user.id}/>}
            {/* While the session is still being checked it says neither a name nor "Sign in". */}
            <Link to={me && !user ? '/login' : user?.guest ? '/account' : '/profile'} className="hdr__action hdr__action--me" title={signedInAs || accountLabel} aria-label={user?.guest ? signedInAs! : user ? `${t('Your profile', 'आपकी प्रोफ़ाइल', '我的资料')}, ${signedInAs}` : accountLabel}>
              <Icon name="user" />
              {(app || !user) && <span className="hdr__label">{signedInAs || accountLabel}</span>}
            </Link>
            {!app && (
              <>
                <Link to="/wishlist" className="hdr__action hdr__action--saved" title={t('Wishlist', 'पसंदीदा', '心愿单')} aria-label={`${t('Wishlist', 'पसंदीदा', '心愿单')}, ${wishlist.length}`}>
                  <Icon name="heart" />
                  {wishlist.length ? <span className="hdr__badge">{wishlist.length}</span> : null}
                </Link>
              </>
            )}
            <SupportButton />
          </nav>
        </div>
      </header>
    </>
  )
}
