import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { adminApi, type CategoryInput } from '../api'
import { CATEGORY_ICONS, type AdminCategories, type AdminCategory, type AdminCategoryRequest, type CategoryIconName } from '../api/types'
import CategoryIcon from '../components/art/CategoryIcon'
import Icon from '../components/Icon'
import { setCategories, TINTS } from '../lib/categories'
import { num, rupees } from '../lib/format'
import { useTitle } from '../lib/useTitle'
import { useStore } from '../state/store'
import { useAdmin } from './AdminApp'
import { totals, useInsights } from './Insights'
import { PageHead } from './Layout'
import { CategoryRequests } from './market'
import { useInitial } from './seed'
import { Empty, Failed, Loading } from './sections'
import './categories.css'
import { ask } from '../components/confirm'

/*
 * Categories are made here, by the admin. The shop has none until one is created,
 * and shows them in the order set on this page.
 */

const ICON_NAMES: Record<CategoryIconName, string> = {
  box: 'Parcel',
  'gift-cards': 'Gift card',
  'top-ups': 'Lightning',
  accounts: 'Shield',
  'game-keys': 'Key',
  subscriptions: 'Renewal',
  items: 'Chest',
  software: 'Window',
  services: 'Headset',
  creative: 'Pen',
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)

type Draft = CategoryInput & { id: string }
const blank: Draft = { id: '', name: '', short: '', blurb: '', icon: 'box', tint: TINTS[0] }

function Editor({
  open,
  editing,
  request,
  initial,
  onClose,
  onSaved,
}: {
  open: boolean
  /** the category being changed; absent when making a new one */
  editing?: AdminCategory
  /** the seller's request this category answers */
  request?: AdminCategoryRequest
  initial: Draft
  onClose: () => void
  onSaved: (d: AdminCategories, name: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { handle } = useAdmin()
  const [d, setD] = useState<Draft>(initial)
  const [idTouched, setIdTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (open) {
      setD(initial)
      setIdTouched(Boolean(initial.id))
      setError('')
      if (!dialog.current?.open) dialog.current?.showModal()
    } else dialog.current?.close()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((old) => ({ ...old, [k]: v }))
  const address = editing ? editing.id : slug(idTouched ? d.id : d.name)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const input: CategoryInput = { name: d.name, short: d.short, blurb: d.blurb, icon: d.icon, tint: d.tint }
    try {
      if (request) await adminApi.approveCategory(request.id, input)
      const result = request ? await adminApi.categories() : editing ? await adminApi.updateCategory(editing.id, input) : await adminApi.createCategory({ ...input, id: address })
      onSaved(result, d.name.trim())
    } catch (err) {
      setError(handle(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog ref={dialog} className="adm-detail cat-editor" aria-label={editing ? 'Edit category' : request ? 'Approve category' : 'New category'} onClose={onClose}>
      <header className="adm-card__head">
        <h2>{editing ? `Edit ${editing.name}` : request ? 'Approve category' : 'New category'}</h2>
        <button type="button" aria-label="Close" onClick={() => dialog.current?.close()}>
          <Icon name="x" />
        </button>
      </header>
      <form onSubmit={submit} className="cat-form">
        {request && <p className="cat-form__note">Asked for by {request.store.name}. Check the name and look. Once approved, every seller can list in it and it shows in the shop.</p>}
        <div className="cat-form__preview" style={{ ['--tint' as string]: d.tint }}>
          <span className="cat-stage">
            <CategoryIcon icon={d.icon} size={54} />
          </span>
          <span>
            <b>{d.name.trim() || 'Category name'}</b>
            <small>/c/{address || '…'}</small>
          </span>
        </div>

        <label className="adm-field">
          <span>Name</span>
          <input value={d.name} onChange={(e) => set('name', e.target.value)} required minLength={2} maxLength={40} placeholder="e.g. Gift Cards" autoFocus />
        </label>
        <div className="cat-form__row">
          <label className="adm-field">
            <span>Short label</span>
            <input value={d.short} onChange={(e) => set('short', e.target.value)} maxLength={24} placeholder={d.name.trim() || 'Same as the name'} />
          </label>
          <label className="adm-field">
            <span>Address</span>
            <input
              value={address}
              disabled={Boolean(editing || request)}
              onChange={(e) => {
                setIdTouched(true)
                set('id', e.target.value)
              }}
              maxLength={60}
              title={editing ? 'The address can’t change once listings may link to it' : undefined}
            />
          </label>
        </div>
        <label className="adm-field">
          <span>Description</span>
          <textarea value={d.blurb} onChange={(e) => set('blurb', e.target.value)} maxLength={200} rows={2} placeholder="One line shoppers see on the category page" />
        </label>

        <fieldset className="cat-pick">
          <legend>Icon</legend>
          <div className="cat-icons">
            {CATEGORY_ICONS.map((ic) => (
              <button
                key={ic}
                type="button"
                className={d.icon === ic ? 'is-on' : ''}
                aria-pressed={d.icon === ic}
                title={ICON_NAMES[ic]}
                aria-label={ICON_NAMES[ic]}
                onClick={() => set('icon', ic)}
              >
                <CategoryIcon icon={ic} size={30} />
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="cat-pick">
          <legend>Colour</legend>
          <div className="cat-tints">
            {TINTS.map((c) => (
              <button
                key={c}
                type="button"
                className={d.tint === c ? 'is-on' : ''}
                aria-pressed={d.tint === c}
                aria-label={'Colour ' + c}
                style={{ background: c }}
                onClick={() => set('tint', c)}
              />
            ))}
            <label className="cat-tints__custom" title="Any colour">
              <input type="color" value={d.tint} onChange={(e) => set('tint', e.target.value)} aria-label="Pick any colour" />
            </label>
          </div>
        </fieldset>

        {error && (
          <p className="adm-error" role="alert">
            {error}
          </p>
        )}
        <div className="cat-form__actions">
          <button type="button" className="adm-btn adm-btn--ghost" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button type="submit" className="adm-btn adm-btn--primary" disabled={busy}>
            {busy ? 'Saving…' : editing ? 'Save changes' : request ? 'Approve and create' : 'Create category'}
          </button>
        </div>
      </form>
    </dialog>
  )
}

export function Categories() {
  useTitle('Admin · Categories')
  const { handle } = useAdmin()
  const { toast } = useStore()
  const { report } = useInsights()
  const [data, setData] = useState<AdminCategories | null>(useInitial<AdminCategories>() ?? null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [editor, setEditor] = useState<{ editing?: AdminCategory; request?: AdminCategoryRequest; initial: Draft } | null>(null)
  const [answered, setAnswered] = useState(0)

  const apply = (d: AdminCategories) => {
    setData(d)
    setCategories(d.categories)
  }
  const reload = () =>
    adminApi.categories().then(
      (d) => {
        apply(d)
        setError('')
      },
      (e) => setError(handle(e)),
    )
  useEffect(() => {
    void reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function act(key: string, fn: () => Promise<AdminCategories>, done: string) {
    setBusy(key)
    try {
      apply(await fn())
      toast({ title: done, tone: 'success' })
    } catch (e) {
      toast({ title: handle(e), tone: 'error' })
    } finally {
      setBusy('')
    }
  }

  const list = data?.categories ?? []
  const move = (i: number, by: -1 | 1) => {
    const ids = list.map((c) => c.id)
    ;[ids[i], ids[i + by]] = [ids[i + by], ids[i]]
    void act('order', () => adminApi.orderCategories(ids), 'Order saved')
  }
  const remove = async (c: AdminCategory) => {
    if (await ask({ title: `Delete “${c.name}”?`, body: 'This can’t be undone.', confirm: 'Delete', danger: true }))
      void act(c.id, () => adminApi.deleteCategory(c.id), `${c.name} deleted`)
  }
  const create = (initial: Partial<Draft> = {}) => setEditor({ initial: { ...blank, tint: TINTS[list.length % TINTS.length], ...initial } })

  return (
    <main id="main" className="adm-page">
      <PageHead
        title="Categories"
        sub="Sellers list in these. Only you can add one; sellers can ask for it."
        actions={
          <button className="adm-btn adm-btn--primary" onClick={() => create()}>
            <Icon name="plus" size={16} />
            New category
          </button>
        }
      />
      <CategoryRequests
        version={answered}
        onApprove={(request) => setEditor({ request, initial: { ...blank, name: request.name, tint: TINTS[list.length % TINTS.length] } })}
      />
      {error && <Failed error={error} retry={reload} />}
      {!data ? (
        !error && <Loading />
      ) : (
        <>
          {data.orphans.length > 0 && (
            <section className="adm-card cat-orphans" role="status">
              <Icon name="info" size={18} />
              <div>
                <b>Some listings point at categories that don’t exist</b>
                <p>Shoppers can’t browse to these listings by category until you create the category (with the same address) or the seller moves them.</p>
                <ul>
                  {data.orphans.map((o) => (
                    <li key={o.id}>
                      <code>{o.id}</code> · {num(o.listings)} {o.listings === 1 ? 'listing' : 'listings'}
                      <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => create({ id: o.id, name: o.id.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()) })}>
                        Create it
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          )}

          {!list.length ? (
            <section className="adm-card">
              <Empty icon="layers" title="No categories yet" body="Create the first one. Sellers can only list products once at least one category exists." />
              <div className="cat-empty-cta">
                <button className="adm-btn adm-btn--primary" onClick={() => create()}>
                  <Icon name="plus" size={16} />
                  New category
                </button>
              </div>
            </section>
          ) : (
            <section className="adm-card adm-card--flush cat-list">
              <div className="cat-row cat-row--head" aria-hidden="true">
                <span>Category</span>
                <span>Listings</span>
                <span>Live</span>
                <span>In stock</span>
                <span>Units sold</span>
                <span>Paid sales</span>
                <span />
              </div>
              {list.map((c, i) => {
                const t = report ? totals(report, c.id) : null
                return (
                  <div className="cat-row" key={c.id}>
                    <div className="cat-name">
                      <span className="cat-stage" style={{ ['--tint' as string]: c.tint }}>
                        <CategoryIcon icon={c.icon} size={30} />
                      </span>
                      <span>
                        <b>{c.name}</b>
                        <small>
                          /c/{c.id}
                          {c.short !== c.name && ` · “${c.short}”`}
                        </small>
                        {c.blurb && <em>{c.blurb}</em>}
                      </span>
                    </div>
                    <span data-label="Listings">{num(c.listings)}</span>
                    <span data-label="Live">{num(c.live)}</span>
                    <span data-label="In stock">{t ? num(t.units) : '–'}</span>
                    <span data-label="Units sold">{t ? num(t.sold) : '–'}</span>
                    <span data-label="Paid sales">{t ? rupees(t.revenue) : '–'}</span>
                    <div className="cat-actions">
                      <button type="button" className="cat-icon-btn" aria-label={`Move ${c.name} up`} disabled={!i || !!busy} onClick={() => move(i, -1)}>
                        <Icon name="chevronDown" size={16} style={{ transform: 'rotate(180deg)' }} />
                      </button>
                      <button type="button" className="cat-icon-btn" aria-label={`Move ${c.name} down`} disabled={i === list.length - 1 || !!busy} onClick={() => move(i, 1)}>
                        <Icon name="chevronDown" size={16} />
                      </button>
                      <Link className="adm-btn adm-btn--ghost adm-btn--sm" to={'/admin/products?category=' + c.id}>
                        Products
                      </Link>
                      <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => setEditor({ editing: c, initial: { ...c } })}>
                        Edit
                      </button>
                      <button
                        type="button"
                        className="adm-btn adm-btn--danger adm-btn--sm"
                        disabled={busy === c.id}
                        title={c.listings ? 'Move its listings to another category first' : undefined}
                        onClick={() => remove(c)}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                )
              })}
            </section>
          )}
        </>
      )}
      <Editor
        open={Boolean(editor)}
        editing={editor?.editing}
        request={editor?.request}
        initial={editor?.initial ?? blank}
        onClose={() => setEditor(null)}
        onSaved={(d, name) => {
          apply(d)
          toast({ title: editor?.editing ? `${name} saved` : editor?.request ? `${name} is open to everyone` : `${name} created`, tone: 'success' })
          setAnswered((n) => n + 1)
          setEditor(null)
        }}
      />
    </main>
  )
}
