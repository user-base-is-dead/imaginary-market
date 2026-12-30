import Loading from '../components/Loading'
import { CopyButton } from '../components/PayParts'
import OrderChat from '../components/OrderChat'
import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ordersApi, wishlistApi } from '../api'
import type { ItemFeedback, ItemStatus, Order, OrderItem, OrderStatus, Product } from '../api/types'
import { ask } from '../components/confirm'
import { rupees } from '../lib/format'
import { useReconnects } from '../lib/connection'
import { usePoll } from '../lib/usePoll'
import { useTitle } from '../lib/useTitle'
import Icon from '../components/Icon'
import EscrowNote from '../components/EscrowNote'
import GuestPanel from '../components/GuestDetails'
import WalletForm from '../components/WalletForm'
import UsdtPay, { LatePayment, PaidTwice } from '../components/UsdtPay'
import { PayoutNote } from '../components/WalletForm'
import ProfileShell from '../components/ProfileShell'
import StatusTabs, { useStatusTab } from '../components/StatusTabs'
import { RateDeal } from '../components/Feedback'
import { buyerBucket, type BuyerBucket } from '../lib/buckets'
import ProductCard from '../components/ProductCard'
import ProductImage, { stageTint } from '../components/ProductImage'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import Dashed from '../components/art/Dashed'
import './Account.css'

const orderTime: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }

export function useOrderStatus() {
  const { t } = useLocale()
  const canceled = t('Canceled', 'रद्द हुआ', '已取消')
  const orders: Record<OrderStatus, [string, string]> = {
    pending_payment: [t('Awaiting payment', 'भुगतान बाकी है', '待付款'), 'status--wait'],
    paid: [t('Paid', 'भुगतान हो गया', '已付款'), 'status--good'],
    cancelled: [canceled, 'status--bad'],
  }
  const items: Record<ItemStatus, [string, string]> = {
    pending: [t('Not paid yet', 'भुगतान बाकी है', '未付款'), 'status--wait'],
    to_deliver: [t('Preparing delivery', 'डिलीवरी की तैयारी है', '待发货'), 'status--wait'],
    delivered: [t('Delivered', 'डिलीवर हुआ', '已送达'), 'status--good'],
    cancelled: [canceled, 'status--bad'],
  }
  return { orders, items }
}

/** Escrow: confirm what arrived, or stop the money and call an admin. */
function EscrowActions({ item, onDone }: { item: OrderItem; onDone: (o: Order) => void }) {
  const { t } = useLocale()
  const { toast } = useStore()
  const [reporting, setReporting] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  if (item.escrow !== 'held' && item.escrow !== 'disputed') return null
  const run = async (fn: () => Promise<{ order: Order }>, done: string) => {
    setBusy(true)
    try {
      const { order } = await fn()
      toast({ title: done, tone: 'success' })
      setReporting(false)
      onDone(order)
    } catch (e) {
      toast({ title: (e as Error).message, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }
  const confirm = async () => {
    if (
      await ask({
        title: t('Did you get exactly what you paid for?', 'क्या आपको वही मिला जिसका भुगतान किया था?', '你收到的与购买的一致吗？'),
        body: t('The seller is paid right away. After this, the money can’t be brought back.', 'विक्रेता को तुरंत भुगतान होगा। इसके बाद पैसा वापस नहीं आ सकता।', '确认后将立即付款给卖家，款项无法再追回。'),
        confirm: t('Yes, pay the seller', 'हाँ, विक्रेता को भुगतान करें', '是，付款给卖家'),
        cancel: t('Not yet', 'अभी नहीं', '暂不'),
      })
    )
      void run(() => ordersApi.confirm(item.id), t('Confirmed. The seller is paid.', 'पुष्टि हो गई। विक्रेता को भुगतान हुआ।', '已确认，款项已付给卖家。'))
  }
  if (reporting)
    return (
      <form
        className="oescrow__form"
        onSubmit={(e) => {
          e.preventDefault()
          void run(() => ordersApi.dispute(item.id, reason), t('Reported. An admin will check it.', 'शिकायत दर्ज हुई। एडमिन जाँच करेंगे।', '已反馈，管理员将进行核查。'))
        }}
      >
        <label className="field">
          <span>{t('What went wrong?', 'क्या गड़बड़ हुई?', '出了什么问题？')}</span>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} required minLength={15} maxLength={2000} autoFocus placeholder={t('What you expected, what you got, and what the seller said', 'क्या चाहिए था, क्या मिला, और विक्रेता ने क्या कहा', '你期望什么、收到什么，以及卖家的回复')} />
        </label>
        <div className="oescrow">
          <button type="submit" className="btn btn--primary btn--sm" disabled={busy}>
            {t('Send to an admin', 'एडमिन को भेजें', '提交给管理员')}
          </button>
          <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => setReporting(false)}>
            {t('Cancel', 'रद्द करें', '取消')}
          </button>
        </div>
      </form>
    )
  return (
    <div className="oescrow">
      {item.status === 'delivered' && (
        <button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={confirm}>
          <Icon name="check" /> {t('I got it, pay the seller', 'मिल गया, विक्रेता को भुगतान करें', '已收到，付款给卖家')}
        </button>
      )}
      {item.escrow === 'held' && (
        <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => setReporting(true)}>
          <Icon name="alert" /> {t('Report a problem', 'समस्या बताएँ', '反馈问题')}
        </button>
      )}
    </div>
  )
}

/** The same order with one item's feedback replaced. */
const rated = (order: Order, id: string, feedback: ItemFeedback): Order => ({ ...order, items: order.items.map((i) => (i.id === id ? { ...i, feedback } : i)) })

function OrderCard({ order, link, onChange, onRated }: { order: Order; link?: boolean; onChange?: (o: Order) => void; onRated: (id: string, f: ItemFeedback) => void }) {
  const { t, money, date } = useLocale()
  const status = useOrderStatus()
  const [label, cls] = status.orders[order.status]
  return (
    <section className="panel ocard">
      <header className="ocard__head">
        {link ? (
          <Link to={`/orders/${order.code}`}>
            <b>{order.code}</b>
          </Link>
        ) : (
          <b>{order.code}</b>
        )}
        <span>{date(order.createdAt, orderTime)}</span>
        <span className={`status ${cls}`}>{label}</span>
        <span className={'mode-tag mode-tag--' + order.mode}>
          <Icon name={order.mode === 'escrow' ? 'shieldCheck' : 'alert'} size={14} />
          {order.mode === 'escrow' ? t('Escrow', 'एस्क्रो', '担保交易') : t('Direct buy', 'डायरेक्ट बाय', '直接购买')}
        </span>
        <span className="ocard__total tnum">{money(order.total)}</span>
      </header>
      <ul>
        {order.items.map((it) => {
          const [itemLabel, itemCls] = status.items[it.status]
          return (
            <li key={it.id} className="oitem">
              <Link to={`/p/${it.slug}`} className="oitem__thumb" style={stageTint(it.category)} tabIndex={-1} aria-hidden="true">
                <ProductImage image={it.image} category={it.category} size="sm" />
              </Link>
              <div>
                <Link to={`/p/${it.slug}`} className="oitem__title">
                  {it.title}
                </Link>
                <p className="oitem__meta">
                  {it.variantLabel} · {t('Qty', 'मात्रा', '数量')} {it.qty} · {t('Sold by', 'विक्रेता', '卖家')} {it.store}
                  {it.playerId ? (
                    <>
                      {' '}
                      · <span className="mono">{it.playerId}</span>
                    </>
                  ) : null}
                </p>
                {order.status === 'paid' ? <span className={`status ${itemCls}`}>{itemLabel}</span> : null}
                {it.deliveryNote ? (
                  <div className="delivery">
                    <div className="delivery__head">
                      <span className="eyebrow">{t('From the seller', 'विक्रेता का संदेश', '卖家留言')}</span>
                      <CopyButton
                        label={t('From the seller', 'विक्रेता का संदेश', '卖家留言')}
                        value={it.deliveryNote}
                        copy={t('Copy', 'कॉपी करें', '复制')}
                        copied={t('Copied', 'कॉपी किया', '已复制')}
                      />
                    </div>
                    <pre>{it.deliveryNote}</pre>
                  </div>
                ) : null}
                <EscrowNote item={it} side="buyer" />
                <PayoutNote transfer={it.payout} />
                {onChange ? <EscrowActions item={it} onDone={onChange} /> : null}
                <RateDeal item={it} side="seller" onRated={onRated} />
                {order.status === 'paid' ? <OrderChat id={it.id} /> : null}
              </div>
              <span className="oitem__price tnum">{money(it.price * it.qty)}</span>
            </li>
          )
        })}
      </ul>
      {order.fees + order.escrowFees > 0 && (
        <dl className="ocard__sums">
          <div>
            <dt>{t('Items', 'सामान', '商品')}</dt>
            <dd className="tnum">{money(order.subtotal)}</dd>
          </div>
          {order.fees > 0 && (
            <div>
              <dt>{t('Marketplace fee (your half)', 'मार्केटप्लेस फ़ीस (आपका आधा)', '平台手续费（你的一半）')}</dt>
              <dd className="tnum">{money(order.fees)}</dd>
            </div>
          )}
          {order.escrowFees > 0 && (
            <div>
              <dt>{t('Escrow fee (your half)', 'एस्क्रो फ़ीस (आपका आधा)', '担保手续费（你的一半）')}</dt>
              <dd className="tnum">{money(order.escrowFees)}</dd>
            </div>
          )}
          <div className="is-total">
            <dt>{t('Total', 'कुल', '合计')}</dt>
            <dd className="tnum">{money(order.total)}</dd>
          </div>
        </dl>
      )}
      {link && order.status === 'pending_payment' ? (
        <Link to={`/orders/${order.code}`} className="btn btn--primary btn--sm ocard__pay">
          {t('Pay now', 'अभी भुगतान करें', '立即付款')}
        </Link>
      ) : null}
      {order.checkNote && (
        <p className="ocard__check">
          <b>{t('You asked us to check:', 'आपने यह जँचवाने को कहा:', '你要求核对：')}</b> {order.checkNote}
        </p>
      )}
    </section>
  )
}

/** Paid, and something can still happen without me: a delivery, a decision, money on its way. */
const moving = (o: Order) => ['active', 'disputed'].includes(buyerBucket(o)) || o.items.some((i) => i.payout && i.payout.state !== 'sent')

/** Most urgent first: the tab that opens when none is asked for. */
const urgency: readonly BuyerBucket[] = ['unpaid', 'disputed', 'active', 'completed', 'cancelled']

export function AccountPage() {
  const { t } = useLocale()
  const { me, signOut } = useStore()
  const title = t('Your orders', 'आपके ऑर्डर', '我的订单')
  const [orders, setOrders] = useState<Order[] | null>(null)
  const reconnects = useReconnects()
  const [error, setError] = useState('')
  useTitle(title)

  useEffect(() => {
    ordersApi
      .list()
      .then((r) => {
        setOrders(r.orders)
        setError('')
      })
      .catch((e: Error) => setError(e.message))
  }, [reconnects])
  usePoll(() => ordersApi.list().then((r) => setOrders(r.orders), () => undefined), Boolean(orders?.some(moving)))

  const counts: Record<BuyerBucket, number> = { unpaid: 0, active: 0, completed: 0, disputed: 0, cancelled: 0 }
  for (const o of orders ?? []) counts[buyerBucket(o)]++
  const [tab, setTab] = useStatusTab(urgency, orders && counts)
  const shown = orders?.filter((o) => buyerBucket(o) === tab) ?? []

  // [tab name, what it holds, what to say when it is empty], in the order shown
  const tabs: Record<BuyerBucket, [string, string, string]> = {
    unpaid: [
      t('To pay', 'भुगतान करें', '待付款'),
      t('Waiting for your payment.', 'आपके भुगतान का इंतज़ार है।', '等待你付款。'),
      t('Nothing to pay.', 'कोई भुगतान बाकी नहीं है।', '没有待付款订单。'),
    ],
    active: [
      t('In progress', 'जारी', '进行中'),
      t('Paid, not finished yet.', 'भुगतान हो गया, काम अभी पूरा नहीं हुआ।', '已付款，尚未完成。'),
      t('No orders in progress.', 'कोई ऑर्डर जारी नहीं है।', '没有进行中的订单。'),
    ],
    completed: [
      t('Completed', 'पूरे हुए', '已完成'),
      t('Finished orders.', 'पूरे हो चुके ऑर्डर।', '已经完成的订单。'),
      t('No completed orders yet.', 'अभी कोई ऑर्डर पूरा नहीं हुआ है।', '还没有已完成的订单。'),
    ],
    disputed: [
      t('Disputes', 'विवाद', '争议'),
      t('An admin is checking a problem.', 'एडमिन समस्या की जाँच कर रहे हैं।', '管理员正在核查问题。'),
      t('No disputes.', 'कोई विवाद नहीं है।', '没有争议订单。'),
    ],
    cancelled: [
      t('Cancelled', 'रद्द', '已取消'),
      t('Cancelled or refunded.', 'रद्द या रिफ़ंड हुए।', '已取消或已退款。'),
      t('No cancelled orders.', 'कोई रद्द ऑर्डर नहीं है।', '没有已取消的订单。'),
    ],
  }
  const onRated = (id: string, f: ItemFeedback) => setOrders((all) => all && all.map((o) => rated(o, id, f)))

  return (
    <ProfileShell title={title}>
      {me?.user?.guest && (
        <p className="guest__bar">
          <span>{t('You’re shopping as a guest.', 'आप गेस्ट के रूप में ख़रीद रहे हैं।', '你正以访客身份购物。')}</span>
          <Link to="/login">{t('Sign in', 'साइन इन करें', '登录')}</Link>
          <button type="button" className="linkbtn" onClick={() => void signOut()}>
            {t('Leave', 'बाहर निकलें', '退出')}
          </button>
        </p>
      )}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : !orders ? (
        <Loading />
      ) : (
        <>
          <StatusTabs label={title} active={tab} onChange={setTab} tabs={(Object.keys(tabs) as BuyerBucket[]).map((key) => ({ key, name: tabs[key][0], count: counts[key] }))} />
          {!orders.length ? (
            <section className="panel page-empty">
              <Dashed name="receipt" />
              <h2>{t('No orders yet', 'अभी कोई ऑर्डर नहीं है', '暂无订单')}</h2>
              <p>{t('Orders you place appear here, together with the codes sellers deliver.', 'आपके ऑर्डर और विक्रेताओं के भेजे कोड यहाँ दिखेंगे।', '你的订单和卖家发送的兑换码都会显示在这里。')}</p>
              <Link to="/" className="btn btn--primary">
                {t('Browse the store', 'स्टोर देखें', '去逛逛')}
              </Link>
            </section>
          ) : (
            <>
              <p className="ptabs__hint">{tabs[tab][1]}</p>
              {shown.length ? (
                <div className="orders">
                  {shown.map((o) => (
                    <OrderCard key={o.code} order={o} link onRated={onRated} />
                  ))}
                </div>
              ) : (
                <section className="panel page-empty">
                  <p>{tabs[tab][2]}</p>
                </section>
              )}
            </>
          )}
        </>
      )}
    </ProfileShell>
  )
}

export function OrderPage() {
  const { t, money, date, currency } = useLocale()
  const { code = '' } = useParams()
  const { toast, me } = useStore()
  const [order, setOrder] = useState<Order | null>(null)
  const [paymentMode, setPaymentMode] = useState<'usdt' | 'test' | 'off' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const title = `${t('Order', 'ऑर्डर', '订单')} ${code}`
  useTitle(title)
  const reconnects = useReconnects()
  const due = order?.payBy ? date(order.payBy, orderTime) : ''

  useEffect(() => {
    Promise.all([ordersApi.get(code), ordersApi.config()])
      .then(([o, cfg]) => {
        setOrder(o.order)
        setPaymentMode(cfg.paymentMode)
        setError('')
      })
      .catch((e: Error) => setError(e.message))
  }, [code, reconnects])
  // The seller delivers, money moves: the page shows it by itself.
  const acts = useRef(0)
  usePoll(() => {
    const before = acts.current
    return ordersApi.get(code).then((r) => before === acts.current && setOrder(r.order), () => undefined)
  }, Boolean(order && moving(order)) && !busy)

  const act = async (fn: () => Promise<{ order: Order }>, done: string) => {
    acts.current++
    setBusy(true)
    setError('')
    try {
      setOrder((await fn()).order)
      toast({ title: done, tone: 'success' })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const refresh = () => {
    void ordersApi
      .get(code)
      .then((r) => {
        setOrder(r.order)
        if (r.order.status === 'paid') toast({ title: t('Payment received', 'भुगतान मिल गया', '已收到付款'), body: code, tone: 'success' })
      })
      .catch((e: Error) => setError(e.message))
  }
  const cancel = async () => {
    const sure =
      paymentMode !== 'usdt' ||
      (await ask({
        title: t('Cancel this order?', 'यह ऑर्डर रद्द करें?', '取消此订单？'),
        body: t('If you already sent the USDT, don’t cancel. Wait a minute and it shows up here.', 'अगर आप USDT भेज चुके हैं, तो रद्द न करें। एक मिनट रुकें, वह यहाँ दिख जाएगा।', '如果你已发送 USDT，请不要取消。稍等一分钟，这里就会显示。'),
        confirm: t('Cancel order', 'ऑर्डर रद्द करें', '取消订单'),
        cancel: t('Keep it', 'रहने दें', '保留'),
      }))
    if (sure) await act(() => ordersApi.cancel(code), t('Order canceled', 'ऑर्डर रद्द हो गया', '订单已取消'))
  }
  const cancelButton = (
    <button type="button" className="btn btn--ghost" disabled={busy} onClick={cancel}>
      {t('Cancel order', 'ऑर्डर रद्द करें', '取消订单')}
    </button>
  )

  return (
    <main id="main" className="container page">
      <header className="page__head">
        <div>
          <h1>{title}</h1>
        </div>
      </header>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      {!order ? (
        error ? null : <Loading />
      ) : (
        <>
          {order.status === 'cancelled' && paymentMode === 'usdt' && <LatePayment code={order.code} onPaid={refresh} />}
          {order.status === 'paid' && paymentMode === 'usdt' && <PaidTwice code={order.code} />}
          {order.status === 'pending_payment' && paymentMode === 'usdt' ? (
            <>
              <UsdtPay code={order.code} total={order.total} due={due} onPaid={refresh}>
                {cancelButton}
              </UsdtPay>
              {!me?.user?.guest && <WalletForm buying />}
            </>
          ) : order.status === 'pending_payment' && paymentMode ? (
            <section className="panel pay">
              <h2>
                {t(
                  `Pay ${rupees(order.total)} to confirm your order`,
                  `ऑर्डर की पुष्टि के लिए ${rupees(order.total)} का भुगतान करें`,
                  `支付 ${rupees(order.total)} 以确认订单`,
                )}
              </h2>
              {currency !== 'INR' && (
                <p className="pay__note">
                  {t(
                    `About ${money(order.total)} at the displayed rate. Payments are in ₹.`,
                    `दिखाई गई दर पर लगभग ${money(order.total)}। भुगतान ₹ में होगा।`,
                    `按所示汇率折合约 ${money(order.total)}。订单以印度卢比（₹） 结算。`,
                  )}
                </p>
              )}
              <p className="pay__note">
                {t(
                  `Stock is reserved until ${due}. Unpaid orders are then canceled automatically.`,
                  `${due} तक स्टॉक आपके लिए आरक्षित है। तब तक भुगतान न होने पर ऑर्डर अपने आप रद्द हो जाएगा।`,
                  `库存将保留至 ${due}。逾期未付款的订单将自动取消。`,
                )}
              </p>
              <div className="pay__actions">
                {paymentMode === 'test' ? (
                  <button type="button" className="btn btn--primary" disabled={busy} onClick={() => act(() => ordersApi.payTest(order.code), t('Payment recorded', 'भुगतान दर्ज हो गया', '付款已记录'))}>
                    {t('Pay with test payment', 'टेस्ट भुगतान करें', '模拟付款')}
                  </button>
                ) : null}
                {cancelButton}
              </div>
              {paymentMode === 'test' ? (
                <p className="pay__note">{t('Test mode is on. You won’t be charged.', 'टेस्ट मोड चालू है। आपके खाते से पैसे नहीं कटेंगे।', '当前为测试模式，不会实际扣款。')}</p>
              ) : (
                <p className="pay__note">{t('Online payment isn’t connected yet, so this order can’t be paid.', 'ऑनलाइन भुगतान अभी उपलब्ध नहीं है। इस ऑर्डर का भुगतान फिलहाल नहीं हो सकता।', '尚未接入在线支付，暂时无法为此订单付款。')}</p>
              )}
            </section>
          ) : null}
          {me?.user?.guest && <GuestPanel />}
          <OrderCard order={order} onChange={setOrder} onRated={(id, f) => setOrder((o) => o && rated(o, id, f))} />
        </>
      )}
    </main>
  )
}

export function WishlistPage() {
  const { t } = useLocale()
  const title = t('Wishlist', 'विशलिस्ट', '心愿单')
  const { wishlist } = useStore()
  const [products, setProducts] = useState<Product[] | null>(null)
  const reconnects = useReconnects()
  const [error, setError] = useState('')
  useTitle(title)

  useEffect(() => {
    wishlistApi
      .get()
      .then((r) => {
        setProducts(r.products)
        setError('')
      })
      .catch((e: Error) => setError(e.message))
  }, [reconnects])

  // reflect removals made on this page right away
  const shown = products?.filter((p) => wishlist.includes(p.id))

  return (
    <main id="main" className="container page">
      <header className="page__head">
        <h1>{title}</h1>
      </header>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : !shown ? (
        <Loading />
      ) : !shown.length ? (
        <section className="panel page-empty">
          <Dashed name="heart" />
          <h2>{t('Nothing saved yet', 'अभी कुछ सेव नहीं किया है', '心愿单还是空的')}</h2>
          <p>{t('Tap the heart on any product to keep it here.', 'किसी भी प्रोडक्ट को यहाँ सेव करने के लिए दिल के आइकन पर टैप करें।', '点击商品上的爱心即可加入心愿单。')}</p>
        </section>
      ) : (
        <div className="pgrid">
          <div className="pgrid__inner">
            {shown.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </div>
      )}
    </main>
  )
}
