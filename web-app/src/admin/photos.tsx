import { useCallback, useEffect, useRef, useState } from 'react'
import { adminApi } from '../api'
import type { PhotoGroup, PhotoPage, StoredPhoto } from '../api/types'
import { BigPhoto } from '../components/ChatParts'
import { ask } from '../components/confirm'
import Icon from '../components/Icon'
import Photo from '../components/Photo'
import { useTitle } from '../lib/useTitle'
import { useStore } from '../state/store'
import { useAdmin } from './AdminApp'
import { PageHead } from './Layout'
import { Chip, Empty, Failed, Filters, Loading, Search } from './sections'
import './photos.css'

/*
 * Every picture the site has stored: whose it is, where it shows, and what nobody uses any more.
 * Replaced pictures and day-old photos in Support leave by themselves; this page is for the rest.
 */
const time = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const size = (bytes: number) => (bytes < 1024 * 1024 ? Math.max(bytes ? 1 : 0, Math.round(bytes / 1024)) + ' KB' : (bytes / 1024 / 1024).toFixed(bytes < 100 * 1024 * 1024 ? 1 : 0) + ' MB')
const PLACES: Record<StoredPhoto['uses'][number]['place'], string> = {
  profile: 'Profile picture',
  'profile-cover': 'Profile background',
  store: 'Store picture',
  'store-cover': 'Store background',
  product: 'Product',
  home: 'Home page',
  room: 'Group or channel picture',
  support: 'Support chat',
}
const KINDS: Record<StoredPhoto['kind'], string> = {
  '': 'Found in storage',
  product: 'Product photo',
  avatar: 'Profile or store picture',
  cover: 'Background',
  banner: 'Home page banner',
  chat: 'Chat photo',
}
/** Why nothing shows this picture. */
const why = (p: StoredPhoto) =>
  p.stuck
    ? 'It could not be removed yet. The site keeps trying.'
    : p.state === 'new'
      ? 'Uploaded just now, not saved anywhere yet.'
      : p.kind === ''
        ? 'Nobody on this site uses it.'
        : p.kind === 'chat'
          ? 'Its message is gone.'
          : 'Uploaded but never saved, or taken off.'

export function Photos() {
  useTitle('Admin · Photos')
  const { handle } = useAdmin()
  const { toast } = useStore()
  const [show, setShow] = useState<PhotoGroup>('all')
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  const [page, setPage] = useState<PhotoPage>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<'' | 'check' | 'clean' | 'more' | 'remove'>('')
  const [big, setBig] = useState('')
  const asked = useRef<AbortController | null>(null)
  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(q.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [q])

  const load = useCallback(async () => {
    asked.current?.abort()
    const ctrl = (asked.current = new AbortController())
    try {
      const next = await adminApi.photos(show, term, 0, ctrl.signal)
      if (ctrl.signal.aborted) return
      setPage(next)
      setError('')
      return next
    } catch (e) {
      if (!ctrl.signal.aborted) setError(handle(e))
    }
  }, [show, term, handle])
  const check = async (quiet = false) => {
    setBusy('check')
    try {
      await adminApi.checkPhotos()
      await latest.current()
      if (!quiet) toast({ title: 'The list is up to date', tone: 'success' })
    } catch (e) {
      const title = handle(e)
      if (!quiet) toast({ title, tone: 'error' })
    } finally {
      setBusy('')
    }
  }
  const latest = useRef(load)
  latest.current = load
  const looked = useRef(false)
  useEffect(() => {
    void load().then((p) => {
      // Once an hour is enough to compare the list with the real storage.
      if (!p || looked.current) return
      looked.current = true
      if (!p.storage.checkedAt || Date.now() - Date.parse(p.storage.checkedAt) > 3_600_000) void check(true)
    })
    return () => asked.current?.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load])

  const older = async () => {
    if (!page) return
    setBusy('more')
    try {
      const next = await adminApi.photos(show, term, page.photos.length)
      setPage({ ...next, photos: [...page.photos, ...next.photos.filter((n) => !page.photos.some((p) => p.name === n.name))] })
    } catch (e) {
      toast({ title: handle(e), tone: 'error' })
    } finally {
      setBusy('')
    }
  }
  const remove = async (p: StoredPhoto) => {
    const use = p.uses[0]
    const where = use ? `${PLACES[use.place]}${use.title ? ` “${use.title}”` : ''}` : ''
    const ok = await ask({
      title: 'Delete this photo?',
      body: (use ? `It is in use: ${where}. It disappears there too.` : 'Nothing on the site uses it.') + ' It can’t be brought back.',
      confirm: 'Delete',
      danger: true,
    })
    if (!ok) return
    setBusy('remove')
    try {
      const { gone } = await adminApi.removePhoto(p.name)
      toast(gone ? { title: 'Photo deleted', tone: 'success' } : { title: 'The photo storage did not answer', body: 'The photo is off the site. Removing the file is tried again by itself.', tone: 'error' })
    } catch (e) {
      toast({ title: handle(e), tone: 'error' })
    } finally {
      setBusy('')
      void load()
    }
  }
  const clean = async () => {
    const { n, bytes } = page!.totals.unused
    if (
      !(await ask({
        title: `Delete ${n} unused ${n === 1 ? 'photo' : 'photos'}?`,
        body: `This frees ${size(bytes)}. Photos in use are not touched. If another copy of this site shares the same photo storage, its photos look unused here too.`,
        confirm: 'Delete unused',
        danger: true,
      }))
    )
      return
    setBusy('clean')
    try {
      let removed = 0
      let failed = 0
      for (let more = true; more && !failed; ) {
        const r = await adminApi.cleanPhotos()
        removed += r.removed
        failed += r.failed
        more = r.more
      }
      toast(failed ? { title: `${removed} deleted, ${failed} not yet`, body: 'The rest is tried again by itself.', tone: 'error' } : { title: `${removed} unused ${removed === 1 ? 'photo' : 'photos'} deleted`, tone: 'success' })
    } catch (e) {
      toast({ title: handle(e), tone: 'error' })
    } finally {
      setBusy('')
      void load()
    }
  }

  const head = (
    <PageHead
      title="Photos"
      sub="Whose each picture is, where it is used, and what is wasted."
      actions={
        <button type="button" className="adm-btn adm-btn--ghost" disabled={busy !== ''} onClick={() => check()}>
          <Icon name="refresh" size={16} /> {busy === 'check' ? 'Checking…' : 'Check storage'}
        </button>
      }
    />
  )
  if (!page)
    return (
      <main id="main" className="adm-page">
        {head}
        {error ? <Failed error={error} retry={() => void load()} /> : <Loading />}
      </main>
    )
  const { totals, storage, database } = page
  const tabs: [PhotoGroup, string][] = [
    ['all', 'All'],
    ['unused', 'Unused'],
    ['product', 'Products'],
    ['people', 'Profiles and stores'],
    ['chat', 'Chats'],
    ['home', 'Home page'],
  ]
  return (
    <main id="main" className="adm-page">
      {head}
      {error && <Failed error={error} retry={() => void load()} />}
      <dl className="phs-sums">
        <div>
          <dt>Photos stored</dt>
          <dd>{size(totals.all.bytes)}</dd>
          <small>{totals.all.n} {totals.all.n === 1 ? 'photo' : 'photos'}</small>
        </div>
        <div>
          <dt>Unused</dt>
          <dd>{size(totals.unused.bytes)}</dd>
          <small>{totals.unused.n ? `${totals.unused.n} can be deleted` : 'Nothing is wasted'}</small>
        </div>
        <div>
          <dt>{storage.cloud ? 'Cloudinary this month' : 'Photo storage'}</dt>
          <dd>{storage.plan ? `${storage.plan.used.toFixed(1)} of ${storage.plan.limit}` : storage.cloud ? 'Not known yet' : 'This computer'}</dd>
          <small>{storage.plan ? 'credits used' : storage.checkedAt ? 'Checked ' + time.format(new Date(storage.checkedAt)) : 'Press Check storage'}</small>
        </div>
        <div>
          <dt>Database</dt>
          <dd>{size(database.bytes)}</dd>
          <small>{database.limit ? `of ${size(database.limit)}; photos are not in it` : 'Photos are not in it'}</small>
        </div>
      </dl>
      <section className="adm-card adm-card--flush">
        <div className="adm-toolbar">
          <Filters value={show} onChange={setShow} options={tabs.map(([k, label]) => [k, label, totals[k].n])} />
          <Search value={q} onChange={setQ} placeholder="Username, store or product" />
        </div>
        {show === 'unused' && totals.unused.n > 0 && (
          <div className="phs-clean">
            <p>No page, product or chat uses these. Uploads that were never saved go by themselves after a day.</p>
            <button type="button" className="adm-btn adm-btn--danger" disabled={busy !== ''} onClick={clean}>
              <Icon name="trash" size={16} /> {busy === 'clean' ? 'Deleting…' : `Delete all ${totals.unused.n}`}
            </button>
          </div>
        )}
        {page.photos.length ? (
          <ul className="phs">
            {page.photos.map((p) => (
              <li key={p.name}>
                {p.url ? (
                  <button type="button" className="phs__pic" aria-label="See the whole photo" onClick={() => setBig(p.url!)}>
                    <Photo sources={p.kind === 'product' ? [p.url.replace(/\.webp$/, '-s.webp'), p.url] : [p.url]} loading="lazy" decoding="async" />
                  </button>
                ) : (
                  <div className="phs__pic phs__pic--private">
                    <Icon name="lock" size={20} />
                    <span>Private, so not shown</span>
                  </div>
                )}
                <div className="phs__about">
                  <span className="phs__state">
                    <Chip tone={p.stuck ? 'bad' : p.state === 'used' ? 'good' : p.state === 'new' ? 'mute' : 'wait'}>{p.stuck ? 'Not removed yet' : p.state === 'used' ? 'In use' : p.state === 'new' ? 'Just uploaded' : 'Unused'}</Chip>
                    <small>{size(p.bytes)}</small>
                  </span>
                  {p.uses.length ? (
                    p.uses.map((u, i) => (
                      <p key={i}>
                        <b>{PLACES[u.place]}</b>
                        {u.title &&
                          (u.link ? (
                            <a href={u.link} target="_blank" rel="noreferrer">
                              {u.title}
                            </a>
                          ) : (
                            <span>{u.title}</span>
                          ))}
                      </p>
                    ))
                  ) : (
                    <p>
                      <b>{KINDS[p.kind]}</b>
                      <span>{why(p)}</span>
                    </p>
                  )}
                  {p.more > 0 && <p>and {p.more} more places</p>}
                  <small>
                    {(p.uses[0]?.owner ?? p.by) ? (
                      <a href={'/u/' + (p.uses[0]?.owner ?? p.by)} target="_blank" rel="noreferrer">
                        @{p.uses[0]?.owner ?? p.by}
                      </a>
                    ) : p.kind === 'chat' ? (
                      'A guest'
                    ) : (
                      'Owner not known'
                    )}{' '}
                    · {time.format(new Date(p.createdAt))}
                  </small>
                  {p.expiresAt && !p.stuck && <small>Goes by itself {time.format(new Date(p.expiresAt))}</small>}
                </div>
                <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm phs__del" disabled={busy !== ''} onClick={() => remove(p)}>
                  <Icon name="trash" size={15} /> Delete
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty
            icon="image"
            title={term ? 'No photos match' : show === 'unused' ? 'Nothing is wasted' : 'No photos here yet'}
            body={term ? 'Try another username, store or product.' : show === 'unused' ? 'Every stored photo is in use.' : 'They appear here as people upload them.'}
          />
        )}
        {page.more && (
          <button type="button" className="adm-btn adm-btn--ghost phs-more" disabled={busy !== ''} onClick={older}>
            {busy === 'more' ? 'Loading…' : 'Show more'}
          </button>
        )}
      </section>
      {big && <BigPhoto src={big} close={() => setBig('')} />}
    </main>
  )
}
