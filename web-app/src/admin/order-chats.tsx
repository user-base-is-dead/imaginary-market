import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { adminApi } from '../api'
import type { AdminOrderChat } from '../api/types'
import Icon from '../components/Icon'
import Thread from '../components/Thread'
import { useTitle } from '../lib/useTitle'
import { PageHead } from './Layout'
import { Chip, Empty, Failed, Filters, Loading, Search, useLoad, type Tone } from './sections'

/*
 * The chat about every bought item: buyer and seller, and you as Imaginary Market. They open one
 * from their order; a reported problem opens one by itself.
 */
const time = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const stateOf = (r: AdminOrderChat): [Tone, string] =>
  r.mode === 'direct' ? ['mute', 'Direct buy'] : r.state === 'disputed' ? ['bad', 'Needs decision'] : r.state === 'held' ? ['wait', 'Escrow, held'] : r.state ? ['good', 'Escrow, settled'] : ['mute', 'Escrow']

export function OrderChats() {
  useTitle('Admin · Order chats')
  const { data, error, reload } = useLoad(adminApi.orderChats)
  const [params, setParams] = useSearchParams()
  const [filter, setFilter] = useState<'all' | 'unread' | 'escrow' | 'direct'>('all')
  const [q, setQ] = useState('')
  const rows = data?.chats ?? []
  const open = rows.find((r) => r.itemId === params.get('item'))
  const head = <PageHead title="Order chats" sub="A buyer and a seller about their order. You can read along and answer as Imaginary Market." />
  if (!data)
    return (
      <main className="adm-page" id="main">
        {head}
        {error ? <Failed error={error} retry={reload} /> : <Loading />}
      </main>
    )
  if (open) {
    const [tone, label] = stateOf(open)
    return (
      <main className="adm-page" id="main">
        {head}
        <button
          type="button"
          className="adm-btn adm-btn--ghost esc-back"
          onClick={() => {
            setParams({})
            void reload()
          }}
        >
          <Icon name="chevronLeft" size={16} /> All order chats
        </button>
        <section className="adm-card ochat">
          <header>
            <div>
              <h2>{open.title}</h2>
              <p>
                {open.code} · @{open.buyer} from {open.store}
              </p>
            </div>
            <Chip tone={tone}>{label}</Chip>
          </header>
          <Thread key={open.itemId} id={open.itemId} />
          {open.mode === 'escrow' && (
            <Link className="adm-btn adm-btn--ghost esc-back" to={'/admin/escrow?item=' + open.itemId}>
              <Icon name="shieldCheck" size={16} /> {open.state === 'disputed' || open.state === 'held' ? 'Decide in Escrow' : 'See it in Escrow'}
            </Link>
          )}
        </section>
      </main>
    )
  }
  const term = q.trim().toLowerCase()
  const shown = rows.filter(
    (r) => (filter === 'all' || (filter === 'unread' ? r.unread > 0 : r.mode === filter)) && (!term || [r.title, r.code, r.buyer, r.store].join(' ').toLowerCase().includes(term)),
  )
  return (
    <main className="adm-page" id="main">
      {head}
      <section className="adm-card">
        <div className="adm-toolbar">
          <Filters
            value={filter}
            onChange={setFilter}
            options={[
              ['all', 'All', rows.length],
              ['unread', 'Unread', rows.filter((r) => r.unread > 0).length],
              ['escrow', 'Escrow', rows.filter((r) => r.mode === 'escrow').length],
              ['direct', 'Direct', rows.filter((r) => r.mode === 'direct').length],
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
                  <button type="button" onClick={() => setParams({ item: r.itemId })}>
                    <span className="esc-list__what">
                      <b>{r.title}</b>
                      <small>
                        {r.code} · @{r.buyer} from {r.store}
                        {r.last !== null && ' · ' + r.last}
                      </small>
                    </span>
                    <Chip tone={tone}>{label}</Chip>
                    <span className="esc-list__talk">{time.format(new Date(r.updatedAt))}</span>
                    <span>{r.unread > 0 && <em className="esc-list__new" aria-label={r.unread + ' unread'} style={{ fontStyle: 'normal' }}>{r.unread}</em>}</span>
                    <Icon name="chevronRight" size={16} />
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <Empty icon="chats" title={rows.length ? 'Nothing here' : 'No order chats yet'} body={rows.length ? 'Try another filter or search.' : 'When a buyer or seller opens the chat of an order, it shows here.'} />
        )}
      </section>
    </main>
  )
}
