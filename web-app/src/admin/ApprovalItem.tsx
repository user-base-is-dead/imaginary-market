import { useEffect, useState } from 'react'
import { call } from '../api'
import type { AdminCategoryRequest } from '../api/types'
import Photo from '../components/Photo'
import { smallFirst } from '../components/ProductImage'
import { rupees } from '../lib/format'
import { useAdmin } from './AdminApp'
import './ListingDesk.css'

/* What an approval ticket is about: the listing or the category request, as it stands right now. */

export type Listing = {
  id: string
  title: string
  category: string
  brand: string
  region: string
  platform: string | null
  image: string
  images: string[]
  store: string
  slug: string
  username: string
  status: string
  review_state: string
  review_version: number
  description: string
  delivery: string
  eta: string
  options: { label: string; price: number; stock: number }[] | null
}
export type Item = { listing: Listing | null } | { request: AdminCategoryRequest | null; smtp: boolean }

/** Read again whenever the ticket moves, so the decision is about what the admin sees. */
export function useApproval(kind: 'support' | 'listing' | 'category' | undefined, refId: string | null | undefined, moved: unknown) {
  const { handle } = useAdmin()
  const [item, setItem] = useState<Item>()
  const [error, setError] = useState('')
  const [again, reload] = useState(0)
  useEffect(() => {
    if (!refId || !kind || kind === 'support') return
    const ctrl = new AbortController()
    call<Item>('GET', (kind === 'listing' ? '/admin/listing-review/item/' : '/admin/category-requests/') + refId, undefined, ctrl.signal).then(
      (r) => {
        if (ctrl.signal.aborted) return
        setItem(r)
        setError('')
      },
      (e) => {
        if (!ctrl.signal.aborted) setError(handle(e))
      },
    )
    return () => ctrl.abort()
  }, [kind, refId, moved, again, handle])
  const waiting = item && ('listing' in item ? item.listing?.review_state === 'pending' && item.listing.status === 'draft' : item.request?.status === 'pending')
  return { item, error, waiting: Boolean(waiting), reload: () => reload((n) => n + 1) }
}

export function ApprovalItem({ item }: { item: Item }) {
  if ('request' in item) {
    const r = item.request
    if (!r) return <p className="helpdesk__gone">The seller took this request back.</p>
    return (
      <div className="review-body">
        <dl className="review-facts">
          <dt>Category</dt>
          <dd>
            <b>{r.name}</b>
          </dd>
          <dt>Store</dt>
          <dd>
            <a href={'/store/' + encodeURIComponent(r.store.slug)} target="_blank" rel="noreferrer">
              {r.store.name}
            </a>
          </dd>
          <dt>Why they want it</dt>
          <dd>{r.reason}</dd>
          <dt>What they’ll sell</dt>
          <dd>{r.sells}</dd>
          <dt>Source and delivery</dt>
          <dd>{r.process}</dd>
          {r.links && (
            <>
              <dt>Links</dt>
              <dd>{r.links}</dd>
            </>
          )}
        </dl>
      </div>
    )
  }
  const p = item.listing
  if (!p) return <p className="helpdesk__gone">The seller deleted this listing.</p>
  return (
    <div className="review-body">
      <div className="review-top">
        <span className="review-pic">{p.image && <Photo sources={smallFirst(p.image)} width={64} height={64} />}</span>
        <div>
          <b>{p.title}</b>
          <small>
            <a href={'/store/' + p.slug} target="_blank" rel="noreferrer">
              {p.store}
            </a>{' '}
            · {[p.category, p.brand, p.region, p.platform, p.delivery === 'instant' ? 'Instant delivery' : 'Manual delivery', p.eta].filter(Boolean).join(' · ')}
          </small>
        </div>
      </div>
      {p.images.length > 0 && (
        <div className="review-more">
          {p.images.map((url) => (
            <a key={url} className="review-pic" href={url} target="_blank" rel="noreferrer" aria-label="Open photo">
              <Photo sources={smallFirst(url)} width={48} height={48} />
            </a>
          ))}
        </div>
      )}
      <p>{p.description || 'No description.'}</p>
      {!!p.options?.length && (
        <table className="review-options">
          <tbody>
            {p.options.map((v, i) => (
              <tr key={i}>
                <th scope="row">{v.label}</th>
                <td>{rupees(v.price)}</td>
                <td>{v.stock} in stock</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
