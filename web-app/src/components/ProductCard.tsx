import { Link } from 'react-router'
import type { Product } from '../api/types'
import { useLocale } from '../state/locale'
import { offPct, ratingClass } from '../lib/format'
import { etaName, readEta } from '../lib/eta'
import { useStore } from '../state/store'
import Icon from './Icon'
import { AdminTileAction } from './AdminTools'
import StoreBadges from './StoreBadges'
import ProductImage, { stageTint } from './ProductImage'
import './ProductCard.css'

export function deliveryText(p: Pick<Product, 'delivery' | 'eta'>, t: ReturnType<typeof useLocale>['t']) {
  const at = readEta(p.eta)
  const time = at && etaName(at.n, at.unit, t)
  if (p.delivery === 'instant') return t('Instant delivery', 'तुरंत डिलीवरी', '即时发货')
  return time ? t(`Seller delivers in ${time}`, `विक्रेता ${time} में डिलीवर करता है`, `卖家 ${time}内发货`) : t('Seller delivers', 'विक्रेता डिलीवर करता है', '卖家发货')
}

/* The whole tile opens the product page; buying decisions happen there. */
export default function ProductCard({ product: p, variantIndex = 0 }: { product: Product; variantIndex?: number }) {
  const { t, language, moneyShort: money } = useLocale()
  const { wishlist, toggleWish, toast } = useStore()
  const v = p.variants[variantIndex] ?? p.variants[0]
  if (!v) return null
  const off = offPct(v.price, v.mrp)
  const wished = wishlist.includes(p.id)
  const soldOut = p.variants.every((x) => x.stock <= 0)
  const to = `/p/${p.slug}${variantIndex ? `?v=${variantIndex}` : ''}`
  const sub = p.variants.length > 1 ? `${p.brand} · ${v.label}` : p.brand

  return (
    <article className="pcard" data-item={p.id}>
      <Link to={to} className="pcard__link">
        <div className="pcard__stage" style={stageTint(p.category)}>
          <ProductImage image={p.image} category={p.category} seed={p.brand} />
          {soldOut ? (
            <span className="pcard__badge">{t('Sold out', 'स्टॉक ख़त्म', '已售罄')}</span>
          ) : p.isNew ? (
            <span className="pcard__badge pcard__badge--new">{t('New', 'नया', '新品')}</span>
          ) : null}
        </div>
        <div className="pcard__body">
          <div className="pcard__brand">{sub}</div>
          <h3 className="pcard__title">{p.title}</h3>
          <div className="pcard__meta">
            {p.ratingCount ? (
              <>
                <span className={ratingClass(p.rating)}>
                  {p.rating.toFixed(1)}
                  <Icon name="star" />
                </span>
                <span className="tnum pcard__count">({p.ratingCount.toLocaleString(language, { notation: 'compact' })})</span>
              </>
            ) : null}
            <span className="pcard__store">
              <span>{p.store.name}</span>
              <StoreBadges store={p.store} size={13} />
            </span>
          </div>
          <div className="pcard__stub">
            <div className="pcard__price">
              <b className="tnum">{money(v.price)}</b>
              {off > 0 ? (
                <>
                  <span className="offtag" aria-label={t(`${off}% off`, `${off}% छूट`, `省 ${off}%`)}>−{off}%</span>
                  <s className="tnum">{money(v.mrp)}</s>
                </>
              ) : null}
            </div>
            <div className="pcard__foot">
              <span className={p.delivery === 'instant' ? 'pcard__instant' : 'pcard__manual'}>
                <Icon name={p.delivery === 'instant' ? 'bolt' : 'clock'} size={12} />
                {deliveryText(p, t)}
              </span>
            </div>
          </div>
        </div>
      </Link>
      <button
        type="button"
        className={`pcard__wish${wished ? ' is-on' : ''}`}
        aria-label={wished
          ? t(`Remove ${p.title} from wishlist`, `${p.title} को विशलिस्ट से हटाएँ`, `从心愿单移除${p.title}`)
          : t(`Save ${p.title} to wishlist`, `${p.title} को विशलिस्ट में जोड़ें`, `将${p.title}加入心愿单`)}
        aria-pressed={wished}
        onClick={async () => {
          const on = await toggleWish(p.id)
          if (on !== null) toast({ title: on ? t('Saved to wishlist', 'विशलिस्ट में जोड़ा गया', '已加入心愿单') : t('Removed from wishlist', 'विशलिस्ट से हटाया गया', '已从心愿单移除'), body: p.title })
        }}
      >
        <Icon name={wished ? 'heartFill' : 'heart'} size={17} />
      </button>
      <AdminTileAction product={p} />
    </article>
  )
}
