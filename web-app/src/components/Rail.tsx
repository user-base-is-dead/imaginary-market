import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useLocale } from '../state/locale'
import Icon from './Icon'
import './Rail.css'

interface Props {
  title: ReactNode
  sub?: ReactNode
  to?: string
  tone?: 'light' | 'dark'
  children: ReactNode
}

/** Horizontal product shelf with edge-aware arrows. Native scroll + snap, no hijacking. */
export default function Rail({ title, sub, to, tone = 'light', children }: Props) {
  const { t } = useLocale()
  const track = useRef<HTMLDivElement>(null)
  const [edge, setEdge] = useState({ start: true, end: false })

  const update = useCallback(() => {
    const el = track.current
    if (!el) return
    setEdge({ start: el.scrollLeft < 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 })
  }, [])

  useEffect(update, [children, update])
  useEffect(() => {
    const el = track.current
    if (!el) return
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [update])

  const by = (dir: 1 | -1) => {
    const el = track.current
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.86, behavior: 'smooth' })
  }

  return (
    <section className={`rail rail--${tone}`}>
      <header className="rail__head">
        <div className="rail__titles">
          <h2 className="rail__title">{title}</h2>
          {sub ? <p className="rail__sub">{sub}</p> : null}
        </div>
        {to ? (
          <Link to={to} className="rail__all">
            {t('View all', 'सभी देखें', '查看全部')}
            <Icon name="chevronRight" size={16} />
          </Link>
        ) : null}
      </header>
      <div className="rail__viewport">
        <button type="button" className="rail__arrow rail__arrow--prev" onClick={() => by(-1)} disabled={edge.start} aria-label={t('Scroll left', 'बाईं ओर स्क्रॉल करें', '向左滚动')} tabIndex={-1}>
          <Icon name="chevronLeft" size={20} strokeWidth={2} />
        </button>
        <div className="rail__track no-scrollbar" ref={track} onScroll={update}>
          {children}
        </div>
        <button type="button" className="rail__arrow rail__arrow--next" onClick={() => by(1)} disabled={edge.end} aria-label={t('Scroll right', 'दाईं ओर स्क्रॉल करें', '向右滚动')} tabIndex={-1}>
          <Icon name="chevronRight" size={20} strokeWidth={2} />
        </button>
      </div>
    </section>
  )
}
