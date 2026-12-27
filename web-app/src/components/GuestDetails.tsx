import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { auth, type GuestContact, type GuestDetails } from '../api'
import { useReconnects } from '../lib/connection'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import PhoneField from './PhoneField'
import './GuestDetails.css'

/** What a guest gave before: undefined while loading, null when they gave nothing yet. */
export function useGuestDetails(on: boolean) {
  const [details, setDetails] = useState<GuestDetails | null | undefined>(undefined)
  const reconnects = useReconnects()
  const load = useCallback(() => auth.guestDetails().then((r) => setDetails(r.guest), () => undefined), [])
  useEffect(() => {
    if (on) void load()
  }, [on, load, reconnects])
  return [details, load] as const
}

export function guestContact(form: HTMLFormElement): GuestContact {
  const data = new FormData(form)
  const text = (name: string) => String(data.get(name) ?? '').trim()
  return { email: text('email'), phone: text('phone'), address: text('address') }
}

/** Everything a purchase without an account needs: how to reach the buyer, and where a refund goes. */
export function GuestFields({ details }: { details: GuestDetails | null }) {
  const { t } = useLocale()
  return (
    <>
      <div className="guest__pair">
        <label className="field">
          <span>{t('Email', 'ईमेल', '电子邮箱')}</span>
          <input type="email" name="email" defaultValue={details?.email} autoComplete="email" required maxLength={254} />
          <small>{t('We send your order link here.', 'आपके ऑर्डर का लिंक यहीं भेजेंगे।', '订单链接会发送到这里。')}</small>
        </label>
        <PhoneField label={t('WhatsApp number', 'WhatsApp नंबर', 'WhatsApp 号码')} name="phone" initial={details?.phone} />
      </div>
      <label className="field">
        <span>{t('Your USDT wallet address (BEP20)', 'आपका USDT वॉलेट पता (BEP20)', '你的 USDT 钱包地址（BEP20）')}</span>
        <input name="address" defaultValue={details?.address} readOnly={details?.locked} required minLength={42} maxLength={42} pattern="\s*0x[0-9a-fA-F]{40}\s*" title={t('It starts with 0x and has 42 characters', 'यह 0x से शुरू होता है और इसमें 42 अक्षर होते हैं', '以 0x 开头，共 42 个字符')} placeholder="0x…" spellCheck={false} autoComplete="off" autoCapitalize="none" />
        <small>
          {details?.locked
            ? t('You already paid, so this can’t change here. Write to Support if it is wrong.', 'आप भुगतान कर चुके हैं, इसलिए यह यहाँ नहीं बदलेगा। गलत हो तो सपोर्ट को लिखें।', '你已付款，此处无法更改。如有错误，请联系客服。')
            : t('Refunds come here. Copy it from your wallet: money sent to a wrong address can’t come back.', 'रिफ़ंड यहीं आएगा। इसे अपने वॉलेट से कॉपी करें: गलत पते पर गया पैसा वापस नहीं आता।', '退款会发送到这里。请从钱包复制：发送到错误地址的款项无法追回。')}
        </small>
      </label>
    </>
  )
}

/** The same details on a guest's order, where they can be corrected. */
export default function GuestPanel() {
  const { t } = useLocale()
  const { setMe, toast } = useStore()
  const [details, reload] = useGuestDetails(true)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!details) return null
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      setMe(await auth.guest(guestContact(e.currentTarget)))
      await reload()
      setEditing(false)
      toast({ title: t('Details saved', 'जानकारी सेव हो गई', '信息已保存'), tone: 'success' })
    } catch (x) {
      setError((x as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="panel guest" onSubmit={save}>
      <h2>{t('Your details', 'आपकी जानकारी', '你的信息')}</h2>
      {editing ? (
        <>
          <GuestFields details={details} />
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="pay__actions">
            <button type="submit" className="btn btn--primary" disabled={busy}>
              {busy ? t('Saving…', 'सहेज रहे हैं…', '保存中…') : t('Save', 'सेव करें', '保存')}
            </button>
            <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => setEditing(false)}>
              {t('Cancel', 'रद्द करें', '取消')}
            </button>
          </div>
        </>
      ) : (
        <>
          <dl className="guest__saved">
            <div>
              <dt>{t('Email', 'ईमेल', '电子邮箱')}</dt>
              <dd>{details.email}</dd>
            </div>
            <div>
              <dt>{t('WhatsApp number', 'WhatsApp नंबर', 'WhatsApp 号码')}</dt>
              <dd className="tnum">{details.phone}</dd>
            </div>
            <div>
              <dt>{t('Refund wallet', 'रिफ़ंड वॉलेट', '退款钱包')}</dt>
              <dd className="tnum">{details.address}</dd>
            </div>
          </dl>
          <button
            key="change"
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => {
              setError('')
              setEditing(true)
            }}
          >
            {t('Change', 'बदलें', '更改')}
          </button>
        </>
      )}
    </form>
  )
}
