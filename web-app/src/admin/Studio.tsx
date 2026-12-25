import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { getHome, suggest } from '../api'
import type { CardArea, CardFormat, Crop, Device, HomeData, HomeLayout, Product, Viewport } from '../api/types'
import Photo from '../components/Photo'
import ProductCard from '../components/ProductCard'
import { smallFirst } from '../components/ProductImage'
import Rail from '../components/Rail'
import Select from '../components/Select'
import { ShopStyles } from '../components/ShopLayout'
import { HomeCanvas } from '../pages/Home'
import './studio.css'

export const sizes = { desktop: 1440, tablet: 820, mobile: 390 }
export const labels = { desktop: 'Desktop', tablet: 'iPad', mobile: 'Mobile' }
const areas: Record<CardArea, string> = {
  newest: 'Home · Newest listings',
  popular: 'Home · Most purchased',
  deals: 'Home · Top offers',
  categories: 'Home · Category shelves',
  following: 'Home · Following',
  topups: 'Home · Game top-ups',
  category: 'Category pages',
  search: 'Search results',
  popularPage: 'Popular page',
  dealsPage: 'Deals page',
  followingPage: 'Following page',
  store: 'Store pages',
  product: 'Similar listings',
  wishlist: 'Wishlist',
}
const defaults: Crop = { focusX: 50, focusY: 50, zoom: 100 }
const sample: Product = {
  id: 'sample',
  slug: 'sample',
  title: 'Digital gift card',
  brand: 'Sample',
  category: 'gift-cards',
  image: '/sell.webp',
  variantLabel: 'Edition',
  variants: [{ id: 'example', label: 'Standard', price: 499, mrp: 599, stock: 1 }],
  rating: 4.8,
  ratingCount: 24,
  sold: 12,
  bestOff: 16,
  delivery: 'instant',
  eta: 'Instant',
  region: 'Global',
  platform: null,
  highlights: [],
  description: '',
  redeem: [],
  specs: [],
  playerId: null,
  status: 'active',
  isNew: false,
  createdAt: '',
  store: { id: 'sample', slug: 'example', name: 'Example store', verified: true, badges: [] },
}

// A same-origin blank document keeps media queries and container sizes accurate
// without launching a second shop session, requests or analytics.
function Frame({ width, children }: { width: number; children: ReactNode }) {
  const canvas = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [host, setHost] = useState<HTMLElement>()
  const [scale, resize] = useState(1)
  const [height, setHeight] = useState(510)
  useEffect(() => {
    const el = canvas.current!
    const observer = new ResizeObserver(() => {
      resize(Math.min(1, Math.max(1, el.clientWidth) / width))
      setHeight(el.clientHeight)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [width])
  useEffect(() => {
    const iframe = frame.current!
    const mount = () => {
      const doc = iframe.contentDocument
      if (!doc || doc.head.dataset.ready) return
      doc.head.dataset.ready = 'yes'
      document.head.querySelectorAll('style,link[rel=stylesheet]').forEach((node) => doc.head.append(node.cloneNode(true)))
      doc.documentElement.lang = 'en'
      setHost(doc.body)
    }
    mount()
    iframe.addEventListener('load', mount)
    return () => iframe.removeEventListener('load', mount)
  }, [])
  return (
    <div ref={canvas} className="studio-view">
      <iframe
        ref={frame}
        title="Shop layout preview"
        style={{ width, height: Math.ceil(height / scale), transform: 'scale(' + scale + ')' }}
      />
      {host && createPortal(children, host)}
    </div>
  )
}

export function Devices({ device, change }: { device: Device; change: (d: Device) => void }) {
  return (
    <div className="adm-seg" role="group" aria-label="Preview size">
      {(Object.keys(sizes) as Device[]).map((d) => (
        <button
          type="button"
          key={d}
          aria-pressed={d === device}
          className={d === device ? 'is-on' : ''}
          onClick={() => change(d)}
        >
          {labels[d]}
        </button>
      ))}
    </div>
  )
}

function PhotoSearch({ choose }: { choose: (p: Product) => void }) {
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<Product[]>()
  const [error, fail] = useState(false)
  useEffect(() => {
    const ctrl = new AbortController()
    setMatches(undefined)
    fail(false)
    if (query.trim().length < 2) return
    const timeout = setTimeout(() => {
      suggest(query.trim(), 'products', ctrl.signal)
        .then((r) => {
          if (!ctrl.signal.aborted) setMatches(r.products.filter((p) => p.image))
        })
        .catch(() => {
          if (!ctrl.signal.aborted) fail(true)
        })
    }, 240)
    return () => {
      clearTimeout(timeout)
      ctrl.abort()
    }
  }, [query])
  return (
    <div className="studio-search">
      <input
        type="search"
        value={query}
        aria-label="Find listing photo"
        placeholder="Find listing photo"
        onChange={(e) => setQuery(e.target.value)}
      />
      {query.trim().length >= 2 && (
        <div>
          {matches?.map((p) => (
            <button
              key={p.id}
              onClick={() => {
                choose(p)
                setQuery('')
              }}
            >
              <Photo sources={smallFirst(p.image!)} width={34} height={34} />
              <span>
                {p.title}
                <small>{p.store.name}</small>
              </span>
            </button>
          ))}
          {!matches?.length && <p>{error ? 'Search unavailable' : matches ? 'No matching photos' : 'Searching…'}</p>}
        </div>
      )}
    </div>
  )
}

export function Studio({
  layout,
  device,
  change,
  apply,
}: {
  layout: HomeLayout
  device: Device
  change: (d: Device) => void
  apply: (v: Viewport) => void
}) {
  const [area, pick] = useState<CardArea | 'home'>('home')
  const [data, load] = useState<HomeData | null>(null)
  const [failed, fail] = useState(false)
  const [selected, select] = useState<Product>()
  useEffect(() => {
    const ctrl = new AbortController()
    getHome(ctrl.signal)
      .then(load)
      .catch(() => {
        if (!ctrl.signal.aborted) fail(true)
      })
    return () => ctrl.abort()
  }, [])
  const prefs = layout.devices?.[device] ?? {}
  const format = area === 'home' ? undefined : prefs.cards?.[area]
  const card: CardFormat = format ?? {
    ...defaults,
    width: device === 'mobile' ? 160 : 196,
    height: device === 'mobile' ? 116 : 146,
    gap: 8,
    radius: 10,
  }
  const photo = selected && prefs.photos?.[selected.id]
  const values = { ...card, ...photo }
  const edit = (key: keyof CardFormat, value: number) => {
    if (area === 'home') return
    if (selected && ['focusX', 'focusY', 'zoom'].includes(key)) {
      const { focusX, focusY, zoom } = values
      apply({ ...prefs, photos: { ...prefs.photos, [selected.id]: { focusX, focusY, zoom, [key]: value } } })
    } else apply({ ...prefs, cards: { ...prefs.cards, [area]: { ...card, [key]: value } } })
  }
  const reset = () => {
    if (area === 'home') return
    if (selected) {
      const photos = { ...prefs.photos }
      delete photos[selected.id]
      apply({ ...prefs, photos })
    } else {
      const cards = { ...prefs.cards }
      delete cards[area]
      apply({ ...prefs, cards })
    }
  }
  const fields: [keyof CardFormat, string, number, number][] = [
    ['width', 'Card width', 136, 420],
    ['height', 'Image height', 80, 460],
    ['gap', 'Spacing', 0, 32],
    ['radius', 'Corner radius', 0, 36],
    ['focusX', 'Horizontal focus', 0, 100],
    ['focusY', 'Vertical focus', 0, 100],
    ['zoom', 'Zoom', 100, 300],
  ]
  const available =
    data &&
    (area === 'popular' ? data.popular : area === 'deals' ? data.deals : area === 'topups' ? data.topups : data.newest)
  const base = available?.length ? available : data?.newest.length ? data.newest : [sample]
  const list = selected ? [selected, ...base.filter((p) => p.id !== selected.id && p !== sample)] : base
  const cards = Array.from({ length: Math.max(8, list.length) }, (_, i) => {
    const p = list[i % list.length]
    return <ProductCard key={i} product={p} />
  })
  const rail = ['following', 'popular', 'deals', 'categories', 'product'].includes(area)
  const options = [
    { value: 'home' as const, label: 'Full home page' },
    ...Object.entries(areas).map(([value, label]) => ({ value: value as CardArea, label })),
  ]
  return (
    <section className="adm-card studio">
      <header>
        <div>
          <h2>Layout preview</h2>
          <small>
            {sizes[device]} px · {device === 'desktop' ? 'Above 1024 px' : device === 'tablet' ? '701–1024 px' : 'Up to 700 px'}
          </small>
        </div>
        <Devices device={device} change={change} />
      </header>
      <div className="studio-body">
        <div className="studio-panel">
          <Select
            label="Page or shelf"
            value={area}
            options={options}
            onChange={(v) => {
              pick(v)
              select(undefined)
            }}
          />
          {area === 'home' ? (
            <>
              <p>Pick a shelf or page above to size its cards. Arrange home sections and edit individual slides below.</p>
              <label className="le-range">
                <span>
                  Banner height{' '}
                  <b>
                    {prefs.height ??
                      (device === 'mobile' ? Math.max(200, Math.min(242, layout.bannerHeight)) : layout.bannerHeight)}{' '}
                    px
                  </b>
                </span>
                <input
                  type="range"
                  min={180}
                  max={600}
                  step={5}
                  value={
                    prefs.height ??
                    (device === 'mobile' ? Math.max(200, Math.min(242, layout.bannerHeight)) : layout.bannerHeight)
                  }
                  onChange={(e) => apply({ ...prefs, height: Number(e.target.value) })}
                />
              </label>
              <button
                className="adm-btn adm-btn--ghost"
                disabled={!prefs.height}
                onClick={() => apply({ ...prefs, height: undefined })}
              >
                Use default height
              </button>
            </>
          ) : (
            <>
              <p>
                {selected
                  ? 'Editing this photo across ' + labels[device] + ' views.'
                  : 'Size the cards, then select a photo in the preview to fine-tune its crop.'}
              </p>
              <PhotoSearch choose={select} />
              {selected && (
                <button className="studio-selection" onClick={() => select(undefined)}>
                  {selected.title} · Back to all cards
                </button>
              )}
              {(selected ? fields.slice(4) : fields).map(([key, label, min, max]) => (
                <label className="le-range" key={key}>
                  <span>
                    {label}
                    <b>
                      {values[key]}
                      {max >= 100 && ['focusX', 'focusY', 'zoom'].includes(key) ? '%' : ' px'}
                    </b>
                  </span>
                  <input
                    aria-label={label}
                    type="range"
                    min={min}
                    max={max}
                    value={values[key]}
                    onChange={(e) => edit(key, Number(e.target.value))}
                  />
                </label>
              ))}
              <button className="adm-btn adm-btn--ghost" disabled={selected ? !photo : !format} onClick={reset}>
                {selected ? 'Reset photo' : 'Reset cards'}
              </button>
              <small>
                Preview uses {list[0] === sample ? 'sample artwork' : 'catalog examples'}. Grid widths expand to fill each row.
              </small>
            </>
          )}
          {failed && <p role="alert">Unable to load live products.</p>}
        </div>
        <div className="studio-mat">
          <Frame width={sizes[device]}>
            <ShopStyles layout={layout} />
            {selected && (
              <style>{`[data-item="${selected.id}"] :is(.pcard__stage,.mini__stage){outline:3px solid #bf5021;outline-offset:1px}`}</style>
            )}
            <div
              onSubmitCapture={(e) => e.preventDefault()}
              onClickCapture={(e) => {
                const el = e.target as HTMLElement
                if (area === 'home' && el.closest('.carousel button')) return
                e.preventDefault()
                e.stopPropagation()
                const item = el.closest<HTMLElement>('[data-item]')
                if (!item) return
                const pool =
                  area === 'home' && data
                    ? [
                        ...data.newest,
                        ...data.popular,
                        ...data.deals,
                        ...data.following,
                        ...data.topups,
                        ...Object.values(data.categories).flat(),
                      ]
                    : list
                const match = pool.find((p) => p.id === item.dataset.item)
                if (area === 'home') {
                  const scope = item.closest<HTMLElement>('[data-area]')?.dataset.area as CardArea
                  if (scope && scope in areas) pick(scope)
                }
                if (match?.image && match !== sample) select(match)
                el.ownerDocument.documentElement.scrollTop = 0
              }}
            >
              {area === 'home' ? (
                <HomeCanvas data={data} layout={layout} />
              ) : (
                <main className="home container" data-area={area}>
                  {area === 'topups' ? (
                    <HomeCanvas
                      data={data ? { ...data, newest: list, topups: list } : null}
                      layout={{ ...layout, sections: [{ id: 'topups', title: '', visible: true }] }}
                    />
                  ) : rail ? (
                    <Rail title={areas[area]} to="/">
                      {cards}
                    </Rail>
                  ) : (
                    <section className="pgrid">
                      <div className="pgrid__inner">{cards}</div>
                    </section>
                  )}
                </main>
              )}
            </div>
          </Frame>
        </div>
      </div>
    </section>
  )
}
