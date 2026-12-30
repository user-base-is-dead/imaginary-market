import { useTitle } from '../lib/useTitle'
import { useLiveReload } from './live'
import { PageHead } from './Layout'
import { Empty, Failed, Loading, Search } from './sections'
import { useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { call } from '../api'
import './ListingDesk.css'

type Event = { moderator?: string; id: string; subject: string; detail: string; at: string; username: string; target: string }
const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })

/** Every account, badge, store and listing change. Listing approvals are tickets, in SupportInbox. */
export function ActionHistory() {
  useTitle('Admin · Action history')
  const search = useLocation().search
  const [q, setQ] = useState(() => new URLSearchParams(search).get('q') ?? '')
  const [events, setEvents] = useState<Event[]>([])
  const [revision, reload] = useState(0)
  useLiveReload(() => reload((n) => n + 1))
  const [before, setBefore] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    const ctrl = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const path = '/admin/listing-review/activity?before=' + before + '&q=' + encodeURIComponent(q)
        setEvents((await call<{ rows: Event[] }>('GET', path, undefined, ctrl.signal)).rows)
        setError('')
      } catch (e) {
        if (!ctrl.signal.aborted) setError((e as Error).message)
      } finally {
        if (!ctrl.signal.aborted) setLoading(false)
      }
    }, 220)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [q, revision, before])
  const again = () => reload((n) => n + 1)
  const none = q ? 'Try another search.' : ''
  return (
    <main className="adm-page review-desk" id="main">
      <PageHead
        title="Action history"
        sub="Account, badge, store and listing changes, newest first."
        actions={
          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={again}>
            Refresh
          </button>
        }
      />
      {error && <Failed error={error} retry={again} />}
      {loading ? (
        <Loading />
      ) : (
        <section className="adm-card adm-card--flush">
          <div className="adm-toolbar">
            <Search
              placeholder="Search user, action or reference"
              value={q}
              onChange={(v) => {
                setQ(v)
                setBefore('')
              }}
            />
          </div>
          {events.length ? (
              <ul className="review-list">
                {events.map((e) => (
                  <li key={e.id} className="review-event">
                    <div>
                      <b>{e.subject}</b>
                      <p>{e.detail}</p>
                    </div>
                    <small>
                      {when.format(new Date(e.at))}
                      <br />@{e.username}
                      {e.moderator && ' · by admin @' + e.moderator}
                    </small>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty icon="clock" title={q ? 'Nothing matches' : 'No activity yet'} body={none || 'Changes to accounts, stores, badges and listings show up here.'} />
          )}
          {(before || events.length === 100) && (
            <div className="review-pages">
              {before && (
                <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => setBefore('')}>
                  Latest
                </button>
              )}
              {events.length === 100 && (
                <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => setBefore(String(events.at(-1)!.id))}>
                  Older actions
                </button>
              )}
            </div>
          )}
        </section>
      )}
    </main>
  )
}
