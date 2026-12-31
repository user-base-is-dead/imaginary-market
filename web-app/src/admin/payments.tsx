import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useSearchParams } from 'react-router'
import { adminApi } from '../api'
import type { AdminPayment, AdminPayout, PaymentBook, StrayPayment } from '../api/types'
import { ask, askReason } from '../components/confirm'
import Icon from '../components/Icon'
import PasswordInput from '../components/PasswordInput'
import { CopyRow, Qr } from '../components/PayParts'
import { rupees } from '../lib/format'
import { useTitle } from '../lib/useTitle'
import { addressLink, shortAddress, trustLink, txLink } from '../lib/wallet'
import { useStore } from '../state/store'
import { useAdmin } from './AdminApp'
import { PageHead } from './Layout'
import { Chip, Empty, Failed, Filters, Loading, useAction, useLoad, type Tone } from './sections'
import './payments.css'

/*
 * Payments. Buyers pay in; from here you send each seller their share, or a buyer their refund.
 * The site has its own wallet and sends by itself: you press Send, it signs, and the network
 * fee comes off the money before it leaves.
 */

const time = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const at = (iso: string) => time.format(new Date(iso))

/** 0.0000015 stays readable instead of turning into 1.5e-6. */
const bnb = (n: number) => (n === 0 ? '0' : n >= 0.001 ? n.toFixed(5) : n.toFixed(9)).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '') + ' BNB'
/** As exact as the chain counts it, so the lines always add up: 5.00, 5.014321. */
const usdt = (n: number) => {
  const text = Math.abs(n).toFixed(6).replace(/0{1,4}$/, '')
  return (n < 0 && Number(text) ? '−' : '') + '₮' + text
}
const inr = (n: number) => (n > 0 && n < 0.01 ? 'under ₹0.01' : '₹' + n.toFixed(2))
const cost = (n: number, rate: number) => `${bnb(n)} (${inr(n * rate)})`

export function Payments() {
  useTitle('Admin · Payments')
  const [params] = useSearchParams()
  const { data, error, reload } = useLoad(adminApi.payments, true, true)
  const [tab, setTab] = useState<'send' | 'in' | 'sent'>('send')
  const moving = Boolean(data?.payouts.some((p) => p.state === 'sending') || data?.taken.some((x) => x.state === 'pending'))
  // While something is on its way, look again until the chain confirms it.
  useEffect(() => {
    if (!moving) return
    const every = window.setInterval(() => {
      if (!document.hidden) void reload()
    }, 4000)
    return () => window.clearInterval(every)
  }, [moving, reload])

  const head = <PageHead title="Payments" sub="Buyers pay in. You press Send, and the site pays the seller or refunds the buyer by itself." />
  // The wallet is set up on the Setup page now; old links still point here.
  if (params.get('open')) return <Navigate replace to={'/admin/settings?open=' + encodeURIComponent(params.get('open')!)} />
  if (!data)
    return (
      <main className="adm-page" id="main">
        {head}
        {error ? <Failed error={error} retry={reload} /> : <Loading />}
      </main>
    )
  const open = data.payouts.filter((p) => p.state !== 'sent')
  const sent = data.payouts.filter((p) => p.state === 'sent')
  const checks = data.payments.filter((p) => p.state === 'review').length + data.strays.length
  return (
    <main className="adm-page" id="main">
      {head}
      <WalletCard book={data} reload={reload} />
      {data.missed && (
        <p className="paynote paynote--warn">
          <Icon name="alert" size={17} />
          <span>
            The site was off for so long that payments between {at(data.missed.from)} and {at(data.missed.to)} couldn’t be read. If a buyer paid then, ask them to paste their transaction ID on the order page: it still counts.
          </span>
          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => void adminApi.missedSeen().then(reload, () => undefined)}>
            Got it
          </button>
        </p>
      )}
      <Books m={data.money} />
      <section className="adm-card">
        <div className="adm-toolbar">
          <Filters
            value={tab}
            onChange={setTab}
            options={[
              ['send', 'To send', open.length],
              ['in', checks ? 'Received, check needed' : 'Received', checks || data.payments.length],
              ['sent', 'Sent', sent.length],
            ]}
          />
        </div>
        {tab === 'in' ? (
          data.payments.length || data.strays.length ? (
            <ul className="paylist">
              {data.strays.map((x) => (
                <Stray key={x.id} x={x} reload={reload} />
              ))}
              {data.payments.map((p) => (
                <Incoming key={p.id} p={p} reload={reload} />
              ))}
            </ul>
          ) : (
            <Empty icon="wallet" title="No payments yet" body="When a buyer pays an order in USDT, it shows here." />
          )
        ) : (tab === 'send' ? open : sent).length ? (
          <ul className="paylist">
            {(tab === 'send' ? open : sent).map((p) => (
              <Payout key={p.id} p={p} site={data.site} reload={reload} />
            ))}
          </ul>
        ) : tab === 'send' ? (
          <Empty icon="check" title="Nothing to send" body="A payment shows here once a buyer confirms an escrow order, a direct order is delivered, or you decide on a refund." />
        ) : (
          <Empty icon="wallet" title="Nothing sent yet" body="Every transfer you make shows here with its network fee." />
        )}
      </section>
    </main>
  )
}

/* -------------------------------- The books ------------------------------- */

/** What came in, what is left, what is profit, and how much of the gas money to change into BNB. */
function Books({ m }: { m: PaymentBook['money'] }) {
  const line = (label: string, value: string, note?: string) => (
    <div>
      <dt>
        {label}
        {note && <small>{note}</small>}
      </dt>
      <dd>{value}</dd>
    </div>
  )
  const total = (label: string, value: string) => (
    <div className="paybook__total">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
  /** money that goes off the line above */
  const off = (n: number) => (n ? '−' + usdt(n) : usdt(0))
  return (
    <section className="adm-card paybook" aria-label="Money and profit">
      <div>
        <h2>Left with you</h2>
        <dl>
          {line('Received from buyers', usdt(m.received))}
          {line('Sent to sellers and buyers', off(m.sent))}
          {line('Taken out by you', off(m.taken))}
          {total('Left', usdt(m.left))}
          {line('Still to send', usdt(m.due))}
          {line('Held for open orders', usdt(m.held))}
          {line('Yours', usdt(m.yours), 'free to take out')}
        </dl>
      </div>
      <div>
        <h2>Profit</h2>
        <dl>
          {line('Your fees', usdt(m.fees), 'from finished orders')}
          {line('Gas money from receivers', usdt(m.gasKept))}
          {line('Gas paid to the network', m.gasUsdt === null ? bnb(m.gasBnb) : off(m.gasUsdt))}
          {total('Profit after gas', m.profit === null ? 'Not available' : usdt(m.profit))}
        </dl>
        {m.profit === null && <p>The price of BNB can’t be read right now, so gas can’t be taken off yet.</p>}
      </div>
      <div>
        <h2>Gas in USDT and BNB</h2>
        <dl>
          {line('Gas money kept in USDT', usdt(m.gasKept))}
          {line('That buys about', m.bnbUsdt ? bnb(m.gasKept / m.bnbUsdt) : 'Not available')}
          {line('BNB used so far', bnb(m.gasBnb), m.gasUsdt ? 'about ' + usdt(m.gasUsdt) : undefined)}
          {line('1 BNB today', m.bnbUsdt ? '₮' + m.bnbUsdt.toFixed(2) : 'Not available')}
        </dl>
        <p>Gas money stays in USDT. You change it into BNB yourself and send that to the wallet.</p>
      </div>
    </section>
  )
}

/* ------------------------------- The wallet ------------------------------- */

type Money = Awaited<ReturnType<typeof adminApi.payWallet>>

/** The wallet. Payments shows what is in it; `setup` is the Setup page, where its address, key and switch are set. */
export function WalletCard({ book, reload, setup = false }: { book: PaymentBook; reload: () => unknown; setup?: boolean }) {
  const { handle } = useAdmin()
  const { address, on } = book.settings
  const site = book.site
  const apart = Boolean(site && address && site !== address)
  const [money, setMoney] = useState<Money | null>(null)
  const [problem, setProblem] = useState('')
  // A setup step opens the right form straight away.
  const [params] = useSearchParams()
  const asked = (['make', 'where', 'key'] as const).find((k) => k === params.get('open')) ?? ''
  const [form, setForm] = useState<'make' | 'where' | 'take' | 'key' | ''>(asked)
  const { key } = useLocation()
  const card = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!asked) return
    setForm(asked)
    card.current?.scrollIntoView({ block: 'start' })
  }, [asked, key])
  const look = useCallback(
    () =>
      adminApi.payWallet().then(
        (r) => {
          setMoney(r)
          setProblem('')
        },
        (e) => setProblem(handle(e)),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
  const lastOut = book.taken[0]
  useEffect(() => {
    void look()
  }, [look, address, site, book.money.received, book.money.sent, lastOut?.state, lastOut?.id])
  const show = (value?: string) => (value !== undefined ? `₮${value}` : problem ? 'Not available' : '…')
  const tool = (k: typeof form, label: string) => (
    <button type="button" className="adm-btn adm-btn--ghost" aria-expanded={form === k} onClick={() => setForm(form === k ? '' : k)}>
      {form === k ? 'Close' : label}
    </button>
  )
  const done = () => {
    setForm('')
    void reload()
    void look()
  }
  const fuel = site ? money?.site : money?.wallet
  return (
    <section ref={card} className="adm-card paywallet adm-anchor" aria-label="Wallet">
      <div className="paywallet__top">
        <div>
          <h2>
            {site ? 'The site’s wallet' : 'Your wallet'} <Chip tone={on ? 'good' : 'mute'}>{on ? 'Taking USDT' : 'USDT is off'}</Chip>
          </h2>
          {site || address ? (
            <a href={addressLink(site ?? address)} target="_blank" rel="noreferrer" className="paywallet__addr">
              {site ?? address}
            </a>
          ) : (
            <p>No wallet is set, so nobody can pay yet. Add the address where buyers’ USDT should arrive.</p>
          )}
        </div>
        <div className="paywallet__tools">
          {setup ? (
            <>
              {site && tool('key', 'Backup key')}
              {tool('where', address ? 'Change address or switch off' : 'Add your wallet')}
            </>
          ) : (
            <>
              {site && tool('take', 'Take money out')}
              <Link className="adm-btn adm-btn--ghost" to="/admin/settings">
                Wallet setup
              </Link>
            </>
          )}
        </div>
      </div>
      {setup && !site && form !== 'make' && (
        <div className="paywallet__offer">
          <div>
            <b>Let the site send by itself</b>
            <p>It gets its own wallet. You press Send and the money goes: no extension, no phone, and the network fee comes off the receiver’s money first.</p>
          </div>
          <button type="button" className="adm-btn adm-btn--primary" onClick={() => setForm('make')}>
            Set it up
          </button>
        </div>
      )}
      {form === 'make' && !site && (
        <MakeWallet
          now={address}
          cancel={() => setForm('')}
          done={() => {
            done()
            setForm('key')
          }}
        />
      )}
      {form === 'where' && <WalletSettings now={book.settings} site={site} done={done} />}
      {form === 'take' && site && <TakeOut free={money?.site?.free} done={done} />}
      {form === 'key' && site && <BackupKey />}
      {(site || address) && (
        <div className="paywallet__facts">
          <div>
            <small>In the wallet</small>
            <b>{show(site ? money?.site?.usdt : money?.wallet?.usdt)}</b>
          </div>
          {site && (
            <div>
              <small>Yours to take out</small>
              <b>{show(money?.site?.free)}</b>
              <small>the rest is owed to buyers and sellers</small>
            </div>
          )}
          <div>
            <small>BNB for network fees</small>
            <b>{fuel ? bnb(fuel.bnb) : problem ? 'Not available' : '…'}</b>
            {fuel && fuel.bnb > 0 && money?.bnbInr && <small>about {inr(fuel.bnb * money.bnbInr)}</small>}
          </div>
        </div>
      )}
      {apart && (
        <p className="paynote paynote--warn">
          <Icon name="alert" size={17} />
          <span>
            Buyers still pay into {shortAddress(address)}
            {money?.wallet && `, which holds ₮${money.wallet.usdt}`}. The site can only send what is in its own wallet, so move USDT over, or let buyers pay into the site’s wallet.
          </span>
        </p>
      )}
      {site && money?.site?.bnb === 0 && (
        <p className="paynote paynote--warn">
          <Icon name="alert" size={17} />
          <span>This wallet has no BNB, so it can’t send yet. Send a little BNB (BNB Smart Chain) to the address above. The network takes its fee in BNB, and the site keeps the same value in USDT from each payment.</span>
        </p>
      )}
      {lastOut && (
        <p className="paynote">
          <Icon name={lastOut.state === 'done' ? 'check' : lastOut.state === 'pending' ? 'clock' : 'alert'} size={17} />
          <span>
            {lastOut.state === 'done' ? `You took out ₮${lastOut.amount}` : lastOut.state === 'pending' ? `₮${lastOut.amount} is on its way` : `Taking out ₮${lastOut.amount} didn’t go through`} to {shortAddress(lastOut.to)} · {at(lastOut.at)}
          </span>
          <a href={txLink(lastOut.hash)} target="_blank" rel="noreferrer">
            See it on BscScan
          </a>
        </p>
      )}
      {problem && (
        <p className="paynote">
          <Icon name="info" size={17} /> <span>{problem}</span>
          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={look}>
            Try again
          </button>
        </p>
      )}
    </section>
  )
}

/** A form that ends with the admin's password. */
function PasswordForm({ children, action, busyText, run, cancel }: { children?: ReactNode; action: string; busyText: string; run: (password: string) => Promise<unknown>; cancel?: () => void }) {
  const { handle } = useAdmin()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await run(password)
    } catch (x) {
      setError(handle(x))
    } finally {
      setPassword('')
      setBusy(false)
    }
  }
  return (
    <form className="paywallet__form" onSubmit={submit}>
      {children}
      <label className="adm-field">
        <span>Your admin password</span>
        <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
      </label>
      {error && (
        <p className="paynote paynote--warn" role="alert">
          <Icon name="alert" size={17} /> <span>{error}</span>
        </p>
      )}
      <div className="paywallet__tools">
        <button type="submit" className="adm-btn adm-btn--primary" disabled={busy}>
          {busy ? busyText : action}
        </button>
        {cancel && (
          <button type="button" className="adm-btn adm-btn--ghost" onClick={cancel}>
            Not now
          </button>
        )}
      </div>
    </form>
  )
}

function MakeWallet({ now, cancel, done }: { now: string; cancel: () => void; done: () => void }) {
  const { toast } = useStore()
  const [receive, setReceive] = useState(true)
  return (
    <PasswordForm
      action="Make the wallet"
      busyText="Making it…"
      cancel={cancel}
      run={async (password) => {
        await adminApi.makeSiteWallet(password, receive)
        toast({ title: 'The site has its own wallet', body: 'Now save its backup key.', tone: 'success' })
        done()
      }}
    >
      <p>The site makes a new wallet on BNB Smart Chain and keeps its key locked on your server. It only sends when an admin presses Send.</p>
      <fieldset className="paywallet__pick">
        <legend>Where should buyers pay from now on?</legend>
        <label>
          <input type="radio" name="receive" checked={receive} onChange={() => setReceive(true)} />
          <span>
            <b>Into the site’s wallet</b>
            <small>Recommended. The money is already where it gets sent from, and you take your share out any time.</small>
          </span>
        </label>
        <label>
          <input type="radio" name="receive" checked={!receive} onChange={() => setReceive(false)} />
          <span>
            <b>{now ? `Still into ${shortAddress(now)}` : 'I’ll set another address'}</b>
            <small>You move USDT over to the site’s wallet yourself before sending.</small>
          </span>
        </label>
      </fieldset>
    </PasswordForm>
  )
}

function BackupKey() {
  const [key, setKey] = useState('')
  if (key)
    return (
      <div className="paywallet__form">
        <CopyRow label="Private key of the site’s wallet" value={key} copy="Copy" copied="Copied" />
        <p className="paynote paynote--warn">
          <Icon name="alert" size={17} /> <span>Anyone with this key can take everything in the wallet. Write it on paper, never send it to anyone, and don’t send money with it from another app while the site is sending.</span>
        </p>
        <button type="button" className="adm-btn adm-btn--ghost" onClick={() => setKey('')}>
          I saved it, hide it
        </button>
      </div>
    )
  return (
    <PasswordForm action="Show the key" busyText="Opening…" run={async (password) => setKey((await adminApi.siteWalletKey(password)).key)}>
      <p>If this server is ever lost, this key is the only way to the money in the wallet. Save it once, somewhere safe and offline.</p>
    </PasswordForm>
  )
}

function TakeOut({ free, done }: { free?: string; done: () => void }) {
  const { toast } = useStore()
  const [amount, setAmount] = useState('')
  const [address, setAddress] = useState('')
  return (
    <PasswordForm
      action="Take it out"
      busyText="Sending…"
      run={async (password) => {
        if (!(await ask({ title: `Send ₮${amount} to ${shortAddress(address)}?`, body: 'A transfer on the blockchain can’t be taken back. Check the address once more.', confirm: 'Send it' }))) return
        await adminApi.takeOut({ amount, address, password })
        toast({ title: `₮${amount} is on its way`, tone: 'success' })
        done()
      }}
    >
      <label className="adm-field">
        <span>Amount in USDT</span>
        <input value={amount} onChange={(e) => setAmount(e.target.value.trim())} required inputMode="decimal" placeholder="25.00" autoComplete="off" />
        {free !== undefined && (
          <small>
            Up to ₮{free}.{' '}
            <button type="button" onClick={() => setAmount(free)}>
              All of it
            </button>
          </small>
        )}
      </label>
      <label className="adm-field">
        <span>To this address on BNB Smart Chain (BEP20)</span>
        <input value={address} onChange={(e) => setAddress(e.target.value.trim())} required maxLength={42} placeholder="0x…" spellCheck={false} autoComplete="off" />
      </label>
    </PasswordForm>
  )
}

function WalletSettings({ now, site, done }: { now: PaymentBook['settings']; site: string | null; done: () => void }) {
  const { toast } = useStore()
  const [on, setOn] = useState(now.on || !now.address)
  const [address, setAddress] = useState(now.address)
  return (
    <PasswordForm
      action="Save"
      busyText="Saving…"
      run={async (password) => {
        await adminApi.paySettings({ on, address, password })
        toast({ title: 'Payment settings saved', tone: 'success' })
        done()
      }}
    >
      <label className="adm-switch">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />
        <span className="adm-switch__track" aria-hidden="true" />
        <span>Take USDT payments</span>
      </label>
      <label className="adm-field">
        <span>Buyers pay into this wallet on BNB Smart Chain (BEP20)</span>
        <input value={address} onChange={(e) => setAddress(e.target.value.trim())} required={on} maxLength={42} placeholder="0x…" spellCheck={false} autoComplete="off" />
        <small>
          {now.address ? 'Orders that already show the old address still count if they are paid there. To remove it, turn payments off and empty this box.' : 'Copy it from your own wallet app. Only the address, never a private key or recovery phrase.'}
          {site && address !== site && (
            <>
              {' '}
              <button type="button" onClick={() => setAddress(site)}>
                Use the site’s wallet
              </button>
            </>
          )}
        </small>
      </label>
    </PasswordForm>
  )
}

/* ------------------------------ One payout ------------------------------- */

const payoutChip: Record<AdminPayout['state'], [Tone, string]> = { due: ['wait', 'To send'], sending: ['info', 'Waiting for the transfer'], sent: ['good', 'Sent'] }

function Payout({ p, site, reload }: { p: AdminPayout; site: string | null; reload: () => unknown }) {
  const { handle } = useAdmin()
  const { toast } = useStore()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [tone, label] = payoutChip[p.state]

  /** Runs one step and shows what went wrong, if anything did. */
  const step = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      toast({ title: handle(e), tone: 'error' })
    } finally {
      await reload()
      setBusy(false)
    }
  }

  const sendNow = () =>
    step(async () => {
      const go = await adminApi.sendPayout(p.id)
      toast({ title: `₮${go.amount} is on its way`, body: '@' + p.user, tone: 'success' })
    })

  const putBack = () =>
    step(async () => {
      if (!(await ask({ title: 'Put this back in line?', body: 'Only do this if you didn’t send it. We look on the chain first.', confirm: 'I didn’t send it', cancel: 'Keep waiting' }))) return
      try {
        await adminApi.undoPayout(p.id)
      } catch (e) {
        const text = handle(e)
        if (!text.includes('BscScan first')) throw e
        if (await ask({ title: 'Did you check BscScan?', body: text + ' If the money already left your wallet, sending again pays twice.', confirm: 'It was not sent', danger: true })) await adminApi.undoPayout(p.id, true)
      }
    })

  return (
    <li className="pay1">
      <div className="pay1__main">
        <div className="pay1__amount">
          <b>₮{p.amount}</b>
          <small>{p.gas ? `after ₮${p.gas} network fee` : p.inr === null ? 'Full payment' : rupees(p.inr)}</small>
        </div>
        <div className="pay1__who">
          <b>
            {p.kind === 'refund' ? 'Refund to' : 'Sale by'} @{p.user}
          </b>
          <small>
            {p.title ?? (p.twice ? 'Extra payment' : 'Payment for a canceled order')} · {p.code}
            {p.kind === 'seller' && (p.mode === 'escrow' ? ' · escrow' : ' · direct buy')}
          </small>
          {p.to ? (
            <a href={addressLink(p.to)} target="_blank" rel="noreferrer" title={p.to}>
              {shortAddress(p.to)}
            </a>
          ) : (
            <small>No USDT wallet added yet. They see a reminder in their account.</small>
          )}
        </div>
        <div className="pay1__side">
          <Chip tone={tone}>{label}</Chip>
          {p.state === 'due' && p.to && (
            <button type="button" className={'adm-btn ' + (open ? 'adm-btn--ghost' : 'adm-btn--primary')} aria-expanded={open} disabled={busy} onClick={() => setOpen(!open)}>
              {open ? 'Close' : 'Send'}
            </button>
          )}
          {p.state === 'sent' && p.sentAt && <small>{at(p.sentAt)}</small>}
        </div>
      </div>
      {p.failed && p.state === 'due' && (
        <p className="paynote paynote--warn">
          <Icon name="alert" size={17} /> <span>The last transfer failed on the chain, so no USDT left your wallet. You can send it again.</span>
        </p>
      )}
      {p.walletChangedAt && (open || p.state === 'sending') && (
        <p className="paynote paynote--warn">
          <Icon name="alert" size={17} /> <span>@{p.user} added or changed this wallet on {at(p.walletChangedAt)}. If you weren’t expecting that, ask them before you send.</span>
        </p>
      )}
      {p.state === 'due' && open && p.to && (
        <div className="pay1__send">
          <Fee p={p} />
          <div className="pay1__do">
            {site ? (
              <button type="button" className="adm-btn adm-btn--primary" disabled={busy} onClick={sendNow}>
                <Icon name="send" size={16} /> {busy ? 'Sending…' : 'Send now'}
              </button>
            ) : (
              <button type="button" className="adm-btn adm-btn--primary" disabled={busy} onClick={() => step(() => adminApi.startPayout(p.id))}>
                <Icon name="phone" size={16} /> Send from my phone
              </button>
            )}
          </div>
          {!site && <small>Set up the site’s wallet under Setup, and this becomes one press.</small>}
        </div>
      )}
      {p.state === 'sending' && p.to && <Sending p={p} own={Boolean(site && p.from === site)} busy={busy} step={step} putBack={putBack} />}
      {p.state === 'sent' && p.txHash && (
        <p className="paynote">
          <Icon name="check" size={17} />
          <span>
            {p.sponsored ? 'Network fee: ₹0, sponsored' : p.feeBnb !== null && `Network fee: ${bnb(p.feeBnb)}`}
            {p.gas && `. ₮${p.gas} was taken off for it.`}
          </span>
          <a href={txLink(p.txHash)} target="_blank" rel="noreferrer">
            See it on BscScan
          </a>
        </p>
      )}
    </li>
  )
}

/** What the transfer will cost, asked fresh each time the box opens. */
function Fee({ p }: { p: AdminPayout }) {
  const { handle } = useAdmin()
  const [fee, setFee] = useState<{ bnb: number; possible: boolean; bnbInr: number; gas: string; net: string } | null>(null)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    let gone = false
    adminApi.payoutFee(p.id).then(
      (f) => !gone && setFee(f),
      (e) => !gone && setProblem(handle(e)),
    )
    return () => {
      gone = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.id])
  return (
    <div className="payfee">
      {fee ? (
        <dl>
          <div>
            <dt>Owed after your fee</dt>
            <dd>₮{p.amount}</dd>
          </div>
          <div>
            <dt>Network fee, paid by @{p.user}</dt>
            <dd>−₮{fee.gas}</dd>
          </div>
          <div>
            <dt>@{p.user} gets</dt>
            <dd>₮{fee.net}</dd>
          </div>
        </dl>
      ) : (
        <b>{problem || '…'}</b>
      )}
      {fee && (
        <small>
          The wallet pays the network about {cost(fee.bnb, fee.bnbInr)}, and ₮{fee.gas} of this payment stays with you for it.
        </small>
      )}
      {fee && !fee.possible && <small className="payfee__bad">There isn’t enough USDT in the wallet for this transfer right now.</small>}
    </div>
  )
}

/** Started: send it from the phone, name the transaction by hand, or put it back. */
function Sending({ p, own, busy, step, putBack }: { p: AdminPayout; /** the site sent it and follows it by itself */ own: boolean; busy: boolean; step: (fn: () => Promise<unknown>) => Promise<void>; putBack: () => void }) {
  const [hash, setHash] = useState('')
  if (p.txHash)
    return (
      <p className="paynote">
        <Icon name="clock" size={17} /> <span>Sent. Waiting for BNB Smart Chain to confirm it, usually a few seconds.</span>
        <a href={txLink(p.txHash)} target="_blank" rel="noreferrer">
          See it on BscScan
        </a>
        {!own && (
          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" disabled={busy} onClick={putBack}>
            It didn’t go through
          </button>
        )}
      </p>
    )
  return (
    <div className="pay1__phone">
      <div className="pay1__qr">
        <Qr text={trustLink(p.to!, p.amount)} label="QR code that opens this transfer in Trust Wallet" />
        <small>Scan with your phone’s camera. Trust Wallet opens with the address and amount filled in.</small>
      </div>
      <div className="pay1__steps">
        <a className="adm-btn adm-btn--primary pay1__app" href={trustLink(p.to!, p.amount)} rel="noreferrer">
          <Icon name="wallet" size={16} /> Open Trust Wallet
        </a>
        <CopyRow label="Send exactly" value={p.amount} shown={`₮${p.amount}`} copy="Copy" copied="Copied" strong />
        <CopyRow label={`To @${p.user}, USDT on BNB Smart Chain (BEP20)`} value={p.to!} copy="Copy" copied="Copied" />
        <p>Check both in Trust Wallet before you approve. This page notices the transfer by itself.</p>
        <details>
          <summary>I sent it, but nothing happens</summary>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void step(() => adminApi.payoutSent(p.id, hash))
            }}
          >
            <label className="adm-field">
              <span>Transaction ID (hash)</span>
              <input value={hash} onChange={(e) => setHash(e.target.value.trim())} required placeholder="0x…" spellCheck={false} autoComplete="off" />
            </label>
            <button type="submit" className="adm-btn adm-btn--ghost" disabled={busy}>
              Check it
            </button>
          </form>
        </details>
        <button type="button" className="adm-btn adm-btn--ghost" disabled={busy} onClick={putBack}>
          I didn’t send it
        </button>
      </div>
    </div>
  )
}

/* ----------------------------- Money coming in ---------------------------- */

const paymentChip: Record<AdminPayment['state'], [Tone, string]> = {
  waiting: ['info', 'Looking it up'],
  review: ['wait', 'Check needed'],
  paid: ['good', 'Paid'],
  late: ['mute', 'Goes back'],
}

/** Money that fits no order by its amount. It stays out of "yours to take out" until you decide. */
function Stray({ x, reload }: { x: StrayPayment; reload: () => unknown }) {
  const { busy, run } = useAction(reload)
  const sendBack = async () => {
    const code = await askReason({
      title: `Send ₮${x.amount} back to a buyer?`,
      body: `Ask the buyer for their order code and the wallet they paid from, and compare it with ${shortAddress(x.from)}.${x.code ? ` The buyer of ${x.code} once said this transfer is theirs.` : ''} It goes to the USDT wallet in their profile.`,
      reason: 'Order code',
      confirm: 'Add to refunds',
    })
    if (code) await run('back', () => adminApi.decideStray(x.id, code), 'Refund added to your list')
  }
  const mine = async () => {
    if (await ask({ title: `Is ₮${x.amount} your own money?`, body: 'Choose this for USDT you put into the wallet yourself. It then counts as yours to take out.', confirm: 'It’s mine' })) await run('mine', () => adminApi.decideStray(x.id, null), 'Counted as yours')
  }
  return (
    <li className="pay1">
      <div className="pay1__main">
        <div className="pay1__amount">
          <b>₮{x.amount}</b>
          <small>No order asks for this</small>
        </div>
        <div className="pay1__who">
          <b>From {shortAddress(x.from)}</b>
          {x.code && <small>Named by the buyer of {x.code}</small>}
          <a href={txLink(x.txHash)} target="_blank" rel="noreferrer">
            See it on BscScan
          </a>
        </div>
        <div className="pay1__side">
          <Chip tone="wait">Check needed</Chip>
          <small>{at(x.at)}</small>
        </div>
      </div>
      <div className="pay1__send">
        <p>A buyer may have sent a wrong amount. If they paste the transaction ID on their order page, you can accept it as paid there.</p>
        <div className="pay1__do">
          <button type="button" className="adm-btn adm-btn--primary" disabled={Boolean(busy)} onClick={sendBack}>
            Send back to a buyer
          </button>
          <button type="button" className="adm-btn adm-btn--ghost" disabled={Boolean(busy)} onClick={mine}>
            It’s my own money
          </button>
        </div>
      </div>
    </li>
  )
}

function Incoming({ p, reload }: { p: AdminPayment; reload: () => unknown }) {
  const { busy, run } = useAction(reload)
  const { toast } = useStore()
  const [tone, label] = paymentChip[p.state]
  const decide = async (d: 'accept' | 'refund' | 'dismiss', title: string, body: string, confirm: string, done: string) => {
    if (!(await ask({ title, body, confirm }))) return
    await run(
      d,
      async () => {
        const { state } = await adminApi.reviewPayment(p.id, d)
        if (d === 'accept' && state !== 'paid') toast({ title: 'The order was canceled and can’t be filled any more', body: 'The money goes back to the buyer instead.', tone: 'error' })
      },
      done,
    )
  }
  return (
    <li className="pay1">
      <div className="pay1__main">
        <div className="pay1__amount">
          <b>₮{p.received ?? p.amount}</b>
          <small>{rupees(p.inr)}</small>
        </div>
        <div className="pay1__who">
          <b>From @{p.buyer}</b>
          <small>Order {p.code}</small>
          {p.txHash && (
            <a href={txLink(p.txHash)} target="_blank" rel="noreferrer">
              See it on BscScan
            </a>
          )}
        </div>
        <div className="pay1__side">
          <Chip tone={tone}>{label}</Chip>
          <small>{at(p.at)}</small>
        </div>
      </div>
      {p.state === 'review' && (
        <div className="pay1__send">
          <p>
            The order asks for ₮{p.amount}, but ₮{p.received} arrived. The buyer says this transfer is theirs, so check with them if you aren’t sure.
          </p>
          <div className="pay1__do">
            <button type="button" className="adm-btn adm-btn--primary" disabled={Boolean(busy)} onClick={() => decide('accept', 'Accept this as full payment?', `₮${p.received} counts as the whole price, and the seller is told to deliver.`, 'Accept', 'Decision saved')}>
              Accept as paid
            </button>
            <button type="button" className="adm-btn adm-btn--ghost" disabled={Boolean(busy)} onClick={() => decide('refund', 'Cancel the order and refund?', `₮${p.received} is added to your list of payments to send back to @${p.buyer}.`, 'Cancel and refund', 'Refund added to your list')}>
              Refund
            </button>
            <button type="button" className="adm-btn adm-btn--ghost" disabled={Boolean(busy)} onClick={() => decide('dismiss', 'Not this buyer’s money?', 'The order goes back to waiting for payment, and the buyer is told.', 'Not theirs', 'Order is waiting for payment again')}>
              Not theirs
            </button>
          </div>
        </div>
      )}
    </li>
  )
}
