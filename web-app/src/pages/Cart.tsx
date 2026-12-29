import Loading from '../components/Loading'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { auth, lookupVariants, ordersApi } from '../api'
import type { LookupItem, Me } from '../api/types'
import { useLocale } from '../state/locale'
import { offPct, rupees } from '../lib/format'
import { useReconnects } from '../lib/connection'
import { useTitle } from '../lib/useTitle'
import StoreBadges from '../components/StoreBadges'
import Icon from '../components/Icon'
import { deliveryText } from '../components/ProductCard'
import ProductImage, { stageTint } from '../components/ProductImage'
import { useStore } from '../state/store'
import BuyModeChoice, { costOf, useBuyMode, useMarket } from '../components/BuyMode'
import { GuestFields, guestContact, useGuestDetails } from '../components/GuestDetails'
import WalletForm from '../components/WalletForm'
import Dashed from '../components/art/Dashed'
import './Cart.css'

function EmptyCart() {
  const { t } = useLocale()
  const { wishlist } = useStore()
  return (
    <main id="main" className="container cart">
      <section className="cart-empty panel">
        <Dashed name="bag" />
        <h1>{t('Your cart is empty', 'आपका कार्ट खाली है', '购物车为空')}</h1>
        <p>{t('Add a product to see your order total here.', 'प्रोडक्ट जोड़ें, आपके ऑर्डर की कुल रकम यहाँ दिखेगी।', '您添加的兑换码、点数和密钥会显示在这里。')}</p>
        <div className="cart-empty__actions">
          <Link to="/" className="btn btn--primary btn--lg">
            {t('Continue shopping', 'स्टोर देखें', '浏览商城')}
          </Link>
          {wishlist.length ? (
            <Link to="/wishlist" className="btn btn--ghost btn--lg">
              {t('View wishlist', 'विशलिस्ट देखें', '查看心愿单')} ({wishlist.length})
            </Link>
          ) : null}
        </div>
      </section>
    </main>
  )
}

export default function Cart() {
  const { t, money, currency, language } = useLocale()
  const { cart, addToCart, setQty, removeLine, clearCart, wishlist, toggleWish, toast, me, setMe } = useStore()
  const navigate = useNavigate()
  const [info, setInfo] = useState<Map<string, LookupItem> | null>(null)
  const [placing, setPlacing] = useState(false)
  const reconnects = useReconnects()
  const [params, setParams] = useSearchParams()
  const guest = Boolean(me?.user?.guest) || (me?.user === null && params.has('guest'))
  const [details] = useGuestDetails(Boolean(me?.user?.guest))
  const guestForm = useRef<HTMLFormElement>(null)
  /** "Continue as guest" was pressed: the form it opens is brought to them. */
  const toForm = useRef(false)
  useEffect(() => {
    if (!guest || !toForm.current) return
    toForm.current = false
    guestForm.current?.scrollIntoView({ block: 'center' })
    guestForm.current?.querySelector('input')?.focus({ preventScroll: true })
  }, [guest])
  const [error, setError] = useState('')
  const [mode, setMode] = useBuyMode()
  const [checkNote, setCheckNote] = useState('')
  const { fees, paymentMode } = useMarket()
  // The same key until the cart changes: a second press, or a try after a lost answer, gets the same order.
  const attempt = useRef({ of: '', key: undefined as string | undefined })
  const cartTitle = t('Cart', 'कार्ट', '购物车')
  const priceDetails = t('Price details', 'कीमत का विवरण', '金额明细')
  useTitle(cartTitle)

  // On a phone the total stays in sight until the button that places the order is on the screen.
  const [payButton, setPayButton] = useState<HTMLButtonElement | null>(null)
  const [paySeen, setPaySeen] = useState(true)
  useEffect(() => {
    if (!payButton) return
    const eye = new IntersectionObserver(([entry]) => setPaySeen(entry.isIntersecting || entry.boundingClientRect.top < 0))
    eye.observe(payButton)
    return () => eye.disconnect()
  }, [payButton])

  const ids = useMemo(() => [...new Set(cart.map((l) => l.variantId))].sort().join(','), [cart])
  useEffect(() => {
    if (!ids) {
      setInfo(new Map())
      return
    }
    let live = true
    lookupVariants(ids.split(','))
      .then((r) => {
        if (!live) return
        setInfo(new Map(r.items.map((it) => [it.variantId, it])))
        setError('')
      })
      .catch((e: Error) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [ids, reconnects])

  if (!cart.length) return <EmptyCart />
  if (!info)
    return (
      <main id="main" className="container cart" aria-busy="true">
        <Loading />
      </main>
    )

  const lines = cart.map((l) => ({ ...l, it: info.get(l.variantId) }))
  const ok = lines.filter((l) => l.it?.available && l.it.variant)
  const blocked = lines.some((l) => !l.it?.available || !l.it.variant || l.it.variant.stock < l.qty)
  const count = ok.reduce((n, l) => n + l.qty, 0)
  const mrp = ok.reduce((n, l) => n + l.it!.variant!.mrp * l.qty, 0)
  const total = ok.reduce((n, l) => n + l.it!.variant!.price * l.qty, 0)
  const saved = mrp - total
  const cost = fees && costOf(ok.map((l) => l.it!.variant!.price * l.qty), mode, fees)
  const due = cost?.total ?? total

  const buyAsGuest = () => {
    toForm.current = true
    setParams({ guest: '1' }, { replace: true })
  }

  /** `form`: a guest's contact and wallet, saved first. */
  const placeOrder = async (form?: HTMLFormElement) => {
    if(paymentMode==='off')return
    if (!form && me?.user && !me.user.emailVerified) {
      navigate('/verify?next=/cart')
      return
    }
    setPlacing(true)
    setError('')
    let asGuest: Me | undefined
    try {
      if (form) asGuest = await auth.guest(guestContact(form))
      const what = { lines: cart, currency, mode, checkNote: mode === 'escrow' ? checkNote.trim() : '', expect: due }
      const of = JSON.stringify(what)
      if (attempt.current.of !== of) attempt.current = { of, key: crypto.randomUUID?.() }
      const { order } = await ordersApi.place({ ...what, key: attempt.current.key })
      attempt.current = { of: '', key: undefined }
      clearCart()
      if (asGuest) setMe(asGuest)
      navigate(`/orders/${order.code}`, { replace: true })
    } catch (e) {
      setError((e as Error).message)
      if (asGuest) setMe(asGuest)
      // Someone may have bought it, or a price changed: show how things are now.
      await lookupVariants(ids.split(',')).then((r) => setInfo(new Map(r.items.map((it) => [it.variantId, it]))), () => undefined)
    } finally {
      setPlacing(false)
    }
  }

  return (
    <main id="main" className="container cart">
      <div className="cart__grid">
        <div className="cart__main">
        <section className="panel cart__list" aria-label={t('Items in your cart', 'कार्ट में मौजूद सामान', '购物车中的商品')}>
          <header className="cart__head">
            <h1>
              {cartTitle} <span className="tnum">({count})</span>
            </h1>
            <p>
              <Icon name="info" size={15} /> {t('Sellers deliver to your order page', 'डिलीवरी आपके ऑर्डर पेज पर होगी', '卖家将在订单页面交付商品')}
            </p>
          </header>
          <ul>
            {lines.map((l) => {
              const key = `${l.variantId}|${l.playerId}`
              const p = l.it?.product
              const v = l.it?.variant
              if (!p) {
                return (
                  <li key={key} className="line line--gone">
                    <div className="line__main">
                      <p className="line__title">{t('This item was removed by its seller.', 'विक्रेता ने यह आइटम हटा दिया है।', '卖家已下架此商品。')}</p>
                      <button type="button" className="line__link" onClick={() => removeLine(l.variantId, l.playerId)}>
                        {t('Remove', 'हटाएँ', '移除')}
                      </button>
                    </div>
                  </li>
                )
              }
              const off = v ? offPct(v.price, v.mrp) : 0
              const wished = wishlist.includes(p.id)
              const problem = !l.it!.available || !v
                ? t('No longer available', 'अब उपलब्ध नहीं है', '已下架')
                : v.stock <= 0
                  ? t('Sold out', 'स्टॉक ख़त्म', '已售罄')
                  : v.stock < l.qty
                    ? t(`Only ${v.stock} left — lower the quantity`, `सिर्फ़ ${v.stock} बचे हैं। मात्रा कम करें।`, `仅剩 ${v.stock} 件，请减少数量`)
                    : ''
              return (
                <li key={key} className={`line${problem ? ' line--gone' : ''}`}>
                  <Link to={`/p/${p.slug}`} aria-label={p.title} tabIndex={-1} className="line__thumb" style={stageTint(p.category)}>
                    <ProductImage image={p.image} category={p.category} seed={p.brand} />
                  </Link>
                  <div className="line__main">
                    <Link to={`/p/${p.slug}`} className="line__title">
                      {p.title}
                    </Link>
                    <p className="line__variant">
                      {v?.label ?? t('Option removed', 'विकल्प हटा दिया गया', '此选项已移除')}
                      {l.playerId ? (
                        <>
                          {' '}
                          · <span className="mono">{l.playerId}</span>
                        </>
                      ) : null}
                    </p>
                    <p className="line__seller">
                      {t('Seller', 'विक्रेता', '卖家')} · {p.store.name}
                      <StoreBadges store={p.store} size={13} />
                    </p>
                    {problem ? (
                      <p className="line__problem">
                        <Icon name="info" size={13} /> {problem}
                      </p>
                    ) : (
                      <p className={`line__eta${p.delivery === 'instant' ? ' is-instant' : ''}`}>
                        <Icon name={p.delivery === 'instant' ? 'bolt' : 'clock'} size={13} />
                        {deliveryText(p, t)}
                      </p>
                    )}
                    <div className="line__actions">
                      <div className="qty" role="group" aria-label={t('Quantity', 'मात्रा', '数量')}>
                        <button type="button" onClick={() => setQty(l.variantId, l.playerId, l.qty - 1)} disabled={l.qty <= 1} aria-label={t('Decrease quantity', 'मात्रा घटाएँ', '减少数量')}>
                          <Icon name="minus" size={14} strokeWidth={2.2} />
                        </button>
                        <span className="tnum" aria-live="polite">
                          {l.qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => setQty(l.variantId, l.playerId, l.qty + 1)}
                          disabled={l.qty >= 10 || !v || l.qty >= v.stock}
                          aria-label={t('Increase quantity', 'मात्रा बढ़ाएँ', '增加数量')}
                        >
                          <Icon name="plus" size={14} strokeWidth={2.2} />
                        </button>
                      </div>
                      {me?.user ? (
                        <button
                          type="button"
                          className="line__link"
                          onClick={async () => {
                            if (!wished && !(await toggleWish(p.id))) return
                            removeLine(l.variantId, l.playerId)
                            toast({ title: t('Moved to wishlist', 'विशलिस्ट में जोड़ा गया', '已移至心愿单'), body: p.title })
                          }}
                        >
                          {t('Save for later', 'बाद के लिए रखें', '移至心愿单')}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="line__link"
                        aria-label={t('Remove', 'हटाएँ', '移除')}
                        onClick={() => {
                          removeLine(l.variantId, l.playerId)
                          toast({
                            title: t('Removed from cart', 'कार्ट से हटाया गया', '已从购物车移除'),
                            body: p.title,
                            action: { label: t('Undo', 'वापस लाएँ', '撤销'), run: () => addToCart({ variantId: l.variantId, qty: l.qty, playerId: l.playerId }) },
                          })
                        }}
                      >
                        <Icon name="trash" size={18} className="line__bin" />
                        <span className="line__word">{t('Remove', 'हटाएँ', '移除')}</span>
                      </button>
                    </div>
                  </div>
                  {v ? (
                    <div className="line__price">
                      <b className="tnum">{money(v.price * l.qty)}</b>
                      {off > 0 ? (
                        <>
                          <s className="tnum">{money(v.mrp * l.qty)}</s>
                          <span className="offtag" aria-label={t(`${off}% off`, `${off}% छूट`, `省 ${off}%`)}>−{off}%</span>
                        </>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        </section>
          {count > 0 && (
            <section className="panel cart__mode">
              <BuyModeChoice amounts={ok.map((l) => l.it!.variant!.price * l.qty)} mode={mode} onChange={setMode} />
              {mode === 'escrow' && (
                <label className="field">
                  <span>{t('Anything we should check? (optional)', 'कुछ खास जँचवाना है? (वैकल्पिक)', '需要核对什么？（选填）')}</span>
                  <textarea
                    value={checkNote}
                    onChange={(e) => setCheckNote(e.target.value)}
                    rows={2}
                    maxLength={1000}
                    placeholder={t('e.g. the account must have its original email', 'जैसे अकाउंट के साथ असली ईमेल मिलना चाहिए', '例如账号必须附带原始邮箱')}
                  />
                  <small>{t('The seller and the escrow admin both see this.', 'यह विक्रेता और एस्क्रो एडमिन दोनों को दिखेगा।', '卖家和担保管理员都能看到。')}</small>
                </label>
              )}
            </section>
          )}
          {count > 0 && me?.user && !guest && <WalletForm buying />}
          {count > 0 && guest && (
            <form
              ref={guestForm}
              id="guest-form"
              className="panel guest"
              onSubmit={(e: FormEvent<HTMLFormElement>) => {
                e.preventDefault()
                void placeOrder(e.currentTarget)
              }}
            >
              <div>
                <h2>{t('Your details', 'आपकी जानकारी', '你的信息')}</h2>
                <p>{t('For your order and refunds only.', 'सिर्फ़ आपके ऑर्डर और रिफ़ंड के लिए।', '仅用于订单和退款。')}</p>
              </div>
              {me?.user && details === undefined ? <Loading /> : <GuestFields details={details ?? null} />}
            </form>
          )}
        </div>

        <aside className="cart__side">
          <section className="panel summary" aria-label={priceDetails}>
            <h2 className="eyebrow">{priceDetails}</h2>
            <dl>
              <div>
                <dt>
                  {t(`Price (${count.toLocaleString(language)} ${count === 1 ? 'item' : 'items'})`, `कीमत (${count.toLocaleString(language)} आइटम)`, `商品金额（${count.toLocaleString(language)} 件）`)}
                </dt>
                <dd className="tnum">{money(mrp)}</dd>
              </div>
              {saved > 0 ? (
                <div>
                  <dt>{t('Discount', 'छूट', '优惠')}</dt>
                  <dd className="tnum summary__save">− {money(saved)}</dd>
                </div>
              ) : null}
              {cost && cost.market > 0 ? (
                <div>
                  <dt>{t('Marketplace fee (your half)', 'मार्केटप्लेस फ़ीस (आपका आधा)', '平台手续费（你的一半）')}</dt>
                  <dd className="tnum">{money(cost.market)}</dd>
                </div>
              ) : null}
              {cost && cost.escrow > 0 ? (
                <div>
                  <dt>{t('Escrow fee (your half)', 'एस्क्रो फ़ीस (आपका आधा)', '担保手续费（你的一半）')}</dt>
                  <dd className="tnum">{money(cost.escrow)}</dd>
                </div>
              ) : null}
            </dl>
            <div className="summary__total">
              <span>{t('Total amount', 'कुल राशि', '合计')}</span>
              <b className="tnum">{money(due)}</b>
            </div>
            {currency !== 'INR' && count > 0 ? (
              <p className="summary__note">
                {t('Amount due in ₹', '₹ में देय राशि', '实际应付金额（₹）')} · <b className="tnum">{rupees(due)}</b>
              </p>
            ) : null}
            {error ? (
              <p className="form-error" role="alert">
                {error}
              </p>
            ) : null}
            {me?.user === null && !guest ? (
              <>
                <button ref={setPayButton} type="button" className="btn btn--primary btn--lg btn--block" onClick={buyAsGuest} disabled={blocked || !count || !fees || paymentMode==='off'}>
                  {t('Continue as guest', 'गेस्ट के रूप में जारी रखें', '以访客身份继续')}
                </button>
                <Link className="btn btn--ghost btn--lg btn--block summary__signin" to="/login?next=/cart">
                  {t('Sign in', 'साइन इन करें', '登录')}
                </Link>
              </>
            ) : (
              <button
                key="place"
                ref={setPayButton}
                type={guest ? 'submit' : 'button'}
                form={guest ? 'guest-form' : undefined}
                className="btn btn--primary btn--lg btn--block"
                onClick={guest ? undefined : () => void placeOrder()}
                disabled={!me || placing || blocked || !count || !fees || paymentMode==='off'}
              >
                {placing
                  ? t('Placing order…', 'ऑर्डर किया जा रहा है…', '正在提交订单…')
                  : me?.user && !guest && !me.user.emailVerified
                    ? t('Verify your email to check out', 'चेकआउट के लिए ईमेल सत्यापित करें', '验证邮箱后结算')
                    : `${t('Place order', 'ऑर्डर करें', '提交订单')} · ${money(due)}`}
              </button>
            )}
            {paymentMode==='off' && <p role="status" className="summary__note">USDT checkout is unavailable. Your cart is saved.</p>}
            {me?.user === null && guest && (
              <p className="summary__note">
                {t('Have an account?', 'पहले से खाता है?', '已有账号？')} <Link to="/login?next=/cart">{t('Sign in', 'साइन इन करें', '登录')}</Link>
              </p>
            )}
            {blocked ? <p className="summary__note">{t('Fix the items marked above to continue.', 'आगे बढ़ने के लिए ऊपर चिह्नित आइटम जाँचें।', '请先处理上方标记的商品。')}</p> : null}
          </section>
        </aside>
      </div>
      {!paySeen && count > 0 && (
        <div className="cart__bar">
          <div>
            <small>{t('Total amount', 'कुल राशि', '合计')}</small>
            <b className="tnum">{money(due)}</b>
          </div>
          <button type="button" className="btn btn--primary" onClick={() => payButton?.scrollIntoView({ block: 'center', behavior: 'smooth' })}>
            {t('Continue', 'आगे बढ़ें', '继续')}
          </button>
        </div>
      )}
    </main>
  )
}
