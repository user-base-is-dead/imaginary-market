import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ordersApi } from '../api'
import type { UsdtPayment } from '../api/types'
import { useReconnects } from '../lib/connection'
import { isRejected, prepare, sendCall, transferData, trustLink, txLink, useWallet } from '../lib/wallet'
import { rupees } from '../lib/format'
import { useLocale } from '../state/locale'
import Icon from './Icon'
import { CopyRow, Qr } from './PayParts'
import './UsdtPay.css'

const POLL_MS = 4000

/** The order's USDT payment, asked again every few seconds while it can still change. */
function usePayment(code: string, onPaid: () => void) {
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
          if (r.payment?.state === 'paid') paid.current()
        },
        (e: Error) => setError(e.message),
      ),
    [code],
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
  const { payment: p, setPayment, error, load } = usePayment(code, onPaid)
  const wallet = useWallet()
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState('')
  const [hash, setHash] = useState('')

  const claim = async (id: string) => {
    setProblem('')
    try {
      const r = await ordersApi.usdtClaim(code, id)
      setPayment(r.payment)
      setHash('')
      if (r.payment.state === 'paid') onPaid()
    } catch (e) {
      setProblem((e as Error).message)
    }
  }
  const payHere = async () => {
    if (!wallet || !p) return
    setSending(true)
    setProblem('')
    try {
      const from = await prepare(wallet)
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
          <div className="skel" style={{ height: 180, borderRadius: 10 }} />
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

  const notes: Record<UsdtPayment['note'], string> = {
    '': '',
    missing: t('We couldn’t find that transaction on BNB Smart Chain.', 'वह ट्रांज़ैक्शन BNB Smart Chain पर नहीं मिला।', '在 BNB 智能链上找不到该交易。'),
    wrong: t('That transaction didn’t send USDT to the address above.', 'उस ट्रांज़ैक्शन से ऊपर वाले पते पर USDT नहीं आया।', '该交易没有向上面的地址转入 USDT。'),
    old: t('That transaction is older than this order.', 'वह ट्रांज़ैक्शन इस ऑर्डर से पुराना है।', '该交易早于此订单。'),
    other: t('That transaction paid a different order.', 'वह ट्रांज़ैक्शन किसी और ऑर्डर का है।', '该交易属于另一笔订单。'),
    dismissed: t('An admin checked that transaction, and it isn’t a payment for this order.', 'एडमिन ने जाँचा, वह ट्रांज़ैक्शन इस ऑर्डर का भुगतान नहीं है।', '管理员已核对，该交易不是此订单的付款。'),
  }
  const copy = t('Copy', 'कॉपी', '复制')
  const copied = t('Copied', 'कॉपी हो गया', '已复制')
  return (
    <section className="panel pay upay">
      <header>
        <h2>{t('Pay with USDT', 'USDT से भुगतान करें', '用 USDT 付款')}</h2>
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
      {(problem || error || (p.note && !p.checking)) && (
        <p className="form-error" role="alert">
          {problem || error || notes[p.note]}
        </p>
      )}
      {!p.checking && (
        <details className="upay__help">
          <summary>{t('I paid, but nothing happens', 'मैंने भुगतान किया, पर कुछ नहीं हुआ', '我已付款，但没有反应')}</summary>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault()
              void claim(hash)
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
      )}
    </section>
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
export function LatePayment({ code }: { code: string }) {
  const { t } = useLocale()
  const { payment } = usePayment(code, () => undefined)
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
        {t('Your payment arrived, but this order is canceled. We send the money back to the USDT wallet in your profile, minus the network fee.', 'आपका भुगतान मिला, पर यह ऑर्डर रद्द है। नेटवर्क फ़ीस काटकर पैसा आपकी प्रोफ़ाइल में दिए USDT वॉलेट पर लौटाया जाएगा।', '款项已到账，但此订单已取消。扣除网络费后，我们会退回到你资料中的 USDT 钱包。')}
      </p>
      <p>
        <Link className="pay__tx" to="/profile/details">
          {t('Check my wallet address', 'मेरा वॉलेट पता देखें', '查看我的钱包地址')} <Icon name="chevronRight" size={14} />
        </Link>
      </p>
      <TxLink hash={payment.txHash} />
    </section>
  )
}
