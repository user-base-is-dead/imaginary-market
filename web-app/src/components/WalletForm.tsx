import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import type { Transfer } from '../api/types'
import { useMyWallet } from '../lib/payoutWallet'
import { txLink } from '../lib/wallet'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import { WordBone } from '../chats/components/Skeleton/Skeleton.jsx'
import Icon from './Icon'
import PasswordInput from './PasswordInput'
import './UsdtPay.css'

/** My payout wallet, and changing it. `buying`: beside a purchase, where it stays closed until asked for. */
export default function WalletForm({ buying = false }: { buying?: boolean }) {
  const { t } = useLocale()
  const { toast } = useStore()
  const [saved, store] = useMyWallet()
  const [editing, setEditing] = useState(false)
  const [address, setAddress] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const open = editing || (saved === null && !buying)
  const save = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await store(address, password)
      setEditing(false)
      setAddress('')
      toast({ title: t('Wallet saved', 'वॉलेट सेव हो गया', '钱包已保存'), tone: 'success' })
    } catch (x) {
      setError((x as Error).message)
    } finally {
      setPassword('')
      setBusy(false)
    }
  }
  return (
    <section className="panel mywallet" id="wallet">
      <div>
        {/* on its own page the title already says it */}
        {buying && <h2>{t('Payout wallet', 'पेआउट वॉलेट', '收款钱包')}</h2>}
        <p>
          {buying
            ? t('If this purchase is refunded, the money comes to this address.', 'इस ख़रीद का रिफ़ंड हुआ तो पैसा इसी पते पर आएगा।', '如果此次购买退款，款项会退到这个地址。')
            : t('Money from your sales, and refunds, are sent here.', 'बिक्री का पैसा और रिफ़ंड यहीं भेजे जाते हैं।', '销售收入和退款都会发送到这里。')}
        </p>
      </div>
      {saved && !editing && (
        <div className="mywallet__now">
          <b className="mywallet__address tnum">
            <span>{saved.slice(0, 21)}</span>
            <span>{saved.slice(21)}</span>
          </b>
          <button type="button" className="btn btn--ghost" onClick={() => setEditing(true)}>
            {t('Change', 'बदलें', '更改')}
          </button>
        </div>
      )}
      {saved === undefined && <WordBone w="100%" />}
      {saved === null && !open && (
        <div className="mywallet__now">
          <b>{t('No wallet added yet', 'अभी कोई वॉलेट नहीं जोड़ा', '尚未添加钱包')}</b>
          <button type="button" className="btn btn--ghost" onClick={() => setEditing(true)}>
            {t('Add wallet', 'वॉलेट जोड़ें', '添加钱包')}
          </button>
        </div>
      )}
      {open && (
        <form onSubmit={save}>
          <label className="field">
            <span>{t('USDT address on BNB Smart Chain (BEP20)', 'BNB Smart Chain (BEP20) का USDT पता', 'BNB 智能链（BEP20）USDT 地址')}</span>
            <input value={address} onChange={(e) => setAddress(e.target.value.trim())} required maxLength={42} placeholder="0x…" spellCheck={false} autoComplete="off" autoCapitalize="none" />
            <small>{t('Copy it from your wallet. Money sent to a wrong address can’t come back.', 'इसे अपने वॉलेट से कॉपी करें। गलत पते पर गया पैसा वापस नहीं आता।', '请从钱包复制。发送到错误地址的款项无法追回。')}</small>
          </label>
          <label className="field">
            <span>{t('Your account password', 'आपके अकाउंट का पासवर्ड', '你的账号密码')}</span>
            <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} required maxLength={200} autoComplete="current-password" />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="pay__actions">
            <button type="submit" className="btn btn--primary" disabled={busy}>
              {busy ? t('Saving…', 'सहेज रहे हैं…', '保存中…') : t('Save wallet', 'वॉलेट सेव करें', '保存钱包')}
            </button>
            {editing && (
              <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => {
                setEditing(false)
                setAddress('')
                setPassword('')
                setError('')
              }}>
                {t('Cancel', 'रद्द करें', '取消')}
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  )
}

/** One item's money: still to be sent to me, on its way, or arrived. */
export function PayoutNote({ transfer: p }: { transfer: Transfer | null }) {
  const { t } = useLocale()
  const guest = useStore().me?.user?.guest
  if (!p) return null
  const refund = p.kind === 'refund'
  return (
    <p className={'payout-note' + (p.state === 'sent' ? ' is-sent' : '')}>
      <Icon name={p.state === 'sent' ? 'check' : 'wallet'} size={17} />
      {p.state === 'sent' ? (
        <>
          <span>{refund ? t(`₮${p.amount} refunded to your wallet`, `₮${p.amount} आपके वॉलेट में लौटाए गए`, `₮${p.amount} 已退回你的钱包`) : t(`₮${p.amount} sent to your wallet`, `₮${p.amount} आपके वॉलेट में भेजे गए`, `₮${p.amount} 已发送到你的钱包`)}</span>
          {p.txHash && (
            <a className="pay__tx" href={txLink(p.txHash)} target="_blank" rel="noreferrer">
              BscScan <Icon name="arrowUpRight" size={14} />
            </a>
          )}
        </>
      ) : p.state === 'sending' ? (
        <span>{t(`₮${p.amount} is on its way to your wallet`, `₮${p.amount} आपके वॉलेट में आ रहे हैं`, `₮${p.amount} 正在发送到你的钱包`)}</span>
      ) : (
        <>
          <span>{refund ? t(`₮${p.amount} will be refunded to your wallet, minus the network fee`, `₮${p.amount} में से नेटवर्क फ़ीस काटकर आपके वॉलेट में लौटाए जाएँगे`, `₮${p.amount} 扣除网络费后将退回你的钱包`) : t(`₮${p.amount} will be sent to your wallet, minus the network fee`, `₮${p.amount} में से नेटवर्क फ़ीस काटकर आपके वॉलेट में भेजे जाएँगे`, `₮${p.amount} 扣除网络费后将发送到你的钱包`)}</span>
          {!guest && (
            <Link className="pay__tx" to="/profile/wallet">
              {t('My wallet', 'मेरा वॉलेट', '我的钱包')} <Icon name="chevronRight" size={14} />
            </Link>
          )}
        </>
      )}
    </p>
  )
}
