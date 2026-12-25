import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { ApiError, getProduct, postReview } from '../api'
import type { Product, ProductDetail, Review } from '../api/types'
import { choiceKeys } from '../lib/choiceKeys'
import { RetryButton } from '../components/Connection'
import { useReconnects } from '../lib/connection'
import { validPlayerId } from '../lib/playerId'
import { useLocale } from '../state/locale'
import { offPct, ratingClass } from '../lib/format'
import { useTitle } from '../lib/useTitle'
import Icon, { type IconName } from '../components/Icon'
import ProductCard, { deliveryText } from '../components/ProductCard'
import ProductImage, { stageTint } from '../components/ProductImage'
import { AdminProductActions } from '../components/AdminTools'
import { BadgeList } from '../components/StoreBadges'
import Rail from '../components/Rail'
import Select from '../components/Select'
import { useStore } from '../state/store'
import BuyModeChoice, { useBuyMode } from '../components/BuyMode'
import { BesideBack } from '../components/Back'
import NotFound from './NotFound'
import './Product.css'

const LOW_STOCK = 10

function facts(p: Product, stock: number, t: ReturnType<typeof useLocale>['t']): { icon: IconName; title: string; body: string }[] {
  const out: { icon: IconName; title: string; body: string }[] = [
    p.delivery === 'instant'
      ? { icon: 'bolt', title: deliveryText(p, t), body: t('The seller’s delivery shows up on your order page', 'डिलीवरी आपके ऑर्डर पेज पर दिखेगी', '您可在订单页面查看卖家交付的商品') }
      : { icon: 'clock', title: deliveryText(p, t), body: t('The seller hands it over through your order page', 'विक्रेता आपके ऑर्डर पेज पर डिलीवरी करेगा', '卖家将在订单页面交付商品') },
    p.region === 'Global'
      ? { icon: 'globe', title: t('Works worldwide', 'दुनिया भर में उपलब्ध', '全球通用'), body: t('The seller lists no region lock', 'विक्रेता के अनुसार क्षेत्र की कोई पाबंदी नहीं है', '卖家注明无地区限制') }
      : { icon: 'globe', title: `${t('Region', 'क्षेत्र', '地区')} · ${p.region}`, body: t('Check that it matches your account', 'अपने खाते के क्षेत्र से मिलान करें', '请确认与您的账户地区一致') },
  ]
  if (p.platform) out.push({ icon: 'monitor', title: p.platform, body: t('Platform', 'प्लैटफ़ॉर्म', '平台') })
  if (stock <= 0) out.push({ icon: 'info', title: t('Sold out', 'स्टॉक ख़त्म', '已售罄'), body: t('This option is out of stock right now', 'यह विकल्प अभी उपलब्ध नहीं है', '此选项暂时缺货') })
  else if (stock <= LOW_STOCK) out.push({ icon: 'fire', title: t(`Only ${stock} left`, `सिर्फ़ ${stock} बचे हैं`, `仅剩 ${stock} 件`), body: t('As listed by the seller', 'विक्रेता के अनुसार', '库存由卖家提供') })
  return out
}

function Fact({ icon, title, body }: { icon: IconName; title: string; body: string }) {
  return (
    <li className="fact">
      <span className="fact__icon">
        <Icon name={icon} size={18} />
      </span>
      <span>
        <b>{title}</b>
        <small>{body}</small>
      </span>
    </li>
  )
}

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

function Panel({ title, children, className = '', id }: { title: string; children: ReactNode; className?: string; id?: string }) {
  return (
    <section className={`panel ppanel ${className}`} id={id}>
      <h2 className="ppanel__title">{title}</h2>
      {children}
    </section>
  )
}

/* --------------------------------- View --------------------------------- */

function ProductView({ data, reload }: { data: ProductDetail; reload: () => void }) {
  const { t, category, money, language } = useLocale()
  const { product: p, reviews, breakdown, related, review } = data
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { addToCart, toast, wishlist, toggleWish, me } = useStore()

  const vParam = Number(params.get('v'))
  const [vi, setVi] = useState(Number.isInteger(vParam) && vParam >= 0 && vParam < p.variants.length ? vParam : 0)
  const [pid, setPid] = useState('')
  const [server, setServer] = useState(p.playerId?.servers?.[0] ?? '')
  const [pidBad, setPidBad] = useState(false)
  const pidRef = useRef<HTMLInputElement>(null)

  const [mode, setMode] = useBuyMode()
  const v = p.variants[vi]
  const off = offPct(v.price, v.mrp)
  const cat = category(p.category)
  const compact = (n: number) => n.toLocaleString(language, { notation: 'compact' })
  const count = p.ratingCount.toLocaleString(language)
  const reviewCount = t(`${count} ${p.ratingCount === 1 ? 'review' : 'reviews'}`, `${count} समीक्षाएँ`, `${count} 条评价`)
  const discount = (pct: number) => t(`${pct}% off`, `${pct}% छूट`, `省 ${pct}%`)
  const addLabel = t('Add to cart', 'कार्ट में डालें', '加入购物车')
  const buyNow = t('Buy now', 'अभी खरीदें', '立即购买')
  const serverLabel = t('Server', 'सर्वर', '服务器')
  const wished = wishlist.includes(p.id)
  const isEmail = Boolean(p.playerId?.label.toLowerCase().includes('email'))
  const soldOut = v.stock <= 0
  const own = me?.stores?.some((s) => s.id === p.store.id) ?? me?.store?.id === p.store.id
  useTitle(p.title)

  const chooseVariant = (i: number) => {
    setVi(i)
    const next = new URLSearchParams(params)
    if (i === 0) next.delete('v')
    else next.set('v', String(i))
    setParams(next, { replace: true })
  }

  const add = (go: boolean) => {
    if (soldOut || own) return
    if (p.playerId && !validPlayerId(pid, isEmail)) {
      setPidBad(true)
      pidRef.current?.focus()
      pidRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      return
    }
    const playerId = p.playerId ? (server ? `${pid.trim()} · ${server}` : pid.trim()) : ''
    addToCart({ variantId: v.id, playerId })
    if (go) navigate('/cart')
    else toast({ title: t('Added to cart', 'कार्ट में जोड़ा गया', '已加入购物车'), body: `${p.title} · ${v.label}`, tone: 'success' })
  }

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      toast({ title: t('Link copied', 'लिंक कॉपी हो गया', '链接已复制'), body: t('Paste it anywhere to share this product.', 'इस प्रोडक्ट को शेयर करने के लिए लिंक पेस्ट करें।', '粘贴链接即可分享此商品。') })
    } catch {
      toast({ title: t('Couldn’t copy the link', 'लिंक कॉपी नहीं हुआ', '无法复制链接'), body: t('Your browser blocked clipboard access.', 'ब्राउज़र ने क्लिपबोर्ड इस्तेमाल करने की अनुमति नहीं दी।', '浏览器禁止访问剪贴板。'), tone: 'error' })
    }
  }

  const maxBar = Math.max(1, ...breakdown)
  const buyLabel = own ? t('Your product', 'आपका प्रोडक्ट', '您的商品') : soldOut ? t('Sold out', 'स्टॉक ख़त्म', '已售罄') : null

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
        {/* ------------------------------ Gallery ------------------------------ */}
        <div className="pdp__left">
          <div className="gallery panel">
            <div className="gallery__stage" style={stageTint(p.category)}>
              <ProductImage image={p.image} category={p.category} size="lg" />
              <div className="gallery__tools">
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
                  <Icon name={wished ? 'heartFill' : 'heart'} size={18} />
                </button>
                <button type="button" className="gallery__tool" aria-label={t('Copy link', 'लिंक कॉपी करें', '复制链接')} onClick={share}>
                  <Icon name="copy" size={17} />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* ------------------------------- Info ------------------------------- */}
        <div className="pdp__right">
          <section className="panel pinfo">
            <Link to={`/search?q=${encodeURIComponent(p.brand)}&cat=${cat.id}`} className="pinfo__brand">
              {p.brand} <Icon name="chevronRight" size={14} />
            </Link>
            <h1 className="pinfo__title">{p.title}</h1>
            <div className="pinfo__rating">
              {p.ratingCount ? (
                <>
                  <span className={ratingClass(p.rating)}>
                    {p.rating.toFixed(1)}
                    <Icon name="star" />
                  </span>
                  <a href="#reviews">{reviewCount}</a>
                </>
              ) : (
                <span>{t('No reviews yet', 'अभी कोई समीक्षा नहीं है', '暂无评价')}</span>
              )}
              {p.sold ? <span>{t(`${compact(p.sold)} sold`, `${compact(p.sold)} बिके`, `已售 ${compact(p.sold)} 件`)}</span> : null}
            </div>

            <div className="pinfo__price">
              <div className="pinfo__row">
                <b className="pinfo__now tnum">{money(v.price)}</b>
                {off > 0 ? (
                  <>
                    <s className="tnum">{money(v.mrp)}</s>
                    <span className="pinfo__off">{discount(off)}</span>
                  </>
                ) : null}
              </div>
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

            {p.playerId ? (
              <div className="pinfo__block">
                <label className="pinfo__label" htmlFor="pid">
                  {p.playerId.label}
                </label>
                <div className={`pid${pidBad ? ' is-bad' : ''}`}>
                  <input
                    id="pid"
                    ref={pidRef}
                    value={pid}
                    onChange={(e) => {
                      setPid(e.target.value)
                      setPidBad(false)
                    }}
                    inputMode={isEmail ? 'email' : 'numeric'}
                    placeholder={isEmail ? 'you@example.com' : t('e.g. 5123456789', 'जैसे 5123456789', '例如 5123456789')}
                    aria-invalid={pidBad}
                    aria-describedby="pid-hint"
                    autoComplete="off"
                  />
                  {p.playerId.servers?.length ? (
                    <Select
                      className="pid__server"
                      label={serverLabel}
                      heading={serverLabel}
                      prefix={<Icon name="globe" size={15} />}
                      value={server}
                      options={p.playerId.servers.map((s) => ({ value: s, label: s }))}
                      onChange={setServer}
                      align="end"
                      minWidth={190}
                      sheet
                    />
                  ) : null}
                </div>
                <p id="pid-hint" className={`pid__hint${pidBad ? ' is-bad' : ''}`}>
                  {pidBad ? (
                    <>
                      <Icon name="info" size={14} /> {t(`Enter a valid ${p.playerId.label} to continue.`, `आगे बढ़ने के लिए सही ${p.playerId.label} दर्ज करें।`, `请输入有效的${p.playerId.label}以继续。`)}
                    </>
                  ) : (
                    t('The seller sends it to this ID. Check it carefully. You can’t change it later.', 'विक्रेता इसी आईडी पर भेजेगा। ध्यान से जाँच लें। बाद में इसे बदल नहीं सकते।', '卖家将向此 ID 发货。请仔细核对，提交后无法修改。')
                  )}
                </p>
              </div>
            ) : null}

            {buyLabel ? null : <BuyModeChoice amounts={[v.price]} mode={mode} onChange={setMode} />}

            <div className="pdp__cta">
              <button type="button" className="btn btn--lg btn--cart" onClick={() => add(false)} disabled={Boolean(buyLabel)}>
                {buyLabel ?? addLabel}
              </button>
              <button type="button" className="btn btn--lg btn--primary" onClick={() => add(true)} disabled={Boolean(buyLabel)}>
                {buyNow}
              </button>
            </div>
            {own ? (
              <p className="pdp__own">
                <Link to={`/sell/products/${p.id}?store=${p.store.id}`}>{t('Edit this product', 'प्रोडक्ट बदलें', '编辑此商品')}</Link>
              </p>
            ) : null}

            <ul className="facts">
              {facts(p, v.stock, t).map((f) => (
                <Fact key={f.title} {...f} />
              ))}
            </ul>
          </section>

          <section className="panel ppanel sellerbox">
            <div className="sellerbox__row">
              <div className="sellerbox__main">
                <span className="eyebrow">{t('Sold by', 'विक्रेता', '卖家')}</span>
                <Link to={`/store/${encodeURIComponent(p.store.slug)}`} className="sellerbox__name">
                  {p.store.name}
                </Link>
                <BadgeList store={p.store} />
              </div>
              <Link to={`/store/${encodeURIComponent(p.store.slug)}`} className="btn btn--ghost btn--sm">
                {t('All products', 'सभी प्रोडक्ट', '全部商品')}
              </Link>
            </div>
          </section>
        </div>
      </div>

      {/* ------------------------------ Details ------------------------------ */}
      <div className="pdp__details">
        {p.highlights.length || p.description ? (
          <Panel title={t('About this product', 'इस प्रोडक्ट के बारे में', '商品详情')} className="pdesc">
            {p.highlights.length ? (
              <ul className="hl">
                {p.highlights.map((h) => (
                  <li key={h}>
                    <Icon name="check" size={15} strokeWidth={2.2} /> {h}
                  </li>
                ))}
              </ul>
            ) : null}
            {p.description ? (
              <>
                {p.highlights.length ? <h3 className="pdesc__sub">{t('Description', 'विवरण', '商品描述')}</h3> : null}
                <p className="pdesc__text">{p.description}</p>
              </>
            ) : null}
          </Panel>
        ) : null}
        {p.redeem.length ? (
          <Panel title={t('How to redeem', 'रिडीम कैसे करें', '兑换方法')} className="redeem">
            <ol>
              {p.redeem.map((s, i) => (
                <li key={i}>
                  <span className="redeem__n">{i + 1}</span>
                  <p>{s}</p>
                </li>
              ))}
            </ol>
          </Panel>
        ) : null}
        {p.specs.length ? (
          <Panel title={t('Specifications', 'विशेषताएँ', '规格参数')} className="specs">
            <dl>
              {p.specs.map(([k, val]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{val}</dd>
                </div>
              ))}
            </dl>
          </Panel>
        ) : null}
        <Panel title={t('Ratings & reviews', 'रेटिंग और समीक्षाएँ', '评分与评价')} className="reviews" id="reviews">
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
            <div className="reviews__list">
              {reviews.map((r) => (
                <ReviewCard key={r.id} r={r} />
              ))}
            </div>
          </div>
        </Panel>
      </div>

      {related.length ? (
        <Rail title={t('Similar products', 'मिलते-जुलते प्रोडक्ट', '相似商品')} sub={t(`More from ${p.brand} and ${cat.name}`, `${p.brand} और ${cat.name} के और प्रोडक्ट`, `更多 ${p.brand} 和${cat.name}商品`)} to={`/c/${cat.id}`}>
          {related.map((x) => (
            <ProductCard key={x.id} product={x} />
          ))}
        </Rail>
      ) : null}

      <div className="pdp__bar">
        <div className="pdp__bar-price">
          <b className="tnum">{money(v.price)}</b>
          {off > 0 ? <span>{discount(off)}</span> : null}
        </div>
        <button type="button" className="btn btn--cart" onClick={() => add(false)} disabled={Boolean(buyLabel)}>
          {buyLabel ?? addLabel}
        </button>
        <button type="button" className="btn btn--primary" onClick={() => add(true)} disabled={Boolean(buyLabel)}>
          {buyNow}
        </button>
      </div>
    </main>
  )
}

function ProductSkeleton() {
  return (
    <main id="main" className="container pdp" aria-busy="true">
      <div className="pdp__top">
        <div className="pdp__left">
          <div className="gallery panel">
            <div className="gallery__stage skel" />
          </div>
        </div>
        <div className="pdp__right">
          <div className="panel pinfo" style={{ display: 'grid', gap: 14 }}>
            <div className="skel" style={{ width: '30%', height: 12 }} />
            <div className="skel" style={{ width: '85%', height: 28 }} />
            <div className="skel" style={{ width: '45%', height: 16 }} />
            <div className="skel" style={{ width: '38%', height: 34, marginTop: 10 }} />
            <div className="skel" style={{ width: '100%', height: 92, marginTop: 10 }} />
          </div>
        </div>
      </div>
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
  if (data === undefined) return <ProductSkeleton />
  if (data === null) return <NotFound />
  return <ProductView data={data} reload={() => setVersion((n) => n + 1)} />
}
