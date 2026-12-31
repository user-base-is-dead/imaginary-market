import { useEffect, useState } from 'react'
import { ordersApi } from '../api'
import type { BuyMode, Fees } from '../api/types'
import { useReconnects } from '../lib/connection'
import { useLocale } from '../state/locale'
import Icon from './Icon'
import './BuyMode.css'

/*
 * Two ways to buy: escrow (the money waits until the buyer is happy) or direct
 * (cheaper, the seller is paid as soon as they deliver, nothing to fall back on).
 */
const KEY = 'im.buymode'

/** The choice travels from the product page to checkout within this tab. Escrow is the default. */
export function useBuyMode() {
  const [mode, set] = useState<BuyMode>(() => {
    try {
      return sessionStorage.getItem(KEY) === 'direct' ? 'direct' : 'escrow'
    } catch {
      return 'escrow'
    }
  })
  return [
    mode,
    (m: BuyMode) => {
      set(m)
      try {
        sessionStorage.setItem(KEY, m)
      } catch {
        /* storage blocked: the choice just doesn't travel */
      }
    },
  ] as const
}

let cached: { fees: Fees; paymentMode:string } | undefined
let asking: Promise<void> | undefined
const watching = new Set<(r: typeof cached) => void>()
/** Asks for the fees again and tells every part of the page that shows them. */
export const refreshMarket = () =>
  ordersApi.config().then(
    (r) => {
      cached = r
      watching.forEach((tell) => tell(r))
    },
    () => undefined,
  )
/** The current fees, asked for when a page opens. The server works out the final amount again at checkout. */
export function useMarket() {
  const [data, setData] = useState(cached)
  const reconnects = useReconnects()
  useEffect(() => {
    watching.add(setData)
    // one request, however many parts of the page ask at the same time
    asking ??= refreshMarket().finally(() => (asking = undefined))
    return () => {
      watching.delete(setData)
    }
  }, [reconnects])
  return { fees: data?.fees, paymentMode:data?.paymentMode }
}

/** What the buyer pays for these lines: the same rounding as backend/src/lib/fees.ts, line by line. */
export function costOf(amounts: number[], mode: BuyMode, f: Fees) {
  const half = (amount: number, pct: number) => Math.round((amount * pct) / 200)
  const sum = (fn: (n: number) => number) => amounts.reduce((n, a) => n + fn(a), 0)
  const market = sum((a) => half(a, f.marketPct))
  const escrow = mode === 'escrow' ? sum((a) => half(a, f.escrowPct)) : 0
  return { market, escrow, total: sum((a) => a) + market + escrow }
}

/** Both ways to buy in words: what happens, what can go wrong and what it costs. */
export function useBuyWays() {
  const { t } = useLocale()
  const { fees } = useMarket()
  const wait = fees ? fees.releaseHours : 72
  const hours = wait % 24 === 0 ? t(`${wait / 24} days`, `${wait / 24} दिन`, `${wait / 24} 天`) : t(`${wait} hours`, `${wait} घंटे`, `${wait} 小时`)
  const pct = (n: number) => (Math.round(n * 100) / 100).toString() + '%'
  const ways = [
    {
      id: 'escrow' as const,
      icon: 'shieldCheck' as const,
      name: t('Buy with escrow', 'एस्क्रो से खरीदें', '担保购买'),
      tag: t('Safer', 'ज़्यादा सुरक्षित', '更安全'),
      text: t('We hold your money until you confirm you got the right thing.', 'सही सामान मिलने की पुष्टि तक आपका पैसा हमारे पास रुका रहता है।', '在你确认收到正确商品之前，款项由平台保管。'),
      steps: [
        t('The seller delivers. You check it.', 'विक्रेता डिलीवर करता है। आप जाँचते हैं।', '卖家交付，你来核对。'),
        t(`You confirm, and the seller is paid. If you say nothing for ${hours} after delivery, they are paid anyway.`, `आपकी पुष्टि पर विक्रेता को भुगतान होता है। डिलीवरी के बाद ${hours} तक जवाब न देने पर भी भुगतान हो जाता है।`, `你确认后卖家收款。若交付后 ${hours} 内未处理，也会自动付款。`),
        t('Something wrong? Report it before that. An admin checks both sides and decides: refund or pay.', 'कुछ गलत है? उससे पहले बताएँ। एडमिन दोनों पक्ष देखकर रिफ़ंड या भुगतान का फ़ैसला करते हैं।', '有问题？请在此之前反馈，管理员会核对双方情况后决定退款或付款。'),
        t('Pick the right category and option. Escrow checks the item against its product page, not a wrong choice.', 'सही श्रेणी और विकल्प चुनें। एस्क्रो सामान को प्रोडक्ट पेज से मिलाता है, गलत चुनाव की ज़िम्मेदारी नहीं लेता।', '请选对分类和选项。担保只核对商品是否与描述相符，不负责选错的情况。'),
      ],
    },
    {
      id: 'direct' as const,
      icon: 'alert' as const,
      name: t('Direct buy', 'डायरेक्ट बाय', '直接购买'),
      tag: t('Risky', 'जोखिम भरा', '有风险'),
      text: t('The seller is paid as soon as they say it’s delivered. If it’s a scam, we can’t get your money back.', 'विक्रेता के “डिलीवर हुआ” कहते ही उसे भुगतान होता है। धोखा हुआ तो हम पैसा वापस नहीं ला सकते।', '卖家标记已交付后即可收款。若遇诈骗，我们无法追回款项。'),
      steps: [
        t('Lower fee, because nobody holds or checks anything.', 'फ़ीस कम है, क्योंकि कोई पैसा रोकता या जाँचता नहीं।', '手续费更低，因为没有保管和核对。'),
        t('Only for sellers you already know and trust.', 'सिर्फ़ उन विक्रेताओं के लिए जिन्हें आप जानते और भरोसा करते हैं।', '仅适用于你熟悉并信任的卖家。'),
        t('Any refund is up to the seller.', 'रिफ़ंड देना विक्रेता पर है।', '是否退款由卖家决定。'),
      ],
    },
  ]
  const feeText = (mode: BuyMode) =>
    !fees
      ? ''
      : mode === 'escrow'
        ? t(
            `Fees: ${pct(fees.marketPct)} marketplace + ${pct(fees.escrowPct)} escrow, split equally. You pay ${pct((fees.marketPct + fees.escrowPct) / 2)}, the seller pays ${pct((fees.marketPct + fees.escrowPct) / 2)}.`,
            `फ़ीस: ${pct(fees.marketPct)} मार्केटप्लेस + ${pct(fees.escrowPct)} एस्क्रो, दोनों में बराबर। ${pct((fees.marketPct + fees.escrowPct) / 2)} आप, ${pct((fees.marketPct + fees.escrowPct) / 2)} विक्रेता।`,
            `手续费：平台 ${pct(fees.marketPct)} + 担保 ${pct(fees.escrowPct)}，双方平分。你付 ${pct((fees.marketPct + fees.escrowPct) / 2)}，卖家付 ${pct((fees.marketPct + fees.escrowPct) / 2)}。`,
          )
        : t(
            `Fee: ${pct(fees.marketPct)} marketplace, split equally. You pay ${pct(fees.marketPct / 2)}, the seller pays ${pct(fees.marketPct / 2)}.`,
            `फ़ीस: ${pct(fees.marketPct)} मार्केटप्लेस, दोनों में बराबर। ${pct(fees.marketPct / 2)} आप, ${pct(fees.marketPct / 2)} विक्रेता।`,
            `手续费：平台 ${pct(fees.marketPct)}，双方平分。你付 ${pct(fees.marketPct / 2)}，卖家付 ${pct(fees.marketPct / 2)}。`,
          )
  return { ways, feeText, fees }
}

export default function BuyModeChoice({ amounts, mode, onChange }: { amounts: number[]; mode: BuyMode; onChange: (m: BuyMode) => void }) {
  const { t, money } = useLocale()
  const { ways: options, feeText, fees } = useBuyWays()
  const chosen = options.find((o) => o.id === mode)!
  return (
    <fieldset className="bmode">
      <legend>{t('How do you want to buy?', 'आप कैसे खरीदना चाहते हैं?', '选择购买方式')}</legend>
      <div className="bmode__opts">
        {options.map((o) => {
          const cost = fees && costOf(amounts, o.id, fees)
          return (
            <label key={o.id} className={`bmode__opt bmode__opt--${o.id}`}>
              <input type="radio" name="buy-mode" value={o.id} checked={mode === o.id} onChange={() => onChange(o.id)} />
              <span className="bmode__icon">
                <Icon name={o.icon} size={22} />
              </span>
              <span className="bmode__name">
                <b>{o.name}</b>
                <em>{o.tag}</em>
              </span>
              <span className="bmode__text">{o.text}</span>
              <span className="bmode__cost tnum">
                {cost ? (
                  <>
                    <b>{money(cost.total)}</b>{' '}
                    {t(`with ${money(cost.market + cost.escrow)} fee`, `${money(cost.market + cost.escrow)} फ़ीस सहित`, `含手续费 ${money(cost.market + cost.escrow)}`)}
                  </>
                ) : (
                  '\u00a0'
                )}
              </span>
            </label>
          )
        })}
      </div>
      <details className="bmode__how">
        <summary>
          {mode === 'escrow' ? t('How escrow works', 'एस्क्रो कैसे काम करता है', '担保交易如何运作') : t('Read this before buying direct', 'डायरेक्ट खरीदने से पहले पढ़ें', '直接购买前请阅读')}
          <Icon name="chevronDown" size={16} />
        </summary>
        <ul>
          {chosen.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
          {fees && <li>{feeText(mode)}</li>}
        </ul>
      </details>
    </fieldset>
  )
}
