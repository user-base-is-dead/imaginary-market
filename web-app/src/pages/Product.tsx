import Loading from '../components/Loading'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { ApiError, getProduct, getReviews, postReview } from '../api'
import type { BuyMode, Product, ProductDetail, Review, Variant } from '../api/types'
import { choiceKeys } from '../lib/choiceKeys'
import { RetryButton } from '../components/Connection'
import { useReconnects } from '../lib/connection'
import { usePoll } from '../lib/usePoll'
import { useLocale } from '../state/locale'
import { offPct, ratingClass } from '../lib/format'
import { useTitle } from '../lib/useTitle'
import Icon, { type IconName } from '../components/Icon'
import ProductCard, { deliveryText } from '../components/ProductCard'
import Gallery from '../components/Gallery'
import { Face } from '../components/Photo'
import { etaName, readEta } from '../lib/eta'
import { AdminProductActions } from '../components/AdminTools'
import { BadgeList } from '../components/StoreBadges'
import Rail from '../components/Rail'
import { useStore } from '../state/store'
import Quantity, { MAX_QTY } from '../components/Quantity'
import { checkoutPath } from './Checkout'
import { costOf, refreshMarket, useBuyMode, useBuyWays, useMarket } from '../components/BuyMode'
import { BesideBack } from '../components/Back'
import NotFound from './NotFound'
import './Product.css'

const LOW_STOCK = 10

function ReviewCard({ r }: { r: Review }) {
  const { t, date } = useLocale()
  return (
    <article className="review">
      <div className="review__top">
        <span className={ratingClass(r.rating)}>
          {r.rating}
          <Icon name="star" />
        </span>
        <h3>{r.title}</h3>
      </div>
      {r.body ? <p className="review__body">{r.body}</p> : null}
      <div className="review__meta">
        <b>{r.author}</b>
        <span className="review__verified">
          <Icon name="verified" size={13} /> {t('Bought here', 'यहाँ से खरीदा', '已购买')}
        </span>
        <span>{date(r.createdAt, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
      </div>
    </article>
  )
}

const REVIEWS_A_PAGE = 10

/** Ten reviews at a time, with arrows to the older and newer ones. */
function ReviewPages({ slug, first, total: known }: { slug: string; first: Review[]; total: number }) {
  const { t, language } = useLocale()
  const { toast } = useStore()
  const list = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ page: number; reviews: Review[]; total: number } | null>(null)
  const [busy, setBusy] = useState(false)
  // The first page comes with the product, so it stays as fresh as the rest of the page.
  const { page, reviews, total } = at ?? { page: 1, reviews: first, total: known }
  const pages = Math.max(1, Math.ceil(total / REVIEWS_A_PAGE))
  const go = async (next: number) => {
    if (busy) return
    setBusy(true)
    try {
      if (next <= 1) setAt(null)
      else setAt(await getReviews(slug, next))
      const box = list.current
      if (box && box.getBoundingClientRect().top < 0) box.scrollIntoView({ block: 'start', behavior: 'smooth' })
    } catch (e) {
      toast({ title: t('Couldn’t load more reviews', 'और समीक्षाएँ लोड नहीं हुईं', '无法加载更多评价'), body: (e as Error).message, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }
  const n = (x: number) => x.toLocaleString(language)
  const from = (page - 1) * REVIEWS_A_PAGE + 1
  const to = from + reviews.length - 1
  return (
    <div className="reviews__list" ref={list} aria-busy={busy}>
      {reviews.map((r) => (
        <ReviewCard key={r.id} r={r} />
      ))}
      {pages > 1 ? (
        <nav className="reviews__pages" aria-label={t('Pages of reviews', 'समीक्षाओं के पेज', '评价分页')}>
          <button type="button" className="btn btn--ghost" disabled={busy || page <= 1} aria-label={t('Newer reviews', 'नई समीक्षाएँ', '较新的评价')} onClick={() => go(page - 1)}>
            <Icon name="chevronLeft" size={20} />
          </button>
          <span className="tnum" aria-live="polite">{t(`${n(from)}–${n(to)} of ${n(total)}`, `${n(total)} में से ${n(from)}–${n(to)}`, `第 ${n(from)}–${n(to)} 条，共 ${n(total)} 条`)}</span>
          <button type="button" className="btn btn--ghost" disabled={busy || page >= pages} aria-label={t('Older reviews', 'पुरानी समीक्षाएँ', '较早的评价')} onClick={() => go(page + 1)}>
            <Icon name="chevronRight" size={20} />
          </button>
        </nav>
      ) : null}
    </div>
  )
}

function ReviewForm({ slug, mine, onSaved }: { slug: string; mine: ProductDetail['review']['mine']; onSaved: () => void }) {
  const { t } = useLocale()
  const { toast } = useStore()
  const [rating, setRating] = useState(mine?.rating ?? 0)
  const [title, setTitle] = useState(mine?.title ?? '')
  const [body, setBody] = useState(mine?.body ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!rating) return setErr(t('Pick a star rating', 'स्टार रेटिंग चुनें', '请选择星级'))
    setBusy(true)
    setErr('')
    try {
      await postReview(slug, { rating, title, body })
      toast({ title: mine ? t('Review updated', 'समीक्षा अपडेट हो गई', '评价已更新') : t('Thanks for your review', 'समीक्षा के लिए धन्यवाद', '感谢您的评价'), tone: 'success' })
      onSaved()
    } catch (x) {
      setErr((x as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="rform" onSubmit={submit}>
      <h3>{mine ? t('Edit your review', 'अपनी समीक्षा बदलें', '编辑评价') : t('Review this product', 'इस प्रोडक्ट की समीक्षा करें', '评价此商品')}</h3>
      <div className="rform__stars" role="radiogroup" aria-label={t('Your rating', 'आपकी रेटिंग', '您的评分')} onKeyDown={choiceKeys}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating === n}
            tabIndex={rating === n || (!rating && n === 1) ? 0 : -1}
            aria-label={t(`${n} star${n > 1 ? 's' : ''}`, `${n} स्टार`, `${n} 星`)}
            className={n <= rating ? 'is-on' : ''}
            onClick={() => setRating(n)}
          >
            <Icon name="star" size={22} />
          </button>
        ))}
      </div>
      <label className="field">
        <span>{t('Title', 'शीर्षक', '标题')}</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required />
      </label>
      <label className="field">
        <span>{t('What did you think? (optional)', 'आपको कैसा लगा? (वैकल्पिक)', '使用感受（选填）')}</span>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} rows={4} />
      </label>
      {err ? (
        <p className="form-error" role="alert">
          {err}
        </p>
      ) : null}
      <button type="submit" className="btn btn--primary" disabled={busy}>
        {busy ? t('Saving…', 'सहेजा जा रहा है…', '保存中…') : mine ? t('Update review', 'समीक्षा अपडेट करें', '更新评价') : t('Post review', 'समीक्षा पोस्ट करें', '发表评价')}
      </button>
    </form>
  )
}

/* --------------------------------- View --------------------------------- */

type Tab = 'about' | 'details' | 'reviews' | 'faq'

/** Questions every buyer has, answered from this listing as it is now: the chosen option and quantity, the current fees and the seller's delivery time. */
function Questions({ p, v, qty, more }: { p: Product; v: Variant; qty: number; more: string }) {
  const { t, money } = useLocale()
  const { ways, feeText, fees } = useBuyWays()
  const what = (p.variants.length > 1 ? v.label : p.title) + (qty > 1 ? ` × ${qty}` : '')
  const price = (mode: BuyMode) => {
    if (!fees) return ''
    const cost = costOf([v.price * qty], mode, fees)
    const [total, item, fee] = [money(cost.total), money(v.price * qty), money(cost.market + cost.escrow)]
    return t(`For ${what} you pay ${total} in total: ${item} price + ${fee} fee.`, `${what} के लिए आप कुल ${total} देते हैं: ${item} कीमत + ${fee} फ़ीस।`, `购买 ${what} 共需支付 ${total}：商品 ${item} + 手续费 ${fee}。`)
  }
  const [escrow, direct] = ways
  const asked: { q: string; a: string[] }[] = [
    { q: t('How does buying with escrow work?', 'एस्क्रो के साथ खरीदना कैसे काम करता है?', '担保购买如何运作？'), a: [price('escrow'), escrow.text, ...escrow.steps, feeText('escrow')] },
    { q: t('What changes without escrow?', 'बिना एस्क्रो के क्या बदलता है?', '不用担保有什么不同？'), a: [price('direct'), direct.text, ...direct.steps, feeText('direct')] },
    { q: t('When do I get it?', 'मुझे यह कब मिलेगा?', '什么时候能收到？'), a: [deliveryText(p, t) + '.', more, t('The delivery shows up on your order page.', 'डिलीवरी आपके ऑर्डर पेज पर दिखेगी।', '交付内容会显示在您的订单页面。')] },
  ]
  return (
    <div className="faq">
      {asked.map(({ q, a }, i) => (
        <details key={q} open={i === 0}>
          <summary>
            {q}
            <Icon name="chevronDown" size={18} />
          </summary>
          <ul>
            {a.filter(Boolean).map((x, n) => (
              <li key={n}>{x}</li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  )
}

function ProductView({ data, reload }: { data: ProductDetail; reload: () => void }) {
  const { t, category, money, language, date } = useLocale()
  const { product: p, seller, reviews, breakdown, related, review } = data
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { toast, wishlist, toggleWish, me } = useStore()

  const vParam = Number(params.get('v'))
  // By its id: the seller may add, move or remove options while this page is open.
  const [chosen, setChosen] = useState(() => (p.variants[vParam] ?? p.variants[0]).id)
  const vi = Math.max(0, p.variants.findIndex((x) => x.id === chosen))

  const [, setMode] = useBuyMode()
  const { fees } = useMarket()
  const [tab, setTab] = useState<Tab>(location.hash === '#reviews' ? 'reviews' : 'about')
  const tabs = useRef<HTMLDivElement>(null)
  const countries = useRef<HTMLDetailsElement>(null)
  const v = p.variants[vi]
  const off = offPct(v.price, v.mrp)
  const cat = category(p.category)
  const compact = (n: number) => n.toLocaleString(language, { notation: 'compact' })
  const count = p.ratingCount.toLocaleString(language)
  const reviewCount = t(`${count} ${p.ratingCount === 1 ? 'review' : 'reviews'}`, `${count} समीक्षाएँ`, `${count} 条评价`)
  const discount = (pct: number) => t(`${pct}% off`, `${pct}% छूट`, `省 ${pct}%`)
  const wished = wishlist.includes(p.id)
  const soldOut = v.stock <= 0
  const own = me?.stores?.some((s) => s.id === p.store.id) ?? me?.store?.id === p.store.id
  const store = `/store/${encodeURIComponent(p.store.slug)}`
  useTitle(p.title)

  const chooseVariant = (i: number) => {
    setChosen(p.variants[i].id)
    const next = new URLSearchParams(params)
    if (i === 0) next.delete('v')
    else next.set('v', String(i))
    setParams(next, { replace: true })
  }

  const [wanted, setQty] = useState(1)
  const qty = Math.max(1, Math.min(wanted, MAX_QTY, v.stock))
  const buy = (mode: BuyMode) => {
    if (soldOut || own) return
    setMode(mode)
    navigate(checkoutPath(v.id, qty))
  }

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      toast({ title: t('Link copied', 'लिंक कॉपी हो गया', '链接已复制'), body: t('Paste it anywhere to share this product.', 'इस प्रोडक्ट को शेयर करने के लिए लिंक पेस्ट करें।', '粘贴链接即可分享此商品。') })
    } catch {
      toast({ title: t('Couldn’t copy the link', 'लिंक कॉपी नहीं हुआ', '无法复制链接'), body: t('Your browser blocked clipboard access.', 'ब्राउज़र ने क्लिपबोर्ड इस्तेमाल करने की अनुमति नहीं दी।', '浏览器禁止访问剪贴板。'), tone: 'error' })
    }
  }

  const seeCountries = () => {
    const box = countries.current
    if (!box) return
    box.open = true
    box.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    box.querySelector('summary')?.focus({ preventScroll: true })
  }
  const show = (next: Tab) => {
    setTab(next)
    tabs.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  const maxBar = Math.max(1, ...breakdown)
  const buyLabel = own ? t('Your product', 'आपका प्रोडक्ट', '您的商品') : soldOut ? t('Sold out', 'स्टॉक ख़त्म', '已售罄') : null
  const instant = p.delivery === 'instant'
  const eta = readEta(p.eta)
  const time = eta && etaName(eta.n, eta.unit, t)
  /** what the promise is worth, in the words under it */
  const later = instant
    ? t('It is sent right after your payment is confirmed. It can sometimes take a few minutes longer.', 'भुगतान की पुष्टि होते ही भेजा जाता है। कभी-कभी कुछ मिनट ज़्यादा लग सकते हैं।', '付款确认后立即发送，偶尔可能会晚几分钟。')
    : t('Usually on time, but it can sometimes take longer.', 'आमतौर पर समय पर, लेकिन कभी-कभी देर भी हो सकती है।', '通常会准时，但偶尔可能会晚一些。')
  const where = p.region === 'Global' ? t('Works worldwide', 'दुनिया भर में उपलब्ध', '全球通用') : p.region || t('The seller hasn’t said where it works', 'विक्रेता ने नहीं बताया कि यह कहाँ चलता है', '卖家未说明适用地区')

  const ways: { mode: BuyMode; name: string; short: string; icon: IconName }[] = [
    { mode: 'escrow', name: t('Buy now with escrow', 'एस्क्रो के साथ अभी खरीदें', '担保购买'), short: t('Buy with escrow', 'एस्क्रो के साथ', '担保购买'), icon: 'shieldCheck' },
    { mode: 'direct', name: t('Buy now without escrow', 'बिना एस्क्रो के अभी खरीदें', '不用担保购买'), short: t('Buy without escrow', 'बिना एस्क्रो', '不用担保'), icon: 'boltLine' },
  ]
  const buyButtons = (short: boolean) =>
    buyLabel ? (
      <button type="button" className="btn btn--lg btn--primary buy" disabled>
        {buyLabel}
      </button>
    ) : (
      ways.map((w) => {
        const cost = fees && costOf([v.price * qty], w.mode, fees)
        return (
          <button key={w.mode} type="button" className={`btn btn--lg buy ${w.mode === 'escrow' ? 'btn--primary' : 'btn--ghost'}`} onClick={() => buy(w.mode)}>
            <Icon name={w.icon} size={22} />
            <span>
              <b>{short ? w.short : w.name}</b>
              <small className="tnum">{cost ? t(`Total ${money(cost.total)}`, `कुल ${money(cost.total)}`, `合计 ${money(cost.total)}`) : '\u00a0'}</small>
            </span>
          </button>
        )
      })
    )

  const tabList: { id: Tab; name: string; icon: IconName; hide?: boolean }[] = [
    { id: 'about', name: t('About', 'परिचय', '介绍'), icon: 'info' },
    { id: 'details', name: t('Details', 'विवरण', '详情'), icon: 'inbox', hide: !p.specs.length && !p.redeem.length && !p.platform },
    { id: 'reviews', name: t('Reviews', 'समीक्षाएँ', '评价') + (p.ratingCount ? ` (${compact(p.ratingCount)})` : ''), icon: 'star' },
    { id: 'faq', name: t('FAQ', 'सवाल-जवाब', '常见问题'), icon: 'chat' },
  ]
  const specs: [string, string][] = [...(p.platform ? [[t('Platform', 'प्लैटफ़ॉर्म', '平台'), p.platform] as [string, string]] : []), ...p.specs]

  return (
    <main id="main" className="container pdp">
      <BesideBack>
        <nav className="crumbs pdp__crumbs" aria-label={t('Breadcrumb', 'पेज का पथ', '面包屑导航')}>
          <Link to="/">{t('Home', 'होम', '首页')}</Link>
          <Icon name="chevronRight" size={13} />
          <Link to={`/c/${cat.id}`}>{cat.name}</Link>
          <Icon name="chevronRight" size={13} />
          <Link to={`/search?q=${encodeURIComponent(p.brand)}&cat=${cat.id}`}>{p.brand}</Link>
          <Icon name="chevronRight" size={13} />
          <span aria-current="page">{p.title}</span>
        </nav>
      </BesideBack>
      <AdminProductActions key={p.id} product={p} />

      <div className="pdp__top">
        <div className="pdp__photos">
          <Gallery product={p}>
            <button
              type="button"
              className={`gallery__tool${wished ? ' is-on' : ''}`}
              aria-pressed={wished}
              aria-label={wished ? t('Remove from wishlist', 'विशलिस्ट से हटाएँ', '从心愿单移除') : t('Save to wishlist', 'विशलिस्ट में जोड़ें', '加入心愿单')}
              onClick={async () => {
                const on = await toggleWish(p.id)
                if (on !== null) toast({ title: on ? t('Saved to wishlist', 'विशलिस्ट में जोड़ा गया', '已加入心愿单') : t('Removed from wishlist', 'विशलिस्ट से हटाया गया', '已从心愿单移除'), body: p.title })
              }}
            >
              <Icon name={wished ? 'heartFill' : 'heart'} size={20} />
            </button>
            <button type="button" className="gallery__tool" aria-label={t('Copy link', 'लिंक कॉपी करें', '复制链接')} onClick={share}>
              <Icon name="share" size={19} />
            </button>
          </Gallery>
        </div>

        {/* ------------------------------- Info ------------------------------- */}
        <section className="pdp__info">
          <div className="pinfo__tags">
            <Link to={`/c/${cat.id}`}>{cat.name}</Link>
            <Link to={`/search?q=${encodeURIComponent(p.brand)}&cat=${cat.id}`}>{p.brand}</Link>
          </div>
          <h1 className="pinfo__title">{p.title}</h1>
          <div className="pinfo__rating">
            {p.ratingCount ? (
              <button type="button" onClick={() => show('reviews')}>
                <Icon name="star" size={20} />
                <b>{p.rating.toFixed(1)}</b> ({reviewCount})
              </button>
            ) : (
              <button type="button" onClick={() => show('reviews')}>
                {t('No reviews yet', 'अभी कोई समीक्षा नहीं है', '暂无评价')}
              </button>
            )}
            {p.sold ? <span>{t(`${compact(p.sold)} sold`, `${compact(p.sold)} बिके`, `已售 ${compact(p.sold)} 件`)}</span> : null}
          </div>

          <div className="pinfo__price">
            <div>
            <b className="pinfo__now tnum">{money(v.price)}</b>
            {off > 0 ? (
              <>
                <s className="tnum">{money(v.mrp)}</s>
                <span className="offtag offtag--big" aria-label={discount(off)}>−{off}%</span>
              </>
            ) : null}
            <span className={'pinfo__stock' + (soldOut ? ' is-out' : v.stock <= LOW_STOCK ? ' is-low' : '')}>
              <Icon name={soldOut ? 'info' : v.stock <= LOW_STOCK ? 'fire' : 'check'} size={14} strokeWidth={2.4} />
              {soldOut ? t('Sold out', 'स्टॉक ख़त्म', '已售罄') : v.stock <= LOW_STOCK ? t(`Only ${v.stock} left`, `सिर्फ़ ${v.stock} बचे हैं`, `仅剩 ${v.stock} 件`) : t('In stock', 'स्टॉक में है', '有货')}
            </span>
            </div>
            {buyLabel ? null : <Quantity value={qty} stock={v.stock} onChange={setQty} />}
          </div>

          {p.variants.length > 1 ? (
            <div className="pinfo__block">
              <div className="pinfo__label">
                {p.variantLabel}: <b>{v.label}</b>
              </div>
              <div className="variants" role="radiogroup" aria-label={p.variantLabel} onKeyDown={choiceKeys}>
                {p.variants.map((x, i) => {
                  const o = offPct(x.price, x.mrp)
                  return (
                    <button
                      key={x.id}
                      type="button"
                      className={`variant${i === vi ? ' is-on' : ''}${x.stock <= 0 ? ' is-out' : ''}`}
                      onClick={() => chooseVariant(i)}
                      role="radio"
                      aria-checked={i === vi}
                      tabIndex={i === vi ? 0 : -1}
                    >
                      <span className="variant__label">{x.label}</span>
                      <span className="variant__price tnum">{money(x.price)}</span>
                      {x.stock <= 0 ? (
                        <span className="variant__off variant__off--none">{t('Sold out', 'स्टॉक ख़त्म', '已售罄')}</span>
                      ) : o > 0 ? (
                        <span className="variant__off">{discount(o)}</span>
                      ) : null}
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}

          <div className="pdp__cta">{buyButtons(false)}</div>
          {own ? (
            <p className="pdp__own">
              <Link to={`/sell/products/${p.id}?store=${p.store.id}`}>{t('Edit this product', 'प्रोडक्ट बदलें', '编辑此商品')}</Link>
            </p>
          ) : buyLabel ? null : (
            <p className="pdp__risk">
              {t('Without escrow the seller is paid straight away, and we can’t get your money back.', 'बिना एस्क्रो के विक्रेता को तुरंत पैसा मिल जाता है और हम उसे वापस नहीं ला सकते।', '不用担保时卖家会立即收款，我们无法追回款项。')}{' '}
              <button type="button" onClick={() => show('faq')}>
                {t('How it works', 'यह कैसे काम करता है', '了解详情')}
              </button>
            </p>
          )}

          <details className="panel country" ref={countries}>
            <summary>
              <Icon name="globe" size={26} />
              <span>
                <b>{t('Country availability', 'किन देशों में चलता है', '适用国家/地区')}</b>
                <small>{where}</small>
              </span>
              <Icon name="chevronDown" size={20} className="country__chev" />
            </summary>
            <div className="country__all">
              {p.region ? <p>{where}</p> : null}
              <small>{t('As listed by the seller. Check that it works in your country before you buy.', 'यह जानकारी विक्रेता ने दी है। खरीदने से पहले देख लें कि यह आपके देश में चलता है।', '信息由卖家提供，购买前请确认在您所在的国家/地区可用。')}</small>
            </div>
          </details>

          <div className="pdp__tiles">
            <div className="panel tile">
              <Icon name={instant ? 'boltLine' : 'clock'} size={26} />
              <span>
                <b>{instant ? t('Instant delivery', 'तुरंत डिलीवरी', '即时发货') : t('Delivery', 'डिलीवरी', '发货')}</b>
                <small>{instant ? t('Right after payment', 'भुगतान के तुरंत बाद', '付款后立即') : time ? t(`Within ${time}`, `${time} के अंदर`, `${time}内`) : t('By the seller', 'विक्रेता द्वारा', '由卖家发货')}</small>
              </span>
            </div>
            <button
              type="button"
              className="panel tile"
              onClick={() => toast({ title: t('Chat with seller is coming soon', 'विक्रेता से चैट जल्द आ रही है', '与卖家聊天即将推出'), body: t('Until then, Support can help you with this product.', 'तब तक सपोर्ट इस प्रोडक्ट में आपकी मदद कर सकता है।', '在此之前，客服可以协助您。') })}
            >
              <Icon name="chat" size={26} />
              <span>
                <b>{t('Chat with seller', 'विक्रेता से चैट', '与卖家聊天')}</b>
                <small>{t('Coming soon', 'जल्द आ रहा है', '即将推出')}</small>
              </span>
            </button>
          </div>
        </section>

        {/* ------------------------------- Side ------------------------------- */}
        <aside className="pdp__side">
          <section className="panel sidebox">
            <h2>{t('Delivery & access', 'डिलीवरी और उपयोग', '发货与使用')}</h2>
            <div className="sidebox__row">
              <Icon name={instant ? 'boltLine' : 'clock'} size={26} />
              <span>
                <b>{deliveryText(p, t)}</b>
                <small>{later}</small>
              </span>
            </div>
            <div className="sidebox__row">
              <Icon name="globe" size={26} />
              <b>{t('Region', 'क्षेत्र', '地区')}</b>
              <button type="button" className="sidebox__more" onClick={seeCountries}>
                {t('See details', 'विवरण देखें', '查看详情')}
              </button>
            </div>
          </section>
          <section className="panel sidebox">
            <small>{t('Sold by', 'विक्रेता', '卖家')}</small>
            <div className="soldby">
              <Link to={store} className="soldby__face" aria-hidden="true" tabIndex={-1}>
                <Face src={seller.logo}>
                  <Icon name="store" size={24} />
                </Face>
              </Link>
              <div className="soldby__who">
                <span>
                  <Link to={store}>{p.store.name}</Link>
                  <BadgeList store={p.store} />
                </span>
                <small>{t(`Member since ${date(seller.since, { month: 'short', year: 'numeric' })}`, `${date(seller.since, { month: 'short', year: 'numeric' })} से सदस्य`, `${date(seller.since, { month: 'short', year: 'numeric' })}入驻`)}</small>
              </div>
              <Link to={store} className="btn btn--ghost btn--sm">
                {t('View store', 'स्टोर देखें', '查看店铺')} <Icon name="arrowRight" size={16} />
              </Link>
            </div>
          </section>
        </aside>
      </div>

      {/* ------------------------------ Details ------------------------------ */}
      <div className="pdp__more" ref={tabs}>
        <div className="panel ptabs no-scrollbar" role="tablist" aria-label={t('About this product', 'इस प्रोडक्ट के बारे में', '商品详情')} onKeyDown={choiceKeys}>
          {tabList
            .filter((x) => !x.hide)
            .map((x) => (
              <button key={x.id} type="button" role="tab" id={'tab-' + x.id} aria-selected={tab === x.id} aria-controls="tab-panel" tabIndex={tab === x.id ? 0 : -1} onClick={() => setTab(x.id)}>
                <Icon name={x.icon} size={19} />
                {x.name}
              </button>
            ))}
        </div>
        <section className="panel ppanel" id="tab-panel" role="tabpanel" aria-labelledby={'tab-' + tab} key={tab}>
          {tab === 'about' ? (
            <>
              {p.highlights.length ? (
                <ul className="hl">
                  {p.highlights.map((h) => (
                    <li key={h}>
                      <Icon name="check" size={16} strokeWidth={2.2} /> {h}
                    </li>
                  ))}
                </ul>
              ) : null}
              {p.description ? <p className="pdesc__text">{p.description}</p> : null}
              {!p.highlights.length && !p.description ? <p className="muted">{t('The seller hasn’t written anything yet.', 'विक्रेता ने अभी कुछ नहीं लिखा है।', '卖家还没有填写介绍。')}</p> : null}
            </>
          ) : tab === 'details' ? (
            <div className="pdp__details">
              {specs.length ? (
                <div className="specs">
                  <h2 className="ppanel__title">{t('Specifications', 'विशेषताएँ', '规格参数')}</h2>
                  <dl>
                    {specs.map(([k, val], i) => (
                      <div key={i}>
                        <dt>{k}</dt>
                        <dd>{val}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ) : null}
              {p.redeem.length ? (
                <div className="redeem">
                  <h2 className="ppanel__title">{t('How to redeem', 'रिडीम कैसे करें', '兑换方法')}</h2>
                  <ol>
                    {p.redeem.map((s, i) => (
                      <li key={i}>
                        <span className="redeem__n">{i + 1}</span>
                        <p>{s}</p>
                      </li>
                    ))}
                  </ol>
                </div>
              ) : null}
            </div>
          ) : tab === 'faq' ? (
            <Questions p={p} v={v} qty={qty} more={later} />
          ) : (
            <div className="reviews__grid">
              <div className="reviews__summary">
                {p.ratingCount ? (
                  <>
                    <div className="reviews__avg">
                      <b>{p.rating.toFixed(1)}</b>
                      <Icon name="star" size={22} />
                    </div>
                    <p>{reviewCount}</p>
                    <ul className="hist">
                      {breakdown.map((c, i) => {
                        const stars = 5 - i
                        return (
                          <li key={stars}>
                            <span className="hist__k">
                              {stars}
                              <Icon name="star" size={10} />
                            </span>
                            <span className="hist__bar">
                              <span className={`hist__fill hist__fill--${stars}`} style={{ width: `${(c / maxBar) * 100}%` }} />
                            </span>
                            <span className="hist__n tnum">{compact(c)}</span>
                          </li>
                        )
                      })}
                    </ul>
                  </>
                ) : (
                  <p>{t('No reviews yet. Only buyers whose order was delivered can review.', 'अभी कोई समीक्षा नहीं है। डिलीवरी के बाद ही खरीदार समीक्षा दे सकते हैं।', '暂无评价。仅限已收货的买家发表评价。')}</p>
                )}
                {review.canReview ? (
                  <ReviewForm slug={p.slug} mine={review.mine} onSaved={reload} />
                ) : !me?.user ? (
                  <p>
                    <Link to={`/login?next=${encodeURIComponent(location.pathname)}`}>{t('Sign in', 'साइन इन करें', '登录')}</Link>
                    {t(' to review something you bought.', ' और अपनी खरीदारी की समीक्षा करें।', '后即可评价您购买的商品。')}
                  </p>
                ) : null}
              </div>
              <ReviewPages slug={p.slug} first={reviews} total={p.ratingCount} />
            </div>
          )}
        </section>
      </div>

      {related.length ? (
        <Rail title={t('Similar products', 'मिलते-जुलते प्रोडक्ट', '相似商品')} sub={t(`More from ${p.brand} and ${cat.name}`, `${p.brand} और ${cat.name} के और प्रोडक्ट`, `更多 ${p.brand} 和${cat.name}商品`)} to={`/c/${cat.id}`}>
          {related.map((x) => (
            <ProductCard key={x.id} product={x} />
          ))}
        </Rail>
      ) : null}

      <div className="pdp__bar">{buyButtons(true)}</div>
    </main>
  )
}

export default function ProductPage() {
  const { slug = '' } = useParams()
  return <ProductLoader key={slug} slug={slug} />
}

function ProductLoader({ slug }: { slug: string }) {
  const { t } = useLocale()
  const reconnects = useReconnects()
  const [data, setData] = useState<ProductDetail | null | undefined>(undefined)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)

  useEffect(() => {
    const ctrl = new AbortController()
    setError('')
    getProduct(slug, ctrl.signal)
      .then(setData)
      .catch((e: Error) => {
        if (e.name === 'AbortError') return
        if (e instanceof ApiError && e.status === 404) setData(null)
        else setError(e.message)
      })
    return () => ctrl.abort()
  }, [slug, version, reconnects])

  // While the page is open, a new price, stock, delivery time or fee shows by itself.
  usePoll(() => {
    void refreshMarket()
    getProduct(slug).then(setData, (e: Error) => {
      if (e instanceof ApiError && e.status === 404) setData(null)
    })
  }, Boolean(data))

  if (error && !data)
    return (
      <main id="main" className="container pdp">
        <section className="panel ppanel" role="alert">
          <h1 className="ppanel__title">{t('Couldn’t load this product', 'प्रोडक्ट लोड नहीं हुआ', '无法加载此商品')}</h1>
          <p>{error}</p>
          <RetryButton />
        </section>
      </main>
    )
  if (data === undefined) return (
      <main id="main" className="container pdp">
        <Loading />
      </main>
    )
  if (data === null) return <NotFound />
  return <ProductView data={data} reload={() => setVersion((n) => n + 1)} />
}
