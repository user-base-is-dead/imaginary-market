import Loading from './Loading'
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ordersApi } from '../api'
import type { UsdtPayment } from '../api/types'
import { useReconnects } from '../lib/connection'
import { isRejected, prepare, sendCall, transferData, trustLink, txLink, useWallet } from '../lib/wallet'
import { rupees } from '../lib/format'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import CurrencyLogo from './CurrencyLogo'
import Icon from './Icon'
import { CopyRow, Qr } from './PayParts'
import './UsdtPay.css'

const POLL_MS = 4000

/** The order's USDT payment, asked again every few seconds while it can still change. `ends`: also say when the order was cancelled. */
function usePayment(code: string, onPaid: () => void, ends = false) {
  const [payment, setPayment] = useState<UsdtPayment | null | undefined>(undefined)
  const [error, setError] = useState('')
  const reconnects = useReconnects()
  const paid = useRef(onPaid)
  paid.current = onPaid
  const load = useCallback(
    () =>
      ordersApi.usdt(code).then(
        (r) => {
          setPayment(r.payment)
          setError('')
          if (r.payment?.state === 'paid' || (ends && r.payment?.order !== 'pending_payment')) paid.current()
        },
        (e: Error) => setError(e.message),
      ),
    [code, ends],
  )
  const open = payment === undefined || payment?.state === 'waiting' || payment?.state === 'review'
  useEffect(() => {
    void load()
  }, [load, reconnects])
  useEffect(() => {
    if (!open) return
    const every = window.setInterval(() => {
      if (!document.hidden) void load()
    }, POLL_MS)
    return () => window.clearInterval(every)
  }, [open, load])
  return { payment, setPayment, error, load }
}

export default function UsdtPay({ code, total, due, onPaid, children }: { code: string; total: number; due: string; onPaid: () => void; children: ReactNode }) {
  const { t } = useLocale()
  const { payment: p, setPayment, error, load } = usePayment(code, onPaid, true)
  const wallet = useWallet()
  const [sending, setSending] = useState(false)
  const { claim, problem, setProblem } = useClaim(code, setPayment, onPaid)
  const notes = useNotes()

  const payHere = async () => {
    if (!wallet || !p) return
    setSending(true)
    setProblem('')
    try {
      const from = await prepare(wallet)
      // This page may have been open for a while, or the order was paid in another tab. Money can't be called back, so ask first.
      const now = (await ordersApi.usdt(code)).payment
      setPayment(now)
      if (!now?.open || now.state !== 'waiting' || now.checking) return
      await claim(await sendCall(wallet, from, p.contract, transferData(p.address, p.amount)))
    } catch (e) {
      if (!isRejected(e)) setProblem((e as Error).message || t('Your wallet couldn’t send it.', 'आपका वॉलेट भेज नहीं पाया।', '钱包发送失败。'))
    } finally {
      setSending(false)
    }
  }

  if (!p)
    return (
      <section className="panel pay">
        <h2>{t(`Pay ${rupees(total)} in USDT`, `${rupees(total)} USDT में चुकाएँ`, `用 USDT 支付 ${rupees(total)}`)}</h2>
        {error ? (
          <p className="form-error" role="alert">
            {error}{' '}
            <button type="button" className="linkbtn" onClick={load}>
              {t('Try again', 'फिर कोशिश करें', '重试')}
            </button>
          </p>
        ) : (
          <Loading small />
        )}
        <div className="pay__actions">{children}</div>
      </section>
    )

  if (p.state === 'review')
    return (
      <section className="panel pay" role="status">
        <h2>{t('We’re checking your payment', 'हम आपका भुगतान जाँच रहे हैं', '正在核对你的付款')}</h2>
        <p>
          {t(
            `₮${p.received} arrived, but this order needs exactly ₮${p.amount}. An admin will confirm it or send it back. Your order stays reserved.`,
            `₮${p.received} मिले, पर इस ऑर्डर के लिए ठीक ₮${p.amount} चाहिए थे। एडमिन इसे मंज़ूर करेंगे या पैसा लौटाएँगे। तब तक ऑर्डर आपके लिए सुरक्षित है।`,
            `已收到 ₮${p.received}，但此订单需要 ₮${p.amount}。管理员会确认或退回，订单将为你保留。`,
          )}
        </p>
        <TxLink hash={p.txHash} />
      </section>
    )

  if (!p.open)
    return (
      <section className="panel pay upay" role="status">
        <h2>{t('Time is up. Don’t send any USDT now.', 'समय पूरा हो गया। अब USDT न भेजें।', '时间已到，请不要再发送 USDT。')}</h2>
        <p>
          {t(
            'Already sent it? We’ll find it by itself. Your order goes through if everything is still in stock, and otherwise the money comes back to you.',
            'भेज चुके हैं? वह अपने आप मिल जाएगा। स्टॉक बचा होगा तो ऑर्डर पूरा होगा, नहीं तो पैसा आपको वापस मिलेगा।',
            '已经发送了？我们会自动找到。若仍有库存，订单会照常完成，否则款项会退还给你。',
          )}
        </p>
        <ClaimForm payment={p} claim={claim} problem={problem || error || notes[p.note]} />
      </section>
    )

  const copy = t('Copy', 'कॉपी', '复制')
  const copied = t('Copied', 'कॉपी हो गया', '已复制')
  return (
    <section className="panel pay upay">
      <header>
        <h2>
          <CurrencyLogo code="USDT" size={24} /> {t('Pay with USDT', 'USDT से भुगतान करें', '用 USDT 付款')}
        </h2>
        <p>
          {t(
            `${rupees(total)} at ₹${p.rate.toFixed(2)} per USDT. Reserved for you until ${due}.`,
            `${rupees(total)}, ₹${p.rate.toFixed(2)} प्रति USDT की दर से। ${due} तक आपके लिए सुरक्षित।`,
            `${rupees(total)}，按 1 USDT = ₹${p.rate.toFixed(2)} 计算。为你保留至 ${due}。`,
          )}
        </p>
      </header>
      <div className="upay__body">
        <div className="upay__qr">
          <Qr text={p.address} label={t('QR code of the address', 'पते का QR कोड', '收款地址二维码')} />
          <small>{t('Scan in your wallet, then type the amount', 'अपने वॉलेट में स्कैन करें, फिर रकम लिखें', '用钱包扫码，然后输入金额')}</small>
        </div>
        <div className="upay__how">
          <CopyRow label={t('Send exactly', 'ठीक इतना भेजें', '请准确发送')} value={p.amount} shown={`₮${p.amount}`} copy={copy} copied={copied} strong />
          <CopyRow label={t('To this address', 'इस पते पर', '收款地址')} value={p.address} copy={copy} copied={copied} />
          <p className="upay__warn">
            <Icon name="alert" size={18} />
            <span>
              <b>{t('Only USDT on BNB Smart Chain (BEP20).', 'सिर्फ़ BNB Smart Chain (BEP20) वाला USDT।', '仅限 BNB 智能链（BEP20）上的 USDT。')}</b>{' '}
              {t(
                'Anything sent on another network is lost. The full amount, down to the last digit, tells us it’s your order.',
                'दूसरे नेटवर्क से भेजा पैसा वापस नहीं आएगा। आख़िरी अंक तक सही रकम से ही हम आपका ऑर्डर पहचानते हैं।',
                '通过其他网络发送将无法找回。我们靠精确到最后一位的金额识别你的订单。',
              )}
            </span>
          </p>
          <div className="pay__actions">
            {wallet && (
              <button type="button" className="btn btn--primary" onClick={payHere} disabled={sending || p.checking}>
                <Icon name="wallet" /> {sending ? t('Check your wallet…', 'अपना वॉलेट देखें…', '请在钱包中确认…') : t(`Pay with ${wallet.name}`, `${wallet.name} से चुकाएँ`, `用 ${wallet.name} 付款`)}
              </button>
            )}
            <a className={'btn upay__trust ' + (wallet ? 'btn--ghost' : 'btn--primary')} href={trustLink(p.address, p.amount)} rel="noreferrer">
              <Icon name="wallet" /> {t('Open Trust Wallet', 'Trust Wallet खोलें', '打开 Trust Wallet')}
            </a>
            {children}
          </div>
        </div>
      </div>
      <p className="upay__state" role="status">
        <Icon name="clock" size={18} />
        <span>
          {p.checking
            ? t('Checking your transaction…', 'आपका ट्रांज़ैक्शन जाँच रहे हैं…', '正在核对你的交易…')
            : t('Waiting for your payment. This page updates by itself, usually within a minute.', 'आपके भुगतान का इंतज़ार है। यह पेज अपने आप बदल जाएगा, अक्सर एक मिनट में।', '等待你的付款。此页面会自动更新，通常不到一分钟。')}
        </span>
      </p>
      <ClaimForm payment={p} claim={claim} problem={problem || error || notes[p.note]} />
    </section>
  )
}

/** Why the last pasted transaction didn't count. */
function useNotes(): Record<UsdtPayment['note'], string> {
  const { t } = useLocale()
  return {
    '': '',
    missing: t('We couldn’t find that transaction on BNB Smart Chain.', 'वह ट्रांज़ैक्शन BNB Smart Chain पर नहीं मिला।', '在 BNB 智能链上找不到该交易。'),
    wrong: t('That transaction didn’t send USDT to this order’s address.', 'उस ट्रांज़ैक्शन से इस ऑर्डर के पते पर USDT नहीं आया।', '该交易没有向此订单的地址转入 USDT。'),
    old: t('That transaction is older than this order.', 'वह ट्रांज़ैक्शन इस ऑर्डर से पुराना है।', '该交易早于此订单。'),
    other: t('That transaction paid a different order.', 'वह ट्रांज़ैक्शन किसी और ऑर्डर का है।', '该交易属于另一笔订单。'),
    dismissed: t('An admin checked that transaction, and it isn’t a payment for this order.', 'एडमिन ने जाँचा, वह ट्रांज़ैक्शन इस ऑर्डर का भुगतान नहीं है।', '管理员已核对，该交易不是此订单的付款。'),
  }
}

function useClaim(code: string, setPayment: (p: UsdtPayment) => void, onPaid: () => void) {
  const [problem, setProblem] = useState('')
  const claim = async (id: string) => {
    setProblem('')
    try {
      const r = await ordersApi.usdtClaim(code, id)
      setPayment(r.payment)
      if (r.payment.state === 'paid') onPaid()
    } catch (e) {
      setProblem((e as Error).message)
    }
  }
  return { claim, problem, setProblem }
}

/** For a payment we didn't notice by ourselves: the buyer names the transaction. */
function ClaimForm({ payment: p, claim, problem }: { payment: UsdtPayment; claim: (hash: string) => Promise<void>; problem: string }) {
  const { t } = useLocale()
  const [hash, setHash] = useState('')
  if (p.checking) return p.open ? null : <p>{t('Checking your transaction…', 'आपका ट्रांज़ैक्शन जाँच रहे हैं…', '正在核对你的交易…')}</p>
  return (
    <>
      {problem && (
        <p className="form-error" role="alert">
          {problem}
        </p>
      )}
      <details className="upay__help">
        <summary>{t('I paid, but nothing happens', 'मैंने भुगतान किया, पर कुछ नहीं हुआ', '我已付款，但没有反应')}</summary>
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            void claim(hash).then(() => setHash(''))
          }}
        >
          <label className="field">
            <span>{t('Transaction ID (hash)', 'ट्रांज़ैक्शन ID (hash)', '交易哈希')}</span>
            <input value={hash} onChange={(e) => setHash(e.target.value.trim())} required placeholder="0x…" spellCheck={false} autoComplete="off" />
            <small>{t('You find it in your wallet, in the details of the transfer.', 'यह आपके वॉलेट में उस ट्रांसफ़र की जानकारी में मिलेगा।', '可在钱包的转账详情中找到。')}</small>
          </label>
          <button type="submit" className="btn btn--ghost">
            {t('Check it', 'जाँचें', '核对')}
          </button>
        </form>
      </details>
    </>
  )
}

/** The same order was paid more than once: the rest goes back. */
export function PaidTwice({ code }: { code: string }) {
  const { t } = useLocale()
  const { payment } = usePayment(code, () => undefined)
  if (!payment?.extras.length) return null
  return (
    <section className="panel pay" role="status">
      <h2>{t('You paid more than once', 'आपने एक से ज़्यादा बार भुगतान किया', '你重复付款了')}</h2>
      <p>
        {t('One payment covers this order. The rest goes back to your saved USDT wallet, minus the network fee.', 'एक भुगतान इस ऑर्डर के लिए काफ़ी है। बाकी पैसा नेटवर्क फ़ीस काटकर आपके सेव किए USDT वॉलेट पर लौटाया जाएगा।', '一笔付款已足够支付此订单。其余款项扣除网络费后，将退回你保存的 USDT 钱包。')}
      </p>
      {payment.extras.map((x, i) => (
        <p key={i}>
          {x.txHash ? t(`₮${x.amount} refunded to your wallet`, `₮${x.amount} आपके वॉलेट में लौटाए गए`, `₮${x.amount} 已退回你的钱包`) : t(`₮${x.amount} goes back to you`, `₮${x.amount} आपको वापस मिलेंगे`, `₮${x.amount} 将退还给你`)} <TxLink hash={x.txHash} />
        </p>
      ))}
      <WalletLink />
    </section>
  )
}

/** Guests have no profile: their wallet shows on the order itself. */
function WalletLink() {
  const { t } = useLocale()
  if (useStore().me?.user?.guest) return null
  return (
    <p>
      <Link className="pay__tx" to="/profile/wallet">
        {t('Check my wallet address', 'मेरा वॉलेट पता देखें', '查看我的钱包地址')} <Icon name="chevronRight" size={14} />
      </Link>
    </p>
  )
}

function TxLink({ hash }: { hash: string | null }) {
  const { t } = useLocale()
  return hash ? (
    <a className="pay__tx" href={txLink(hash)} target="_blank" rel="noreferrer">
      {t('See it on BscScan', 'BscScan पर देखें', '在 BscScan 查看')} <Icon name="arrowUpRight" size={14} />
    </a>
  ) : null
}

/** A canceled order whose money still arrived: it goes back. */
export function LatePayment({ code, onPaid }: { code: string; onPaid: () => void }) {
  const { t } = useLocale()
  const { payment, setPayment } = usePayment(code, onPaid)
  const { claim, problem } = useClaim(code, setPayment, onPaid)
  const notes = useNotes()
  if (payment?.state === 'waiting')
    return (
      <section className="panel pay upay">
        <h2>{t('This order is canceled. Don’t send any USDT for it.', 'यह ऑर्डर रद्द है। इसके लिए USDT न भेजें।', '此订单已取消，请不要再为它发送 USDT。')}</h2>
        <p>{t('If you already sent it, the money isn’t lost. We’ll find it by itself, usually within a few minutes.', 'अगर भेज चुके हैं, तो पैसा डूबा नहीं है। वह अपने आप मिल जाएगा, अक्सर कुछ मिनट में।', '如果你已发送，款项不会丢失。我们会自动找到，通常只需几分钟。')}</p>
        <ClaimForm payment={payment} claim={claim} problem={problem || notes[payment.note]} />
      </section>
    )
  if (payment?.state === 'review')
    return (
      <section className="panel pay" role="status">
        <h2>{t('We’re checking your payment', 'हम आपका भुगतान जाँच रहे हैं', '正在核对你的付款')}</h2>
        <p>{t(`₮${payment.received} arrived. An admin will look at it and send it back if the order can’t go through.`, `₮${payment.received} मिले। एडमिन इसे देखेंगे और ऑर्डर पूरा न हो सका तो पैसा लौटाएँगे।`, `已收到 ₮${payment.received}。管理员会核对，若订单无法完成则会退回。`)}</p>
        <TxLink hash={payment.txHash} />
      </section>
    )
  if (payment?.state !== 'late') return null
  if (payment.refundTx)
    return (
      <section className="panel pay" role="status">
        <h2>{t(`₮${payment.received} refunded to your wallet`, `₮${payment.received} आपके वॉलेट में लौटाए गए`, `₮${payment.received} 已退回你的钱包`)}</h2>
        <TxLink hash={payment.refundTx} />
      </section>
    )
  return (
    <section className="panel pay" role="status">
      <h2>{t(`₮${payment.received} goes back to you`, `₮${payment.received} आपको वापस मिलेंगे`, `₮${payment.received} 将退还给你`)}</h2>
      <p>
        {t('Your payment arrived, but this order is canceled. We send the money back to your saved USDT wallet, minus the network fee.', 'आपका भुगतान मिला, पर यह ऑर्डर रद्द है। नेटवर्क फ़ीस काटकर पैसा आपके सेव किए USDT वॉलेट पर लौटाया जाएगा।', '款项已到账，但此订单已取消。扣除网络费后，我们会退回到你保存的 USDT 钱包。')}
      </p>
      <WalletLink />
      <TxLink hash={payment.txHash} />
    </section>
  )
}
