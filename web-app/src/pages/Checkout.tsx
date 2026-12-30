import Loading from '../components/Loading'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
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
import Quantity, { MAX_QTY } from '../components/Quantity'
import { GuestFields, guestContact, useGuestDetails } from '../components/GuestDetails'
import WalletForm from '../components/WalletForm'
import NotFound from './NotFound'
import './Checkout.css'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** Where Buy now goes: one option of one product, and how many of it. */
export const checkoutPath = (variantId: string, qty = 1) => `/buy/${variantId}` + (qty > 1 ? `?qty=${qty}` : '')

export default function Checkout() {
  const { variant = '' } = useParams()
  return UUID.test(variant) ? <Order key={variant} variantId={variant} /> : <NotFound />
}

function Order({ variantId }: { variantId: string }) {
  const { t, money, currency, language } = useLocale()
  const { me, setMe } = useStore()
  const navigate = useNavigate()
  /** undefined while loading, null when it is gone */
  const [item, setItem] = useState<LookupItem | null>()
  const [placing, setPlacing] = useState(false)
  const reconnects = useReconnects()
  const [params, setParams] = useSearchParams()
  const asked = Math.floor(Number(params.get('qty')))
  const qty = asked >= 1 ? Math.min(MAX_QTY, asked) : 1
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
  // The same key until something changes: a second press, or a try after a lost answer, gets the same order.
  const attempt = useRef({ of: '', key: undefined as string | undefined })
  const title = t('Checkout', 'चेकआउट', '结算')
  const priceDetails = t('Price details', 'कीमत का विवरण', '金额明细')
  useTitle(title)

  // On a phone the total stays in sight until the button that places the order is on the screen.
  const [payButton, setPayButton] = useState<HTMLButtonElement | null>(null)
  const [paySeen, setPaySeen] = useState(true)
  useEffect(() => {
    if (!payButton) return
    const eye = new IntersectionObserver(([entry]) => setPaySeen(entry.isIntersecting || entry.boundingClientRect.top < 0))
    eye.observe(payButton)
    return () => eye.disconnect()
  }, [payButton])

  useEffect(() => {
    let live = true
    lookupVariants([variantId])
      .then((r) => {
        if (!live) return
        setItem(r.items[0] ?? null)
        setError('')
      })
      .catch((e: Error) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [variantId, reconnects])

  if (item === null) return <NotFound />
  if (!item)
    return (
      <main id="main" className="container checkout" aria-busy={!error}>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : (
          <Loading />
        )}
      </main>
    )

  const p = item.product
  const v = item.variant
  const problem =
    !item.available || !v
      ? t('No longer available', 'अब उपलब्ध नहीं है', '已下架')
      : v.stock <= 0
        ? t('Sold out', 'स्टॉक ख़त्म', '已售罄')
        : v.stock < qty
          ? t(`Only ${v.stock} left. Lower the quantity.`, `सिर्फ़ ${v.stock} बचे हैं। मात्रा कम करें।`, `仅剩 ${v.stock} 件，请减少数量`)
          : ''
  const total = v ? v.price * qty : 0
  const mrp = v ? v.mrp * qty : 0
  const saved = mrp - total
  const off = v ? offPct(v.price, v.mrp) : 0
  const cost = fees && costOf([total], mode, fees)
  const due = cost?.total ?? total
  const here = checkoutPath(variantId, qty)
  const stopped = Boolean(problem) || !fees || paymentMode === 'off'

  const change = (values: Record<string, string>) =>
    setParams(
      (now) => {
        for (const [k, x] of Object.entries(values)) now.set(k, x)
        return now
      },
      { replace: true },
    )
  const buyAsGuest = () => {
    toForm.current = true
    change({ guest: '1' })
  }

  /** `form`: a guest's contact and wallet, saved first. */
  const placeOrder = async (form?: HTMLFormElement) => {
    if (stopped) return
    if (!form && me?.user && !me.user.emailVerified) {
      navigate('/verify?next=' + encodeURIComponent(here))
      return
    }
    setPlacing(true)
    setError('')
    let asGuest: Me | undefined
    try {
      if (form) asGuest = await auth.guest(guestContact(form))
      const what = { lines: [{ variantId, qty }], currency, mode, checkNote: mode === 'escrow' ? checkNote.trim() : '', expect: due }
      const of = JSON.stringify(what)
      if (attempt.current.of !== of) attempt.current = { of, key: crypto.randomUUID?.() }
      const { order } = await ordersApi.place({ ...what, key: attempt.current.key })
      attempt.current = { of: '', key: undefined }
      if (asGuest) setMe(asGuest)
      navigate(`/orders/${order.code}`, { replace: true })
    } catch (e) {
      setError((e as Error).message)
      if (asGuest) setMe(asGuest)
      // Someone may have bought it, or the price changed: show how things are now.
      await lookupVariants([variantId]).then((r) => setItem(r.items[0] ?? null), () => undefined)
    } finally {
      setPlacing(false)
    }
  }

  return (
    <main id="main" className="container checkout">
      <div className="checkout__grid">
        <div className="checkout__main">
          <section className="panel" aria-label={t('What you’re buying', 'आप क्या खरीद रहे हैं', '购买的商品')}>
            <header className="checkout__head">
              <h1>{title}</h1>
              <p>
                <Icon name="info" size={15} /> {t('The seller delivers to your order page', 'डिलीवरी आपके ऑर्डर पेज पर होगी', '卖家将在订单页面交付商品')}
              </p>
            </header>
            <div className={`line${problem ? ' line--gone' : ''}`}>
              <Link to={`/p/${p.slug}`} aria-label={p.title} tabIndex={-1} className="line__thumb" style={stageTint(p.category)}>
                <ProductImage image={p.image} category={p.category} seed={p.brand} />
              </Link>
              <div className="line__main">
                <Link to={`/p/${p.slug}`} className="line__title">
                  {p.title}
                </Link>
                <p className="line__variant">{v?.label ?? t('Option removed', 'विकल्प हटा दिया गया', '此选项已移除')}</p>
                <p className="line__seller">
                  {t('Seller', 'विक्रेता', '卖家')} · {p.store.name}
                  <StoreBadges store={p.store} size={14} />
                </p>
                {problem ? (
                  <p className="line__problem">
                    <Icon name="info" size={13} /> {problem}
                  </p>
                ) : (
                  <p className={`line__eta${p.delivery === 'instant' ? ' is-instant' : ''}`}>
                    <Icon name={p.delivery === 'instant' ? 'bolt' : 'clock'} size={14} />
                    {deliveryText(p, t)}
                  </p>
                )}
                {v && v.stock > 0 && (
                  <div className="line__actions">
                    <Quantity value={qty} stock={v.stock} onChange={(n) => change({ qty: String(n) })} />
                  </div>
                )}
              </div>
              {v ? (
                <div className="line__price">
                  <b className="tnum">{money(total)}</b>
                  {off > 0 ? (
                    <>
                      <s className="tnum">{money(mrp)}</s>
                      <span className="offtag" aria-label={t(`${off}% off`, `${off}% छूट`, `省 ${off}%`)}>−{off}%</span>
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
          </section>
          <section className="panel checkout__mode">
            <BuyModeChoice amounts={[total]} mode={mode} onChange={setMode} />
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
          {me?.user && !guest && <WalletForm buying />}
          {guest && (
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

        <aside className="checkout__side">
          <section className="panel summary" aria-label={priceDetails}>
            <h2 className="eyebrow">{priceDetails}</h2>
            <dl>
              <div>
                <dt>{t(`Price (${qty.toLocaleString(language)} ${qty === 1 ? 'item' : 'items'})`, `कीमत (${qty.toLocaleString(language)} आइटम)`, `商品金额（${qty.toLocaleString(language)} 件）`)}</dt>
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
            {currency !== 'INR' ? (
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
                <button ref={setPayButton} type="button" className="btn btn--primary btn--lg btn--block" onClick={buyAsGuest} disabled={stopped}>
                  {t('Continue as guest', 'गेस्ट के रूप में जारी रखें', '以访客身份继续')}
                </button>
                <Link className="btn btn--ghost btn--lg btn--block summary__signin" to={'/login?next=' + encodeURIComponent(here)}>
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
                disabled={!me || placing || stopped}
              >
                {placing
                  ? t('Placing order…', 'ऑर्डर किया जा रहा है…', '正在提交订单…')
                  : me?.user && !guest && !me.user.emailVerified
                    ? t('Verify your email to check out', 'चेकआउट के लिए ईमेल सत्यापित करें', '验证邮箱后结算')
                    : `${t('Place order', 'ऑर्डर करें', '提交订单')} · ${money(due)}`}
              </button>
            )}
            {paymentMode === 'off' && (
              <p role="status" className="summary__note">
                {t('Payments are off right now. Try again later.', 'अभी भुगतान बंद है। बाद में कोशिश करें।', '暂时无法付款，请稍后再试。')}
              </p>
            )}
            {me?.user === null && guest && (
              <p className="summary__note">
                {t('Have an account?', 'पहले से खाता है?', '已有账号？')} <Link to={'/login?next=' + encodeURIComponent(here)}>{t('Sign in', 'साइन इन करें', '登录')}</Link>
              </p>
            )}
          </section>
        </aside>
      </div>
      {!paySeen && !problem && (
        <div className="checkout__bar">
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
