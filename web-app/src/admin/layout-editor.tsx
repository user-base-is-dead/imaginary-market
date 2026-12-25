import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { adminApi } from '../api'
import type { BannerSlide, HomeLayout, SectionId } from '../api/types'
import { useInitial } from './seed'
import type { Device, Crop } from '../api/types'
import { Devices, Studio, sizes, labels } from './Studio'
import { SlideArt, slidesFrom } from '../components/Hero'
import Icon from '../components/Icon'
import { useTitle } from '../lib/useTitle'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import { useAdmin } from './AdminApp'
import { PageHead } from './Layout'
import { Failed, Loading } from './sections'
import './layout-editor.css'
import { ask } from '../components/confirm'

/*
 * Admin → Home layout. Like a page builder: drag sections into order, hide
 * what you don't want, set the banner's fixed height, and upload banner slides
 * with a crop (focus point + zoom) so every slide fills the same frame.
 * Nothing changes on the shop until Save.
 */

const SECTION_INFO: Record<SectionId, [string, string]> = {
  hero: ['Banner', 'The slideshow at the top'],
  following: ['From stores you follow', 'Shown only to signed-in shoppers who follow a store'],
  popular: ['Most purchased', 'The best sellers across every store'],
  deals: ['Top offers', 'Listings with the biggest discounts'],
  budgets: ['Shop by budget', 'Price tiles: up to ₹99, ₹249, …'],
  topups: ['Top up your game', 'A grid of game top-ups'],
  categories: ['Category shelves', 'One shelf per category, in the order set in Categories'],
  newest: ['Newest listings', 'A grid of everything new'],
}

const newId = () => Math.random().toString(36).slice(2, 10)

export function LayoutEditor() {
  useTitle('Admin · Home layout')
  const { handle } = useAdmin()
  const { toast } = useStore()
  const { t } = useLocale()
  const initial = useInitial<{ layout: HomeLayout; defaults: HomeLayout }>()
  const [device, setDevice] = useState<Device>('desktop')
  const [saved, setSaved] = useState<HomeLayout | null>(initial?.layout ?? null)
  const [draft, setDraft] = useState<HomeLayout | null>(initial?.layout ?? null)
  const [defaults, setDefaults] = useState<HomeLayout | null>(initial?.defaults ?? null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState<number | null>(null)

  const load = () =>
    adminApi.layout().then(
      (r) => {
        setSaved(r.layout)
        setDraft(r.layout)
        setDefaults(r.defaults)
        setError('')
      },
      (e) => setError(handle(e)),
    )
  useEffect(() => {
    if (!initial) void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(saved)

  // No browser "Leave site?" popup here on purpose: the site never shows browser popups.

  if (error && !draft)
    return (
      <main className="adm-page" id="main">
        <PageHead title="Home layout" />
        <Failed error={error} retry={load} />
      </main>
    )
  if (!draft || !defaults)
    return (
      <main className="adm-page" id="main">
        <PageHead title="Home layout" />
        <Loading />
      </main>
    )

  const set = (patch: Partial<HomeLayout>) => setDraft({ ...draft, ...patch })
  const move = (from: number, to: number) => {
    if (to < 0 || to >= draft.sections.length || from === to) return
    const next = draft.sections.slice()
    const [it] = next.splice(from, 1)
    next.splice(to, 0, it)
    set({ sections: next })
  }
  const setSection = (i: number, patch: Partial<HomeLayout['sections'][number]>) =>
    set({ sections: draft.sections.map((s, k) => (k === i ? { ...s, ...patch } : s)) })

  const slides = draft.slides
  const setSlide = (i: number, patch: Partial<BannerSlide>) =>
    set({ slides: slides!.map((s, k) => (k === i ? { ...s, ...patch } : s)) })
  const moveSlide = (from: number, to: number) => {
    if (!slides || to < 0 || to >= slides.length) return
    const next = slides.slice()
    const [it] = next.splice(from, 1)
    next.splice(to, 0, it)
    set({ slides: next })
  }
  // Start from the built-in slides, so there's something to edit right away.
  const customize = () =>
    set({
      slides: slidesFrom({ ...draft, slides: null }, t).map((s) => ({
        id: newId(),
        image: s.src,
        title: s.title,
        body: s.body,
        cta: s.cta,
        link: s.link,
        tone: s.tone,
        focusX: 75,
        focusY: 50,
        zoom: 100,
        visible: true,
      })),
    })

  const save = async () => {
    setBusy(true)
    try {
      const r = await adminApi.saveLayout(draft)
      setSaved(r.layout)
      setDraft(r.layout)
      toast({ title: 'Layout saved', body: 'The home page shows it now.', tone: 'success' })
    } catch (e) {
      toast({ title: handle(e), tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="adm-page le" id="main">
      <PageHead
        title="Home layout"
        sub="Preview the shop, adjust product cards and publish changes across screen sizes."
        actions={
          <>
            <a className="adm-btn adm-btn--ghost" href="/" target="_blank" rel="noreferrer">
              <Icon name="arrowUpRight" size={15} /> View home page
            </a>
            <button type="button" className="adm-btn adm-btn--ghost" disabled={!dirty || busy} onClick={() => setDraft(saved)}>
              Cancel
            </button>
            <button type="button" className="adm-btn adm-btn--primary" disabled={!dirty || busy} onClick={save}>
              {busy ? 'Saving…' : 'Save layout'}
            </button>
          </>
        }
      />
      {dirty && (
        <p className="le-unsaved" role="status">
          <Icon name="info" size={15} /> Unsaved changes. The shop still shows the last saved layout.
        </p>
      )}

      <Studio
        layout={draft}
        device={device}
        change={setDevice}
        apply={(v) => set({ devices: { ...draft.devices, [device]: v } })}
      />
      <div className="le-grid">
        {/* ------------------------------ Sections ------------------------------ */}
        <section className="adm-card adm-card--flush">
          <header className="adm-card__head">
            <h2>Sections</h2>
            <button
              type="button"
              className="adm-btn adm-btn--ghost adm-btn--sm"
              onClick={() => set({ sections: defaults.sections })}
            >
              Reset order
            </button>
          </header>
          <p className="le-hint">Drag the handle, or use the arrows. Top of the list is top of the page.</p>
          <ol className="le-sections">
            {draft.sections.map((s, i) => (
              <li
                key={s.id}
                className={`le-sec${s.visible ? '' : ' is-hidden'}${dragging === i ? ' is-drag' : ''}`}
                draggable
                onDragStart={(e) => {
                  setDragging(i)
                  e.dataTransfer.effectAllowed = 'move'
                }}
                onDragOver={(e) => {
                  e.preventDefault()
                  if (dragging !== null && dragging !== i) {
                    move(dragging, i)
                    setDragging(i)
                  }
                }}
                onDragEnd={() => setDragging(null)}
              >
                <span className="le-sec__grip" aria-hidden="true">
                  ⋮⋮
                </span>
                <div className="le-sec__text">
                  <b>{SECTION_INFO[s.id][0]}</b>
                  <small>{SECTION_INFO[s.id][1]}</small>
                  {s.id !== 'hero' && s.id !== 'categories' && s.id !== 'budgets' && s.id !== 'topups' && (
                    <input
                      className="le-sec__title"
                      value={s.title}
                      onChange={(e) => setSection(i, { title: e.target.value })}
                      maxLength={60}
                      placeholder={`Heading (default: ${SECTION_INFO[s.id][0]})`}
                      aria-label={`${SECTION_INFO[s.id][0]} heading`}
                    />
                  )}
                </div>
                <div className="le-sec__tools">
                  <button type="button" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label="Move up">
                    <Icon name="chevronDown" size={16} className="le-up" />
                  </button>
                  <button
                    type="button"
                    onClick={() => move(i, i + 1)}
                    disabled={i === draft.sections.length - 1}
                    aria-label="Move down"
                  >
                    <Icon name="chevronDown" size={16} />
                  </button>
                  <label className="le-switch" title={s.visible ? 'Shown' : 'Hidden'}>
                    <input type="checkbox" checked={s.visible} onChange={(e) => setSection(i, { visible: e.target.checked })} />
                    <span aria-hidden="true" />
                    <em>{s.visible ? 'Shown' : 'Hidden'}</em>
                  </label>
                </div>
              </li>
            ))}
          </ol>
          <div className="le-row">
            <label>
              <span>Products per shelf</span>
              <input
                type="number"
                min={4}
                max={24}
                value={draft.shelfSize}
                onChange={(e) => set({ shelfSize: Math.min(24, Math.max(4, Number(e.target.value) || 4)) })}
              />
            </label>
          </div>
        </section>

        {/* ------------------------------- Banner ------------------------------- */}
        <section className="adm-card">
          <header className="adm-card__head">
            <h2>Banner</h2>
          </header>
          <div className="le-banner">
            <label className="le-range">
              <span>
                Height <b>{draft.bannerHeight}px</b>
              </span>
              <input
                type="range"
                min={180}
                max={600}
                step={10}
                value={draft.bannerHeight}
                onChange={(e) => set({ bannerHeight: Number(e.target.value) })}
              />
              <small>Device-specific heights in Layout preview take priority.</small>
            </label>
          </div>
          <div className="le-banner">
            <h2>Slide crop</h2>
            <Devices device={device} change={setDevice} />
            <p>
              Each slide keeps a separate crop for desktop, iPad and mobile. Choose a device, then drag the focus point below.
            </p>
          </div>
        </section>
      </div>

      {/* ------------------------------- Slides ------------------------------- */}
      <section className="adm-card">
        <header className="adm-card__head">
          <h2>
            Banner slides <small>{slides ? `${slides.filter((s) => s.visible).length} shown` : 'built-in'}</small>
          </h2>
          {slides ? (
            <div className="le-head-tools">
              <button
                type="button"
                className="adm-btn adm-btn--ghost adm-btn--sm"
                onClick={async () => {
                  if (
                    await ask({
                      title: 'Go back to the built-in slides?',
                      body: 'Your own slides are removed when you save.',
                      confirm: 'Use built-in',
                    })
                  )
                    set({ slides: null })
                }}
              >
                Use built-in slides
              </button>
              <button
                type="button"
                className="adm-btn adm-btn--primary adm-btn--sm"
                disabled={slides.length >= 12}
                onClick={() =>
                  set({
                    slides: [
                      ...slides,
                      {
                        id: newId(),
                        image: draft.banners?.sell ?? '/sell.webp',
                        title: 'New slide',
                        body: '',
                        cta: 'Shop now',
                        link: '/',
                        tone: 'dark',
                        focusX: 50,
                        focusY: 50,
                        zoom: 100,
                        visible: true,
                      },
                    ],
                  })
                }
              >
                <Icon name="plus" size={15} /> Add slide
              </button>
            </div>
          ) : null}
        </header>
        {!slides ? (
          <div className="le-builtin">
            <p>
              The shop shows its built-in slides (store owners also get one about running their store), translated into Hindi and Chinese. Make your own to upload images, crop them
              and set the links.
            </p>
            <button type="button" className="adm-btn adm-btn--primary" onClick={customize}>
              <Icon name="edit" size={15} /> Customize slides
            </button>
          </div>
        ) : (
          <ol className="le-slides">
            {slides.map((s, i) => (
              <SlideEditor
                key={s.id}
                slide={s}
                device={device}
                height={
                  draft.devices?.[device]?.height ??
                  (device === 'mobile' ? Math.max(200, Math.min(242, draft.bannerHeight)) : draft.bannerHeight)
                }
                index={i}
                count={slides.length}
                onChange={(p) => setSlide(i, p)}
                onMove={(to) => moveSlide(i, to)}
                onRemove={() => set({ slides: slides.filter((_, k) => k !== i) })}
              />
            ))}
          </ol>
        )}
      </section>
    </main>
  )
}

function SlideEditor({
  slide,
  device,
  height,
  index,
  count,
  onChange,
  onMove,
  onRemove,
}: {
  slide: BannerSlide
  device: Device
  height: number
  index: number
  count: number
  onChange: (p: Partial<BannerSlide>) => void
  onMove: (to: number) => void
  onRemove: () => void
}) {
  const { handle } = useAdmin()
  const { toast } = useStore()
  const [uploading, setUploading] = useState(false)
  const frame = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const crop = slide.crops?.[device] ?? slide
  const adjust = (p: Partial<Crop>) =>
    onChange({ crops: { ...slide.crops, [device]: { focusX: crop.focusX, focusY: crop.focusY, zoom: crop.zoom, ...p } } })

  const upload = async (file: File | undefined) => {
    if (!file) return
    setUploading(true)
    try {
      const { url } = await adminApi.upload(file)
      onChange({ image: url, crops: undefined, focusX: 50, focusY: 50, zoom: 100 })
    } catch (e) {
      toast({ title: handle(e), tone: 'error' })
    } finally {
      setUploading(false)
    }
  }

  // Click or drag on the picture to choose the point that stays in view.
  const aim = (e: ReactPointerEvent) => {
    const r = frame.current!.getBoundingClientRect()
    const x = Math.round(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)))
    const y = Math.round(Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100)))
    adjust({ focusX: x, focusY: y })
  }

  const shown = {
    key: slide.id,
    src: slide.image,
    tone: slide.tone,
    label: slide.title,
    title: slide.title,
    body: slide.body,
    cta: slide.cta,
    link: slide.link,
    crop: { x: crop.focusX, y: crop.focusY, zoom: crop.zoom },
  }

  return (
    <li className={`le-slide${slide.visible ? '' : ' is-hidden'}`}>
      <div className="le-slide__crop">
        <div
          ref={frame}
          className="le-frame"
          style={{ aspectRatio: `${sizes[device] - (device === 'mobile' ? 24 : 64)} / ${height}` }}
          onPointerDown={(e) => {
            dragging.current = true
            e.currentTarget.setPointerCapture(e.pointerId)
            aim(e)
          }}
          onPointerMove={(e) => dragging.current && aim(e)}
          onLostPointerCapture={() => (dragging.current = false)}
          title="Click or drag to set the focus point"
        >
          <SlideArt s={shown} />
          <span className="le-focus" style={{ left: `${crop.focusX}%`, top: `${crop.focusY}%` }} aria-hidden="true" />
        </div>
        <div className="le-crop-tools">
          <label className="le-range le-range--inline">
            <span>
              {labels[device]} · Zoom {crop.zoom}%
            </span>
            <input
              type="range"
              min={100}
              max={300}
              step={5}
              value={crop.zoom}
              onChange={(e) => adjust({ zoom: Number(e.target.value) })}
            />
          </label>
          <button
            type="button"
            className="adm-btn adm-btn--ghost adm-btn--sm"
            onClick={() => adjust({ focusX: 50, focusY: 50, zoom: 100 })}
          >
            Reset crop
          </button>
          <label className="adm-btn adm-btn--ghost adm-btn--sm le-upload">
            <Icon name="image" size={15} /> {uploading ? 'Uploading…' : 'Replace image'}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => upload(e.target.files?.[0])}
              disabled={uploading}
              hidden
            />
          </label>
        </div>
        <small className="le-hint">
          Click or drag the picture to choose what stays in view. PNG, JPG or WebP up to 10 MB, made smaller by itself; wide images (about 1800 × 600) look
          best.
        </small>
      </div>

      <div className="le-slide__fields">
        <div className="le-slide__bar">
          <b>Slide {index + 1}</b>
          <span className="le-gap" />
          <button
            type="button"
            className="le-icon"
            onClick={() => onMove(index - 1)}
            disabled={index === 0}
            aria-label="Move slide up"
          >
            <Icon name="chevronDown" size={16} className="le-up" />
          </button>
          <button
            type="button"
            className="le-icon"
            onClick={() => onMove(index + 1)}
            disabled={index === count - 1}
            aria-label="Move slide down"
          >
            <Icon name="chevronDown" size={16} />
          </button>
          <label className="le-switch">
            <input type="checkbox" checked={slide.visible} onChange={(e) => onChange({ visible: e.target.checked })} />
            <span aria-hidden="true" />
            <em>{slide.visible ? 'Shown' : 'Hidden'}</em>
          </label>
          <button
            type="button"
            className="le-icon le-icon--danger"
            onClick={async () => {
              if (await ask({ title: 'Remove this slide?', confirm: 'Remove', danger: true })) onRemove()
            }}
            aria-label="Remove slide"
          >
            <Icon name="trash" size={16} />
          </button>
        </div>
        <label className="le-field">
          <span>Title</span>
          <input
            value={slide.title}
            onChange={(e) => onChange({ title: e.target.value })}
            maxLength={80}
            placeholder="Leave empty for a picture-only banner"
          />
        </label>
        <label className="le-field">
          <span>Text</span>
          <textarea value={slide.body} onChange={(e) => onChange({ body: e.target.value })} maxLength={200} rows={2} />
        </label>
        <div className="le-two">
          <label className="le-field">
            <span>Button text</span>
            <input value={slide.cta} onChange={(e) => onChange({ cta: e.target.value })} maxLength={40} placeholder="No button" />
          </label>
          <label className="le-field">
            <span>Link</span>
            <input
              value={slide.link}
              onChange={(e) => onChange({ link: e.target.value })}
              maxLength={300}
              placeholder="/c/top-ups"
            />
          </label>
        </div>
        <div className="le-tone" role="radiogroup" aria-label="Text colour">
          <span>Text colour</span>
          {(['dark', 'light'] as const).map((tone) => (
            <button
              key={tone}
              type="button"
              role="radio"
              aria-checked={slide.tone === tone}
              className={slide.tone === tone ? 'is-on' : ''}
              onClick={() => onChange({ tone })}
            >
              {tone === 'dark' ? 'White text (dark picture)' : 'Dark text (light picture)'}
            </button>
          ))}
        </div>
      </div>
    </li>
  )
}
