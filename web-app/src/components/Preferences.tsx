import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { currencies, languages, symbols, useLocale, useRateFeed, type Language } from '../state/locale'
import { setThemeChoice } from '../chats/utils/theme.js'
import { useThemeChoice } from '../lib/themeChoice'
import CurrencyLogo from './CurrencyLogo'
import Icon from './Icon'
import './Preferences.css'

const short = { 'en-US': 'EN', 'hi-IN': 'हिन्दी', 'zh-CN': '中文' }

const useNames = () => {
  const { t } = useLocale()
  return { INR: t('Rupee', 'रुपया', '卢比'), USD: t('Dollar', 'डॉलर', '美元'), USDT: 'USDT' }
}

function Converter() {
  const { t, date, language, currency } = useLocale()
  const names = useNames()
  const { rates, loading, pause } = useRateFeed()
  const [amount, setAmount] = useState('1')
  const number = new Intl.NumberFormat(language, { minimumFractionDigits: 2, maximumFractionDigits: 6 })
  return (
    <section className="fx" aria-labelledby="fx-heading">
      <div className="prefs__row">
        <h3 id="fx-heading">{t('Currency converter', 'करेंसी कन्वर्टर', '货币换算')}</h3>
        {rates && !rates.stale && <span className="fx__live">{t('Live', 'लाइव', '实时')}</span>}
      </div>
      {pause !== null ? (
        <div className="fx__pause" role="status">
          <strong>{t('Temporarily paused', 'अस्थायी रूप से रोका गया है', '暂时停用')}</strong>
          {pause && <p dir="auto">{pause}</p>}
          <p>{t('Prices are shown in ₹ until live rates resume.', 'लाइव दरें फिर शुरू होने तक कीमतें ₹ में दिखेंगी।', '恢复实时汇率前，价格以印度卢比显示。')}</p>
        </div>
      ) : rates ? (
        <>
          {rates.stale && !loading && <p className="fx__warning" role="status">{t(
            'Live updates interrupted. Using the last available rates while we reconnect.',
            'लाइव अपडेट रुक गए हैं। दोबारा जुड़ने तक पिछली दरें दिखाई जा रही हैं।',
            '实时更新中断，正在重连。当前使用上次的汇率。',
          )}</p>}
          <label className="fx__amount">
            <CurrencyLogo code={currency} />
            <input
              aria-label={t('Amount in', 'राशि', '金额') + ' ' + names[currency]}
              inputMode="decimal"
              value={amount}
              onChange={(e) => {
                const v = e.target.value.replace(',', '.')
                if (/^\d{0,10}(\.\d{0,6})?$/.test(v)) setAmount(v)
              }}
            />
          </label>
          <output key={currency} className="fx__result">
            {currencies.filter((c) => c !== currency).map((code) => (
              <span key={code}>
                <CurrencyLogo code={code} size={16} /> {names[code]}
                <b>{!amount || amount === '.' ? '—' : symbols[code] + number.format(Number(amount) * rates.inrPerUnit[currency] / rates.inrPerUnit[code])}</b>
              </span>
            ))}
          </output>
          <p className={rates.stale ? 'fx__warning' : ''}>
            {rates.stale ? t('Cached rates', 'पिछली दरें', '缓存汇率') : t('Checked', 'आखिरी जाँच', '查询时间')}
            {' '}{date(rates.asOf, { timeStyle: 'medium' })} · {rates.source}
          </p>
        </>
      ) : (
        <p role="status">{loading ? t('Checking rates…', 'दरें जाँच रहे हैं…', '正在查询汇率…') :
          t('Technical issue with live rates. Showing ₹ and retrying automatically.', 'दरें उपलब्ध नहीं हैं। अगले अपडेट तक कीमतें ₹ में दिखेंगी।', '汇率暂不可用。更新前价格以印度卢比显示。')}</p>
      )}
    </section>
  )
}

export default function Preferences() {
  const dialog = useRef<HTMLDialogElement>(null)
  // Animate the dialog's outer height only when the content actually resizes.
  useEffect(() => {
    const modal = dialog.current!
    const content = modal.querySelector('.prefs__content')!
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let previous = 0
    let animation: Animation | undefined
    const observer = new ResizeObserver(() => {
      const height = modal.open ? content.getBoundingClientRect().height : 0
      if (previous && height && previous !== height && !reduced.matches) {
        const from = animation?.playState === 'running' ? modal.offsetHeight : previous
        animation?.cancel()
        animation = modal.animate([{ height: from + 'px' }, { height: height + 'px' }], {
          duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)',
        })
      }
      previous = height
    })
    observer.observe(content)
    return () => {
      observer.disconnect()
      animation?.cancel()
    }
  }, [])
  const { t, language, preferredCurrency, save } = useLocale()
  const names = useNames()
  const { rates, pause } = useRateFeed()
  const { theme, choices } = useThemeChoice()
  const title = t('Language, currency and theme', 'भाषा, मुद्रा और थीम', '语言、货币和外观')
  const warning = preferredCurrency !== 'INR' && (!rates || rates.stale)
  return (
    <>
      <button type="button" className="hdr__action prefs-trigger" aria-haspopup="dialog"
        aria-label={`${title}, ${languages[language]}, ${names[preferredCurrency]}`}
        onClick={() => dialog.current?.showModal()}>
        <Icon name="globe" />
        <span>{short[language]}</span>
        <CurrencyLogo code={preferredCurrency} size={18} />
        <Icon name="chevronDown" />
        {warning && <i aria-hidden="true" />}
      </button>
      {createPortal(
        <dialog ref={dialog} aria-labelledby="prefs-title" className="prefs"
          onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close() }}>
          <div className="prefs__content">
            <div className="prefs__row">
              <h2 id="prefs-title">{title}</h2>
              <button type="button" onClick={() => dialog.current?.close()} aria-label={t('Close', 'बंद करें', '关闭')}>
                <Icon name="x" />
              </button>
            </div>
            <fieldset>
              <legend>{t('Language', 'भाषा', '语言')}</legend>
              {(Object.keys(languages) as Language[]).map((lang) => (
                <label key={lang} lang={lang}>
                  <input type="radio" name="language" checked={lang === language} onChange={() => save(lang, preferredCurrency)} />
                  {languages[lang]}
                </label>
              ))}
            </fieldset>
            <fieldset>
              <legend>{t('Display currency', 'कीमतों की मुद्रा', '显示货币')}</legend>
              {currencies.map((code) => (
                <label key={code}>
                  <input type="radio" name="currency" checked={code === preferredCurrency} onChange={() => save(language, code)} />
                  <span>
                    <CurrencyLogo code={code} /> {names[code]}
                  </span>
                </label>
              ))}
            </fieldset>
            <fieldset>
              <legend>{t('Theme', 'थीम', '外观')}</legend>
              {choices.map(([id, name]) => (
                <label key={id}>
                  <input type="radio" name="site-theme" checked={id === theme} onChange={() => setThemeChoice(id)} />
                  {id === 'system' ? t('Device', 'डिवाइस', '跟随设备') : name}
                </label>
              ))}
            </fieldset>
            <Converter />
            {pause === null && rates && !rates.stale && <p className="prefs__note">{t(
              'The server checks rates about every 5 seconds. Converted prices are estimates. Orders are billed in ₹.',
              'दरें लगभग हर 5 सेकंड में अपडेट होती हैं। बदली हुई कीमतें अनुमानित हैं। भुगतान ₹ में होता है।',
              '汇率约每 5 秒刷新一次。换算价格仅供参考，订单以印度卢比（₹）结算。',
            )}</p>}
            <button type="button" className="btn btn--ink btn--block" onClick={() => dialog.current?.close()}>
              {t('Done', 'हो गया', '完成')}
            </button>
          </div>
        </dialog>, document.body,
      )}
    </>
  )
}
