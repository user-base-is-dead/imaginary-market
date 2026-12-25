import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import Icon from './Icon'
import './Select.css'

/*
 * A styled replacement for <select>. A native select's option list is drawn by
 * the OS and can't be styled, so the list here is ours: a popover on desktop
 * and a bottom sheet on phones. It works with the keyboard like a native one:
 * arrows, Home/End, Enter/Space, Escape and type-ahead.
 */

export interface SelectOption<T extends string = string> {
  value: T
  label: string
  /** shorter text for the closed trigger */
  short?: string
  /** small text at the end of the row */
  hint?: string
  /** more words the search box finds it by */
  find?: string
  /** goes before others that match the search just as well */
  first?: boolean
}

interface Props<T extends string> {
  value: T
  options: SelectOption<T>[]
  onChange: (value: T) => void
  /** accessible name; also the title of the phone sheet */
  label: string
  /** small caption above the options in the popover */
  heading?: string
  /** icon at the start of the trigger */
  prefix?: ReactNode
  align?: 'start' | 'end'
  minWidth?: number
  /** on phones, open as a bottom sheet instead of a popover */
  sheet?: boolean
  /** a search box above a long list; this is its placeholder */
  search?: string
  /** said when nothing matches the search */
  none?: string
  /** shown on the button while nothing is chosen */
  empty?: string
  className?: string
}

const plain = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
/** An exact hint first, then names that start with the text, then the ones that only contain it. */
function matching<T extends string>(options: SelectOption<T>[], text: string) {
  const q = plain(text.trim())
  if (!q) return options
  const rank = (o: SelectOption<T>) =>
    o.hint?.replace('+', '') === q.replace('+', '') ? (o.first ? 0 : 1) : [o.label, o.find ?? ''].some((s) => plain(s).startsWith(q)) ? 2 : plain([o.label, o.hint, o.find].join(' ')).includes(q) ? 3 : 4
  return options.filter((o) => rank(o) < 4).sort((a, b) => rank(a) - rank(b))
}

interface Place {
  left: number
  top?: number
  bottom?: number
  width: number
  maxHeight: number
  up: boolean
}

const PHONE = '(max-width: 560px)'
const ROW = 38
/** short enough to stay a popover */
const MAX_H = 480

export default function Select<T extends string>({
  value,
  options: all,
  onChange,
  label,
  heading,
  prefix,
  align = 'start',
  minWidth = 200,
  sheet = false,
  search,
  none,
  empty,
  className = '',
}: Props<T>) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const box = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const options = search ? matching(all, text) : all
  const typed = useRef({ text: '', at: 0 })
  const byMouse = useRef(false)
  const [open, setOpen] = useState(false)
  const [asSheet, setAsSheet] = useState(false)
  const [active, setActive] = useState(0)
  const [place, setPlace] = useState<Place | null>(null)

  // With a search box nothing has to be chosen yet, and the chosen one may be filtered out.
  const at = options.findIndex((o) => o.value === value)
  const selected = search ? at : Math.max(0, at)
  const current = search ? all.find((o) => o.value === value) : options[selected]

  const measure = useCallback(() => {
    const t = trigger.current
    if (!t) return
    const r = t.getBoundingClientRect()
    const vw = document.documentElement.clientWidth
    const vh = window.innerHeight
    const width = Math.min(Math.max(r.width, minWidth), vw - 16)
    const want = Math.min(search ? 340 : MAX_H, all.length * ROW + 24 + (heading ? 30 : 0))
    const below = vh - r.bottom - 14
    const above = r.top - 14
    const up = below < want && above > below
    const left = Math.min(Math.max(8, align === 'end' ? r.right - width : r.left), vw - width - 8)
    setPlace({
      left,
      width,
      up,
      maxHeight: Math.max(140, Math.min(search ? 340 : MAX_H, up ? above : below)),
      ...(up ? { bottom: vh - r.top + 6 } : { top: r.bottom + 6 }),
    })
  }, [align, heading, minWidth, all.length, search])

  const show = (index = selected) => {
    const phone = sheet && window.matchMedia(PHONE).matches
    setAsSheet(phone)
    setText('')
    setActive(Math.max(0, search ? all.findIndex((o) => o.value === value) : index))
    if (!phone) measure()
    setOpen(true)
  }

  /** Closes the list. Focus goes back to the trigger unless something else already took it. */
  const hide = useCallback((restore = true) => {
    const a = document.activeElement
    if (restore && (!a || a === document.body || pop.current?.contains(a))) trigger.current?.focus({ preventScroll: true })
    setOpen(false)
  }, [])

  const choose = (i: number) => {
    const o = options[i]
    if (!o) return
    hide()
    if (o.value !== value) onChange(o.value)
  }

  // while open: focus the list, close on an outside press, follow the trigger on scroll and resize
  useEffect(() => {
    if (!open) return
    // On a phone the keyboard only comes up when the search box is tapped.
    ;(asSheet ? list.current : (box.current ?? list.current))?.focus({ preventScroll: true })
    const onDown = (e: PointerEvent) => {
      const n = e.target as Node
      if (!pop.current?.contains(n) && !trigger.current?.contains(n)) hide(false)
    }
    const onScroll = (e: Event) => {
      if (!asSheet && !list.current?.contains(e.target as Node)) measure()
    }
    const onResize = () => (asSheet ? undefined : measure())
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    const root = document.documentElement
    const prev = root.style.overflow
    if (asSheet) root.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('pointerdown', onDown)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
      if (asSheet) root.style.overflow = prev
    }
  }, [open, asSheet, hide, measure])

  // Keep the highlighted option in view when the keyboard moves it. Under the mouse the list stays where it was scrolled to.
  useLayoutEffect(() => {
    if (byMouse.current) byMouse.current = false
    else if (open) list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [open, active, text])

  const onTriggerKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      show()
    }
  }

  const onListKey = (e: KeyboardEvent<HTMLElement>) => {
    // the list owns the keyboard while it is open (keeps page shortcuts like "/" quiet)
    e.stopPropagation()
    const last = options.length - 1
    // in the search box these keys belong to the text
    if (e.target === box.current && (e.key === ' ' || e.key === 'Home' || e.key === 'End' || e.key.length === 1)) return
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        setActive((a) => Math.min(last, a + 1))
        break
      case 'ArrowUp':
        e.preventDefault()
        setActive((a) => Math.max(0, a - 1))
        break
      case 'Home':
      case 'PageUp':
        e.preventDefault()
        setActive(0)
        break
      case 'End':
      case 'PageDown':
        e.preventDefault()
        setActive(last)
        break
      case 'Enter':
      case ' ':
        e.preventDefault()
        choose(active)
        break
      case 'Escape':
        e.preventDefault()
        hide()
        break
      case 'Tab':
        hide()
        break
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          // type-ahead: jump to the next option starting with what was typed
          const now = Date.now()
          const text = (now - typed.current.at > 700 ? '' : typed.current.text) + e.key.toLowerCase()
          typed.current = { text, at: now }
          const from = text.length === 1 ? active + 1 : active
          for (let k = 0; k < options.length; k++) {
            const i = (from + k) % options.length
            if (options[i].label.toLowerCase().startsWith(text)) {
              setActive(i)
              break
            }
          }
        }
    }
  }

  const listbox = (
    <>
    {search ? (
      <div className="sel-find">
        <Icon name="search" size={15} />
        <input
          ref={box}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setActive(0)
          }}
          onKeyDown={onListKey}
          placeholder={search}
          aria-label={search}
          aria-controls={`${id}-list`}
          aria-activedescendant={options.length ? `${id}-${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
        />
      </div>
    ) : null}
    {search && !options.length ? <p className="sel-none">{none}</p> : null}
    <ul
      ref={list}
      id={`${id}-list`}
      role="listbox"
      tabIndex={-1}
      aria-label={label}
      aria-activedescendant={`${id}-${active}`}
      className="sel-list"
      onKeyDown={onListKey}
    >
      {options.map((o, i) => (
        <li
          key={o.value}
          id={`${id}-${i}`}
          data-i={i}
          role="option"
          aria-selected={i === selected}
          className={`sel-opt${i === active ? ' is-active' : ''}${i === selected ? ' is-selected' : ''}`}
          onPointerMove={() => {
            if (i === active) return
            byMouse.current = true
            setActive(i)
          }}
          onClick={() => choose(i)}
        >
          <span className="sel-opt__label">{o.label}</span>
          {o.hint ? <span className="sel-opt__hint tnum">{o.hint}</span> : null}
          <Icon name="check" size={16} strokeWidth={2.4} className="sel-opt__check" />
        </li>
      ))}
    </ul>
    </>
  )

  const popover = asSheet ? (
    <div ref={pop} className="sel-sheet">
      <div className="sel-sheet__scrim" onClick={() => hide()} aria-hidden="true" />
      <div className={'sel-sheet__panel' + (search ? ' has-find' : '')} role="dialog" aria-modal="true" aria-label={label}>
        <span className="sel-sheet__grip" aria-hidden="true" />
        <div className="sel-sheet__head">
          <b>{label}</b>
          <button type="button" className="sel-sheet__close" onClick={() => hide()} aria-label="Close">
            <Icon name="x" size={16} strokeWidth={2.2} />
          </button>
        </div>
        {listbox}
      </div>
    </div>
  ) : (
    <div
      ref={pop}
      className={`sel-pop${place?.up ? ' is-up' : ''}`}
      style={place ? { left: place.left, top: place.top, bottom: place.bottom, minWidth: place.width, maxHeight: place.maxHeight } : { visibility: 'hidden' }}
    >
      {heading ? <div className="sel-pop__heading eyebrow">{heading}</div> : null}
      {listbox}
    </div>
  )

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={`sel ${className}${open ? ' is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-label={`${label}: ${current?.label ?? ''}`}
        onClick={() => (open ? hide() : show())}
        onKeyDown={onTriggerKey}
      >
        {prefix ? (
          <span className="sel__prefix" aria-hidden="true">
            {prefix}
          </span>
        ) : null}
        <span className="sel__value">{current?.short ?? current?.label ?? empty}</span>
        <Icon name="chevronDown" size={14} className="sel__chev" />
      </button>
      {open ? createPortal(popover, document.body) : null}
    </>
  )
}
