import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { adminApi, modApi } from '../api'
import type { AdminStore } from '../api/types'
import { suspendStore, useAct } from '../components/AdminTools'
import { countryName } from '../components/PlaceFields'
import { StoreChatId, StoreLog, StoreWrite } from '../components/StoreChat'
import StoreBadges from '../components/StoreBadges'
import { askReason } from '../components/confirm'
import Icon from '../components/Icon'
import { chatId, suspension } from '../lib/storeChat'
import { useTitle } from '../lib/useTitle'
import { useLive } from './live'
import { Chip, Failed, Filters, Loading, useLoad, type Tone } from './sections'
import './SupportInbox.css'

/*
 * One chat per store, apart from customer support: its application, your questions,
 * suspensions and appeals, all under the store's own chat ID.
 */
const time = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const lastAt = (s: AdminStore) => s.applicationMessages.at(-1)?.at ?? s.createdAt
const EVENTS = { approved: 'Store approved', rejected: 'Application turned down', suspended: 'Store suspended', reopened: 'Store open again', answered: 'Marked as answered' } as const

function preview(s: AdminStore) {
  const m = s.applicationMessages.at(-1)
  if (!m) return s.application || 'No messages yet'
  if (m.by === 'event') return EVENTS[m.kind as keyof typeof EVENTS] + (m.text && ': ' + m.text)
  return (m.by === 'admin' ? 'You: ' : '') + m.text
}

function stateOf(s: AdminStore): [Tone, string] {
  if (s.status === 'pending') return ['wait', 'Application']
  if (s.status === 'rejected') return ['bad', 'Turned down']
  if (s.status === 'approved') return ['good', 'Open']
  return suspension(s) === 'appealed' ? ['wait', 'Appeal'] : ['bad', 'Suspended']
}

export function StoreChats() {
  useTitle('Admin · Store chats')
  const { data, error, reload } = useLoad(adminApi.stores)
  const [params, setParams] = useSearchParams()
  const [f, setF] = useState<'all' | 'you' | 'appeals' | 'applications'>('all')
  const [q, setQ] = useState('')
  const stores = data?.stores ?? []
  const active = stores.find((s) => s.id === params.get('store'))
  const inTab = {
    all: () => true,
    you: (s: AdminStore) => s.waiting,
    appeals: (s: AdminStore) => suspension(s) === 'appealed',
    applications: (s: AdminStore) => s.status === 'pending' || s.status === 'rejected',
  }
  const count = (k: keyof typeof inTab) => stores.filter(inTab[k]).length
  const term = q.trim().toLowerCase().replace(/^@/, '')
  const shown = stores
    .filter((s) => inTab[f](s) && (!term || [s.name, s.slug, s.owner, s.ownerUsername, s.ownerEmail, chatId(s.id), s.id].join(' ').toLowerCase().includes(term)))
    .sort((a, b) => Number(b.waiting) - Number(a.waiting) || lastAt(b).localeCompare(lastAt(a)))
  const select = (id?: string) => setParams(id ? { store: id } : {})

  return (
    <main className="adm-page helpdesk" id="main">
      <header className="helpdesk__head">
        <h1>Store chats</h1>
        <Filters
          value={f}
          onChange={setF}
          options={[
            ['all', 'All', count('all')],
            ['you', 'Waiting for you', count('you')],
            ['appeals', 'Appeals', count('appeals')],
            ['applications', 'Applications', count('applications')],
          ]}
        />
      </header>
      {error && <Failed error={error} retry={reload} />}
      {!data ? (
        !error && <Loading />
      ) : (
        <section className={'adm-card helpdesk__desk' + (active ? ' has-active' : '')}>
          <aside className="helpdesk__queue">
            <div className="helpdesk__search">
              <Icon name="search" size={16} />
              <input type="search" aria-label="Find store chats" placeholder="Search store, owner or chat ID" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="helpdesk__rows">
              {shown.map((s) => {
                const [tone, label] = stateOf(s)
                return (
                  <button key={s.id} type="button" className="helpdesk__row" aria-current={active === s} onClick={() => select(s.id)}>
                    <div>
                      <strong>{s.name}</strong>
                      <time>{time.format(new Date(lastAt(s)))}</time>
                    </div>
                    <span>{preview(s)}</span>
                    <div>
                      <span className="helpdesk__ref">
                        {chatId(s.id)} · @{s.ownerUsername}
                      </span>
                      <span className="helpdesk__marks">
                        {s.waiting && <b>New</b>}
                        <Chip tone={tone}>{label}</Chip>
                      </span>
                    </div>
                  </button>
                )
              })}
              {!shown.length && <p className="helpdesk__empty">{term ? 'No matching chats' : f === 'you' ? 'Every store is answered' : f === 'appeals' ? 'No appeals to decide' : f === 'applications' ? 'No open applications' : 'When someone applies for a store, their chat starts here.'}</p>}
            </div>
          </aside>
          {active ? (
            <StoreThread key={active.id} store={active} back={() => select()} reload={reload} />
          ) : (
            <div className="helpdesk__blank">
              <Icon name="store" size={32} />
              <h2>Pick a store</h2>
              <p>Each store has one chat with you: its application, your questions, and any appeal. Customers write in Support chat instead.</p>
            </div>
          )}
        </section>
      )}
    </main>
  )
}

function StoreThread({ store: s, back, reload }: { store: AdminStore; back: () => void; reload: () => unknown }) {
  const { refresh } = useLive()
  const { busy, act } = useAct()
  const [tone, label] = stateOf(s)
  const appeal = suspension(s) === 'appealed'
  const after = () => {
    void reload()
    void refresh()
  }
  const keep = async () => {
    const text = await askReason({ title: `Keep ${s.name} suspended?`, body: 'This answers the appeal. The seller can still write to you, and appeal again.', confirm: 'Keep suspended', danger: true, reason: 'Your answer (the seller sees this)' })
    if (text !== null && (await act(() => adminApi.askStore(s.id, text, s.applicationMessages.length, true), 'Appeal answered'))) after()
  }
  const reopen = async () => (await suspendStore(modApi.panel, act, s)) && after()
  return (
    <section className="helpdesk__thread">
      <header>
        <button className="helpdesk__back" type="button" aria-label="Back to all store chats" onClick={back}>
          <Icon name="chevronLeft" size={20} />
        </button>
        <div>
          <h2>
            {s.name} <StoreBadges store={s} />
          </h2>
          <StoreChatId storeId={s.id} />
        </div>
        <Chip tone={tone}>{label}</Chip>
        {s.waiting && s.status !== 'pending' && !appeal && (
          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" disabled={busy} onClick={async () => (await act(() => adminApi.storeAnswered(s.id), 'Marked as answered')) && after()}>
            <Icon name="check" size={15} /> No reply needed
          </button>
        )}
        <Link className="adm-btn adm-btn--ghost adm-btn--sm" to={(s.status === 'approved' || s.status === 'suspended' ? '/admin/stores?store=' : '/admin/applications?store=') + s.id}>
          {s.status === 'pending' ? 'Approve or reject' : 'Open store'}
        </Link>
      </header>
      <details className="helpdesk__details">
        <summary>
          @{s.ownerUsername} · {s.ownerEmail}
        </summary>
        <dl>
          <dt>Owner</dt>
          <dd>{s.owner}</dd>
          <dt>Store link</dt>
          <dd>/store/{s.slug}</dd>
          <dt>Location</dt>
          <dd>{[s.city, s.region, countryName(s.country, 'en')].filter(Boolean).join(', ') || 'Not given'}</dd>
          <dt>Applied</dt>
          <dd>{time.format(new Date(s.createdAt))} IST</dd>
        </dl>
      </details>
      {s.status === 'suspended' && (
        <div className={'helpdesk__ask' + (appeal ? ' is-open' : '')}>
          <div>
            <b>{appeal ? 'The seller appealed this suspension' : 'This store is suspended'}</b>
            <span>Reason: {s.reviewNote}</span>
          </div>
          {appeal && (
            <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" disabled={busy} onClick={keep}>
              Keep suspended
            </button>
          )}
          <button type="button" className={'adm-btn adm-btn--sm ' + (appeal ? 'adm-btn--primary' : 'adm-btn--ghost')} disabled={busy} onClick={reopen}>
            Open again
          </button>
        </div>
      )}
      <StoreLog application={s.application} entries={s.applicationMessages} side="admin" seller={s.ownerUsername} />
      {s.status === 'rejected' ? (
        <p className="helpdesk__closed">This application was turned down. The chat opens again when the seller sends it once more.</p>
      ) : (
        <StoreWrite
          label="Message to the seller"
          placeholder={appeal ? 'Ask something first, or decide above…' : 'Write to the seller…'}
          action="Send"
          send={async (text) => {
            await adminApi.askStore(s.id, text, s.applicationMessages.length)
            after()
          }}
        />
      )}
    </section>
  )
}
