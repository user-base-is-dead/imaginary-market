import { useState } from 'react'
import { useNavigate } from 'react-router'
import { modApi } from '../api'
import type { ModGroup } from '../api/types'
import { useAct } from '../components/AdminTools'
import { ask } from '../components/confirm'
import Icon from '../components/Icon'
import { useTitle } from '../lib/useTitle'
import { PageHead } from './Layout'
import { Chip, Empty, Failed, Filters, Loading, Search, useLoad } from './sections'

/*
 * Every group and channel people made. Their messages are private to the members, so only who
 * runs one and how busy it is shows. Your own chats are the same Chats everybody has.
 */
const time = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

export function Groups() {
  useTitle('Admin · Chats')
  const navigate = useNavigate()
  const { data, error, reload } = useLoad(modApi.panel.groups)
  const { busy, act } = useAct()
  const [filter, setFilter] = useState<'all' | ModGroup['kind'] | 'closed'>('all')
  const [q, setQ] = useState('')
  const all = data?.groups ?? []
  const term = q.trim().replace(/^@/, '').toLowerCase()
  const shown = all.filter(
    (g) => (filter === 'all' || (filter === 'closed' ? g.closed : g.kind === filter)) && [g.name, g.username ?? '', g.owner ?? ''].join(' ').toLowerCase().includes(term),
  )
  const toggle = async (g: ModGroup) => {
    const kind = g.kind === 'channel' ? 'Channel' : 'Group'
    if (!g.closed && !(await ask({ title: `Close “${g.name}”?`, body: 'Nobody can write in it until you open it again. Its messages stay.', confirm: 'Close ' + g.kind, danger: true }))) return
    if (await act(() => modApi.panel.closeGroup(g.id, !g.closed), g.closed ? kind + ' is open again' : kind + ' closed')) void reload()
  }
  return (
    <main id="main" className="adm-page">
      <PageHead
        title="Chats"
        sub="Groups and channels people made. Close one when something is wrong with it. What is said inside is private, so it isn’t shown here."
        actions={
          <button type="button" className="adm-btn adm-btn--ghost" onClick={() => navigate('/admin/site?path=/chats')}>
            <Icon name="chats" size={16} /> Open your own chats
          </button>
        }
      />
      {error && <Failed error={error} retry={reload} />}
      {!data ? (
        !error && <Loading />
      ) : (
        <section className="adm-card adm-card--flush">
          <div className="adm-toolbar">
            <Filters
              value={filter}
              onChange={setFilter}
              options={[
                ['all', 'All', all.length],
                ['group', 'Groups', all.filter((g) => g.kind === 'group').length],
                ['channel', 'Channels', all.filter((g) => g.kind === 'channel').length],
                ['closed', 'Closed', all.filter((g) => g.closed).length],
              ]}
            />
            <Search value={q} onChange={setQ} placeholder="Name or owner" />
          </div>
          {shown.length ? (
            <div className="adm-table-wrap">
              <table className="adm-table" data-view="groups">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Run by</th>
                    <th className="num">People</th>
                    <th className="num">Messages</th>
                    <th>Last active</th>
                    <th>Status</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((g) => (
                    <tr key={g.id}>
                      <td>
                        <b className="adm-strong">{g.name}</b>
                        <br />
                        <small>
                          {g.kind === 'channel' ? 'Channel' : 'Group'}, {g.username ? 'public as @' + g.username : 'private'}
                        </small>
                      </td>
                      <td>{g.owner ? '@' + g.owner : 'Nobody'}</td>
                      <td className="num">{g.people}</td>
                      <td className="num">{g.messages}</td>
                      <td>{time.format(new Date(g.updatedAt))}</td>
                      <td>{g.closed ? <Chip tone="bad">Closed</Chip> : <Chip tone="good">Open</Chip>}</td>
                      <td className="actions">
                        <button type="button" className={'adm-btn adm-btn--sm ' + (g.closed ? 'adm-btn--primary' : 'adm-btn--danger')} disabled={busy} onClick={() => void toggle(g)}>
                          {g.closed ? 'Open again' : 'Close'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty icon="users" title={all.length ? 'Nothing here' : 'No groups yet'} body={all.length ? 'Try another filter or search.' : 'Groups and channels that people make in Chats appear here.'} />
          )}
        </section>
      )}
    </main>
  )
}
