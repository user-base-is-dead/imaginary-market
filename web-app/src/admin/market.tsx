import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { adminApi, call } from '../api'
import type { AdminCategoryRequest, EscrowState, Fees } from '../api/types'
import { ask } from '../components/confirm'
import Icon from '../components/Icon'
import Thread from '../components/Thread'
import { rupees } from '../lib/format'
import { useTitle } from '../lib/useTitle'
import { useStore } from '../state/store'
import { useAdmin } from './AdminApp'
import { PageHead } from './Layout'
import { Chip, Empty, Failed, Filters, Loading, Search, useLoad, type Tone } from './sections'
import './market.css'

/* The marketplace's own rules: category requests, escrow decisions and fees. */

const time = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const at = (iso: string) => time.format(new Date(iso))

/* --------------------------- Category requests --------------------------- */

type Reply = { id: string; kind: 'decline' | 'chat' | 'mail' }

export function CategoryRequests({ version, onApprove }: { version: number; onApprove: (r: AdminCategoryRequest) => void }) {
  const { handle } = useAdmin()
  const { toast } = useStore()
  const { data, error, reload } = useLoad(adminApi.categoryRequests, true, true)
  const [all, setAll] = useState(false)
  const [reply, setReply] = useState<Reply | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (version) void reload()
  }, [version, reload])
  if (error) return <Failed error={error} retry={reload} />
  if (!data?.requests.length) return null
  const waiting = data.requests.filter((r) => r.status === 'pending')
  const shown = all ? data.requests : waiting
  const open = (id: string, kind: Reply['kind']) => {
    setReply({ id, kind })
    setText('')
  }
  const send = async (e: FormEvent, r: AdminCategoryRequest) => {
    e.preventDefault()
    if (!reply || busy) return
    setBusy(true)
    try {
      if (reply.kind === 'decline') await adminApi.declineCategory(r.id, text)
      else if (reply.kind === 'chat') await adminApi.chatAboutCategory(r.id, text)
      else await adminApi.mailAboutCategory(r.id, `Your category request: ${r.name}`, text)
      toast({ title: reply.kind === 'decline' ? 'Request declined' : reply.kind === 'chat' ? 'Sent in support chat' : 'Email sent', body: '@' + r.owner.username, tone: 'success' })
      setReply(null)
      await reload()
    } catch (x) {
      toast({ title: handle(x), tone: 'error' })
    } finally {
      setBusy(false)
    }
  }
  const words = {
    decline: { label: 'Why is it declined? The seller sees this.', send: 'Decline request', hint: 'e.g. This fits in Services. Please list it there.' },
    chat: { label: 'Message to the seller. It opens a support chat with them.', send: 'Send in chat', hint: 'What would you like to know?' },
    mail: { label: 'Email to the seller', send: 'Send email', hint: 'What would you like to know?' },
  }
  return (
    <section className="adm-card creq" aria-label="Category requests">
      <header className="adm-card__head">
        <h2>
          Category requests {waiting.length > 0 && <span className="adm-apps__n">{waiting.length}</span>}
        </h2>
        {data.requests.length > waiting.length && (
          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => setAll(!all)}>
            {all ? 'Only waiting' : `Show answered (${data.requests.length - waiting.length})`}
          </button>
        )}
      </header>
      {!shown.length && <p className="creq__none">No requests waiting for you.</p>}
      <ul>
        {shown.map((r) => (
          <li key={r.id}>
            <div className="creq__who">
              <b>{r.name}</b>
              {r.status !== 'pending' && <Chip tone={r.status === 'approved' ? 'good' : 'bad'}>{r.status === 'approved' ? 'Approved' : 'Declined'}</Chip>}
              <small>
                <a href={'/store/' + encodeURIComponent(r.store.slug)} target="_blank" rel="noreferrer">
                  {r.store.name}
                </a>{' '}
                · @{r.owner.username} · {at(r.createdAt)}
              </small>
            </div>
            <dl>
              <div>
                <dt>Why they want it</dt>
                <dd>{r.reason}</dd>
              </div>
              <div>
                <dt>What they’ll sell</dt>
                <dd>{r.sells}</dd>
              </div>
              <div>
                <dt>Source and delivery</dt>
                <dd>{r.process}</dd>
              </div>
              {r.links && (
                <div>
                  <dt>Links</dt>
                  <dd>{r.links}</dd>
                </div>
              )}
              {r.note && (
                <div>
                  <dt>Your reason</dt>
                  <dd>{r.note}</dd>
                </div>
              )}
            </dl>
            {reply?.id === r.id ? (
              <form className="creq__reply" onSubmit={(e) => send(e, r)}>
                <label className="adm-field">
                  <span>{words[reply.kind].label}</span>
                  <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} required minLength={5} maxLength={reply.kind === 'decline' ? 500 : 2000} placeholder={words[reply.kind].hint} autoFocus />
                </label>
                <div className="creq__do">
                  <button type="submit" className={'adm-btn adm-btn--' + (reply.kind === 'decline' ? 'danger' : 'primary')} disabled={busy}>
                    {busy ? 'Sending…' : words[reply.kind].send}
                  </button>
                  <button type="button" className="adm-btn adm-btn--ghost" disabled={busy} onClick={() => setReply(null)}>
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <div className="creq__do">
                {r.status === 'pending' && (
                  <>
                    <button type="button" className="adm-btn adm-btn--primary" onClick={() => onApprove(r)}>
                      <Icon name="check" size={16} /> Approve
                    </button>
                    <button type="button" className="adm-btn adm-btn--danger" onClick={() => open(r.id, 'decline')}>
                      Decline
                    </button>
                  </>
                )}
                {r.threadId ? (
                  <Link className="adm-btn adm-btn--ghost" to={'/admin/support?thread=' + r.threadId}>
                    <Icon name="chat" size={16} /> Open chat
                  </Link>
                ) : (
                  <button type="button" className="adm-btn adm-btn--ghost" onClick={() => open(r.id, 'chat')}>
                    <Icon name="chat" size={16} /> Chat
                  </button>
                )}
                <button type="button" className="adm-btn adm-btn--ghost" disabled={!data.smtp} title={data.smtp ? r.owner.email : 'Email isn’t set up on this server'} onClick={() => open(r.id, 'mail')}>
                  <Icon name="mail" size={16} /> Email
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

/* --------------------------------- Escrow -------------------------------- */

interface EscrowRow {
  id: string
  code: string
  title: string
  store: string
  buyer: string
  status: string
  total: number
  checkNote: string
  fees: number
  buyerPaid: number
  payout: number
  escrow: EscrowState
  releaseAt: string | null
  disputeReason: string | null
  settleNote: string | null
  settledAt: string | null
  deliveryNote: string | null
  paidAt: string | null
  count: number
}
type Group = 'all' | 'disputed' | 'held' | 'settled'
const GROUPS: Group[] = ['disputed', 'held', 'settled', 'all']
const groupOf = (r: EscrowRow): Group => (r.escrow === 'held' || r.escrow === 'disputed' ? r.escrow : 'settled')
const STATE: Record<EscrowState, [Tone, string]> = {
  disputed: ['bad', 'Needs your decision'],
  held: ['wait', 'Money held'],
  released: ['good', 'Released to seller'],
  refunded: ['mute', 'Refunded'],
}
const stateOf = (r: EscrowRow) => STATE[r.escrow]

export function Escrow() {
  useTitle('Admin · Escrow')
  const { data, error, reload } = useLoad(() => call<{ rows: EscrowRow[] }>('GET', '/admin/escrow'))
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState('')
  const f = GROUPS.find((g) => g === params.get('f')) ?? 'disputed'
  const rows = data?.rows ?? []
  const item = rows.find((r) => r.id === params.get('item'))
  const n = (g: Group) => rows.filter((r) => groupOf(r) === g).length
  const shown = rows.filter((r) => (f === 'all' || groupOf(r) === f) && [r.code, r.title, r.store, r.buyer].join(' ').toLowerCase().includes(q.trim().toLowerCase()))
  const back = () => setParams(f === 'disputed' ? {} : { f })
  return (
    <main className="adm-page" id="main">
      <PageHead title="Escrow" sub="Only escrow orders. Direct buys are under Orders." />
      {error && <Failed error={error} retry={reload} />}
      {!data ? (
        !error && <Loading />
      ) : item ? (
        <EscrowItem key={item.id} item={item} onBack={back} onDone={reload} />
      ) : (
        <section className="adm-card adm-card--flush">
          <div className="adm-toolbar">
            <Filters<Group>
              value={f}
              onChange={(g) => setParams(g === 'disputed' ? {} : { f: g }, { replace: true })}
              options={[
                ['disputed', 'Needs decision', n('disputed')],
                ['held', 'Held', n('held')],
                ['settled', 'Settled', n('settled')],
                ['all', 'All escrow', rows.length],
              ]}
            />
            <Search placeholder="Order, product, store or buyer" value={q} onChange={setQ} />
          </div>
          {shown.length ? (
            <ul className="esc-list">
              {shown.map((r) => {
                const [tone, label] = stateOf(r)
                return (
                  <li key={r.id}>
                    <button type="button" onClick={() => setParams({ ...(f !== 'disputed' && { f }), item: r.id })}>
                      <span className="esc-list__what">
                        <b>{r.title}</b>
                        <small>
                          {r.code} · @{r.buyer} from {r.store}
                        </small>
                      </span>
                      <Chip tone={tone}>{label}</Chip>
                      <span className="esc-list__sum">{rupees(r.total)}</span>
                      <span className="esc-list__talk">{r.count > 0 && <><Icon name="chat" size={15} /> {r.count}</>}</span>
                      <Icon name="chevronRight" size={16} />
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <Empty
              icon="shieldCheck"
              title={!rows.length ? 'No escrow orders yet' : f === 'disputed' && !q ? 'Nothing to decide' : 'Nothing here'}
              body={!rows.length ? 'Paid escrow orders show up here.' : f === 'disputed' && !q ? 'When a buyer reports a problem with an escrow order, it shows here.' : 'Try another filter or search.'}
            />
          )}
        </section>
      )}
    </main>
  )
}

function EscrowItem({ item, onBack, onDone }: { item: EscrowRow; onBack: () => void; onDone: () => unknown }) {
  const { handle } = useAdmin()
  const { toast } = useStore()
  const [decision, setDecision] = useState<'release' | 'refund' | ''>('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [tone, label] = stateOf(item)
  const open = item.escrow === 'held' || item.escrow === 'disputed'
  const settle = async (e: FormEvent) => {
    e.preventDefault()
    if (!decision || busy) return
    const release = decision === 'release'
    const sure = await ask({
      title: release ? `Pay ${rupees(item.payout)} to ${item.store}?` : `Refund ${rupees(item.buyerPaid)} to @${item.buyer}?`,
      body: 'This decision is final. Buyer and seller both see your reason. USDT then waits for you in Payments, to be sent.',
      confirm: release ? 'Pay the seller' : 'Refund the buyer',
      danger: !release,
    })
    if (!sure) return
    setBusy(true)
    try {
      await adminApi.settleEscrow(item.id, decision, note)
      toast({ title: release ? 'Released to the seller' : 'Marked as refunded', body: item.code, tone: 'success' })
      await onDone()
    } catch (x) {
      toast({ title: handle(x), tone: 'error' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button type="button" className="adm-btn adm-btn--ghost esc-back" onClick={onBack}>
        <Icon name="chevronLeft" size={16} /> Escrow orders
      </button>
      <div className="esc">
        <section className="adm-card esc__main">
          <header>
            <div>
              <h2>{item.title}</h2>
              <p>
                {item.code} · @{item.buyer} from {item.store}
              </p>
            </div>
            <Chip tone={tone}>{label}</Chip>
          </header>
          {item.disputeReason && (
            <div className="esc__say esc__say--bad">
              <b>The buyer’s problem</b>
              <p>{item.disputeReason}</p>
            </div>
          )}
          {item.checkNote && (
            <div className="esc__say">
              <b>The buyer asked you to check</b>
              <p>{item.checkNote}</p>
            </div>
          )}
          {item.deliveryNote && (
            <div className="esc__say">
              <b>What the seller delivered</b>
              <p>{item.deliveryNote}</p>
            </div>
          )}
          {item.settleNote && (
            <div className="esc__say">
              <b>The decision{item.settledAt ? ` · ${at(item.settledAt)}` : ''}</b>
              <p>{item.settleNote}</p>
            </div>
          )}
          <h3>Chat with buyer and seller</h3>
          <Thread id={item.id} />
        </section>
        <aside className="esc__side">
          <section className="adm-card esc__money">
            <h3>Money</h3>
            <dl>
              <div>
                <dt>Item price</dt>
                <dd>{rupees(item.total)}</dd>
              </div>
              <div>
                <dt>Buyer paid</dt>
                <dd>{rupees(item.buyerPaid)}</dd>
              </div>
              <div>
                <dt>Seller gets</dt>
                <dd>{rupees(item.payout)}</dd>
              </div>
              <div>
                <dt>Your fees, both sides</dt>
                <dd>{rupees(item.fees)}</dd>
              </div>
            </dl>
            <p>
              {item.escrow === 'held'
                ? item.releaseAt
                  ? `Released to the seller on ${at(item.releaseAt)} if the buyer reports nothing.`
                  : 'Waiting for the seller to deliver.'
                : item.escrow === 'disputed'
                  ? 'Stays held until you decide.'
                  : 'Settled.'}
            </p>
          </section>
          {open && (
            <form className="adm-card esc__decide" onSubmit={settle}>
              <h3>Your decision</h3>
              <label className="esc__pick">
                <input type="radio" name="decision" checked={decision === 'release'} onChange={() => setDecision('release')} />
                <span>
                  <b>Pay the seller</b>
                  <small>The item matches its listing</small>
                </span>
              </label>
              <label className="esc__pick">
                <input type="radio" name="decision" checked={decision === 'refund'} onChange={() => setDecision('refund')} />
                <span>
                  <b>Refund the buyer</b>
                  <small>Not delivered, or not as described</small>
                </span>
              </label>
              <label className="adm-field">
                <span>Reason, shown to both</span>
                <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} required minLength={5} maxLength={1000} placeholder="What you checked and why you decided this" />
              </label>
              <button type="submit" className="adm-btn adm-btn--primary" disabled={!decision || note.trim().length < 5 || busy}>
                {busy ? 'Saving…' : 'Settle'}
              </button>
            </form>
          )}
        </aside>
      </div>
    </>
  )
}

/* ---------------------------------- Fees --------------------------------- */

export function FeeSettings({ onSaved }: { onSaved?: () => unknown }) {
  // Not live: a refresh would overwrite what you are typing.
  const { data, error, reload } = useLoad(adminApi.fees, false, true)
  const { handle } = useAdmin()
  const { toast } = useStore()
  const [form, setForm] = useState<{ marketPct: string; escrowPct: string; releaseHours: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const fill = (f: Fees) => setForm({ marketPct: String(f.marketPct), escrowPct: String(f.escrowPct), releaseHours: String(f.releaseHours) })
  useEffect(() => {
    if (data) fill(data)
  }, [data])
  if (error) return <Failed error={error} retry={reload} />
  if (!form) return <Loading />
  const m = Number(form.marketPct) || 0
  const x = Number(form.escrowPct) || 0
  const half = (pct: number) => Math.round((1000 * pct) / 200)
  const direct = half(m)
  const escrow = half(m) + half(x)
  const save = async (e: FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      fill(await adminApi.saveFees({ marketPct: m, escrowPct: x, releaseHours: Number(form.releaseHours) }))
      toast({ title: 'Fees saved', body: 'New orders use them from now on', tone: 'success' })
      void onSaved?.()
    } catch (err) {
      toast({ title: handle(err), tone: 'error' })
    } finally {
      setSaving(false)
    }
  }
  const input = (k: keyof typeof form, label: string, unit: string, props: { min: number; max: number; step: number }) => (
    <label className="adm-field">
      <span>{label}</span>
      <span className="fee-input">
        <input type="number" inputMode="decimal" required {...props} value={form[k]} disabled={saving} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
        <i>{unit}</i>
      </span>
    </label>
  )
  return (
    <form className="adm-card adm-setting" onSubmit={save}>
      <div className="adm-setting__text">
        <h2>Fees and escrow</h2>
        <p>Percentages are for the whole sale. Buyer and seller each pay half. Orders already placed keep their fees.</p>
      </div>
      <div className="adm-setting__controls">
        <div className="fee-row">
          {input('marketPct', 'Marketplace fee', '%', { min: 0, max: 30, step: 0.1 })}
          {input('escrowPct', 'Extra for escrow', '%', { min: 0, max: 30, step: 0.1 })}
          {input('releaseHours', 'Time to check', 'hours', { min: 1, max: 720, step: 1 })}
        </div>
        <table className="fee-demo">
          <caption>On a {rupees(1000)} sale</caption>
          <thead>
            <tr>
              <th />
              <th>Buyer pays</th>
              <th>Seller gets</th>
              <th>You earn</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Direct buy</th>
              <td>{rupees(1000 + direct)}</td>
              <td>{rupees(1000 - direct)}</td>
              <td>{rupees(2 * direct)}</td>
            </tr>
            <tr>
              <th scope="row">Escrow</th>
              <td>{rupees(1000 + escrow)}</td>
              <td>{rupees(1000 - escrow)}</td>
              <td>{rupees(2 * escrow)}</td>
            </tr>
          </tbody>
        </table>
        <small className="muted">“Time to check” is how long a buyer has after delivery before the seller is paid automatically.</small>
        <div>
          <button type="submit" className="adm-btn adm-btn--primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save fees'}
          </button>
        </div>
      </div>
    </form>
  )
}
