import { useCallback } from 'react'
import { Link, useSearchParams } from 'react-router'
import { adminApi, categoryOf } from '../api'
import { useCategories } from '../lib/categories'
import type { Product } from '../api/types'
import StoreBadges from '../components/StoreBadges'
import Icon from '../components/Icon'
import Select from '../components/Select'
import ProductImage, { stageTint } from '../components/ProductImage'
import { ratingClass } from '../lib/format'
import { num, rupees } from '../lib/format'
import { useTitle } from '../lib/useTitle'
import { ListingDetails, useRecords } from './Insights'
import { PageHead } from './Layout'
import { useLive } from './live'
import { Chip, Empty, Failed, Filters, Loading, Search, useAction, type Tone } from './sections'
import '../components/ProductCard.css'
import './shop.css'
import { ask } from '../components/confirm'

/*
 * The shop, from inside the admin panel: the same cards shoppers see, plus what an
 * admin can do to each one. Every filter lives in the address bar, and opening a
 * listing is a dialog on this page, so coming back to Products never loses your place.
 */

const status: Record<Product['status'], [Tone, string]> = {
  active: ['good', 'Live'],
  draft: ['mute', 'Draft'],
  hidden: ['bad', 'Taken down'],
}

const SORTS = {
  new: 'Newest first',
  sold: 'Best selling',
  low: 'Price: low to high',
  high: 'Price: high to low',
} as const
type Sort = keyof typeof SORTS

const from = (p: Product) => (p.variants.length ? Math.min(...p.variants.map((v) => v.price)) : 0)
const stock = (p: Product) => p.variants.reduce((n, v) => n + v.stock, 0)

/** A string kept in the address bar, so it survives opening a listing and coming back. */
function useParam(name: string, fallback = '') {
  const [params, setParams] = useSearchParams()
  const value = params.get(name) ?? fallback
  const set = useCallback(
    (next: string) => {
      setParams(
        (old) => {
          const q = new URLSearchParams(old)
          if (next && next !== fallback) q.set(name, next)
          else q.delete(name)
          return q
        },
        { replace: true },
      )
    },
    [name, fallback, setParams],
  )
  return [value, set] as const
}

function Tile({ p, busy, onToggle }: { p: Product; busy: boolean; onToggle: () => void }) {
  const [tone, label] = status[p.status]
  const left = stock(p)
  const soldOut = p.status === 'active' && left === 0
  return (
    <article className={`pcard adm-tile is-${p.status}`}>
      <div className="pcard__link">
        <div className="pcard__stage" style={stageTint(p.category)}>
          <ProductImage image={p.image} category={p.category} />
          <span className="adm-tile__status">
            <Chip tone={tone}>{label}</Chip>
          </span>
          {soldOut && <span className="pcard__badge">Sold out</span>}
        </div>
        <div className="pcard__body">
          <div className="pcard__brand">
            {p.brand} · {categoryOf(p.category).short}
          </div>
          <h3 className="pcard__title">{p.title}</h3>
          <div className="pcard__meta">
            {p.ratingCount ? (
              <>
                <span className={ratingClass(p.rating)}>
                  {p.rating.toFixed(1)}
                  <Icon name="star" />
                </span>
                <span className="tnum pcard__count">({num(p.ratingCount)})</span>
              </>
            ) : null}
            <span className="pcard__store">
              {p.store.name}
              <StoreBadges store={p.store} size={13} />
            </span>
          </div>
          <div className="pcard__price">
            <b className="tnum">{p.variants.length ? (p.variants.length > 1 ? 'From ' : '') + rupees(from(p)) : 'Not priced'}</b>
          </div>
          <div className="adm-tile__facts">
            <span>
              <b>{num(left)}</b> in stock
            </span>
            <span>
              <b>{num(p.sold)}</b> sold
            </span>
          </div>
        </div>
      </div>
      <div className="adm-tile__actions">
        <ListingDetails p={p} />
        {p.status === 'hidden' ? (
          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" disabled={busy} onClick={onToggle}>
            Restore
          </button>
        ) : (
          <button type="button" className="adm-btn adm-btn--danger adm-btn--sm" disabled={busy} onClick={onToggle}>
            Take down
          </button>
        )}
        {p.status === 'active' && (
          <a className="adm-tile__open" href={`/p/${p.slug}`} target="_blank" rel="noreferrer" aria-label={`Open ${p.title} on the shop`} title="Open on the shop">
            <Icon name="arrowUpRight" size={16} />
          </a>
        )}
      </div>
    </article>
  )
}

export function Shop() {
  useTitle('Admin · Products')
  const categories = useCategories()
  const [category, setCategory] = useParam('category')
  const [store, setStore] = useParam('store')
  const [state, setState] = useParam('status', 'all')
  const [sort, setSort] = useParam('sort', 'new')
  const [q, setQ] = useParam('q')
  const [soldOutOnly, setSoldOut] = useParam('stock')
  const { counts } = useLive()

  const load = useCallback(
    async (offset: number) => {
      const { products, more } = await adminApi.products(offset, category, store)
      return { rows: products, more }
    },
    [category, store],
  )
  const { data, error, reload, next } = useRecords(load)
  const { busy, run } = useAction(reload)
  const products = data ?? []
  const count = (s: Product['status']) => products.filter((p) => p.status === s).length

  const needle = q.trim().toLowerCase()
  const shown = products
    .filter(
      (p) =>
        (state === 'all' || p.status === state) &&
        (!soldOutOnly || (p.status === 'active' && stock(p) === 0)) &&
        (!needle || [p.title, p.brand, p.store.name].some((f) => f.toLowerCase().includes(needle))),
    )
    .sort((a, b) => {
      const k = sort as Sort
      if (k === 'sold') return b.sold - a.sold
      if (k === 'low') return from(a) - from(b)
      if (k === 'high') return from(b) - from(a)
      return Date.parse(b.createdAt) - Date.parse(a.createdAt)
    })

  const toggle = async (p: Product) => {
    if (p.status === 'hidden') return run(p.id, () => adminApi.hide(p.id, false), `${p.title} restored as a draft`)
    if (
      await ask({
        title: `Take down “${p.title}”?`,
        body: 'The seller can’t republish it until you restore it.',
        confirm: 'Take down',
        danger: true,
      })
    )
      return run(p.id, () => adminApi.hide(p.id, true), `${p.title} taken down`)
  }

  return (
    <main className="adm-page" id="main">
      <PageHead
        title="Products"
        sub="Every product on the shop, as shoppers see it, with admin controls on each one."
        actions={
          <a className="adm-btn adm-btn--ghost" href="/" target="_blank" rel="noreferrer">
            Open the real shop
            <Icon name="arrowUpRight" size={16} />
          </a>
        }
      />

      <div className="adm-shopstats" aria-label="Shop at a glance">
        <span>
          <b>{num(counts?.listings_live ?? count('active'))}</b> live
        </span>
        <span>
          <b>{num(counts?.listings_down ?? count('hidden'))}</b> taken down
        </span>
        <span>
          <b>{num(counts?.to_deliver ?? 0)}</b> awaiting delivery
        </span>
        <span>
          <b>{num(counts?.orders_pending ?? 0)}</b> orders awaiting payment
        </span>
        <span>
          <b>{num(counts?.store_applications ?? 0)}</b> {counts?.store_applications === 1 ? 'store application' : 'store applications'}
          {counts?.store_applications ? <Link to="/admin/stores?f=applications"> Review</Link> : null}
        </span>
      </div>

      {error && <Failed error={error} retry={reload} />}
      {!data ? (
        !error && <Loading />
      ) : (
        <section className="adm-card adm-card--flush">
          <div className="adm-toolbar adm-shopbar">
            <div className="adm-chips" role="tablist" aria-label="Category">
              <button type="button" role="tab" aria-selected={!category} className={!category ? 'is-on' : ''} onClick={() => setCategory('')}>
                All
              </button>
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={category === c.id}
                  className={category === c.id ? 'is-on' : ''}
                  onClick={() => setCategory(c.id)}
                >
                  {c.short}
                </button>
              ))}
            </div>
            <Link to="/admin/categories" className="adm-shopbar__manage">
              {categories.length ? 'Manage categories' : 'No categories yet · create one'}
            </Link>
          </div>
          <div className="adm-toolbar">
            <Filters
              value={state as 'all'}
              onChange={setState}
              options={[
                ['all', 'All', products.length],
                ['active', 'Live', count('active')],
                ['draft', 'Drafts', count('draft')],
                ['hidden', 'Taken down', count('hidden')],
              ]}
            />
            <label className="adm-inline">
              <input type="checkbox" checked={!!soldOutOnly} onChange={(e) => setSoldOut(e.target.checked ? 'out' : '')} /> Sold out
            </label>
            <div className="adm-inline">
              Sort
              <Select
                className="adm-select"
                label="Sort listings"
                value={sort}
                onChange={(v) => setSort(v)}
                options={Object.entries(SORTS).map(([value, label]) => ({ value, label }))}
              />
            </div>
            {store && (
              <button type="button" className="adm-back" onClick={() => setStore('')}>
                Clear store filter
              </button>
            )}
            <Search value={q} onChange={setQ} placeholder="Search listings, brands or stores" />
          </div>

          {shown.length ? (
            <div className="adm-shopgrid">
              {shown.map((p) => (
                <Tile key={p.id} p={p} busy={busy === p.id} onToggle={() => void toggle(p)} />
              ))}
            </div>
          ) : (
            <Empty
              icon="tag"
              title={products.length ? 'No listings match' : 'No listings yet'}
              body={products.length ? 'Try another category, filter or search.' : 'Products appear here once sellers create them.'}
            />
          )}
        </section>
      )}
      {next}
    </main>
  )
}
