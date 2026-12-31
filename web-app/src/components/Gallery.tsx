import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type SyntheticEvent } from 'react'
import type { Product } from '../api/types'
import { useLocale } from '../state/locale'
import Icon from './Icon'
import Photo from './Photo'
import ProductImage, { smallFirst, stageTint } from './ProductImage'
import './Gallery.css'

/** As many small pictures as fit in the row; the last one says how many more there are. */
const IN_ROW = 5

/**
 * The photos of a product: one big, the others small below it. The big ones lie side by side in a row that is swiped by the
 * browser itself, and every photo after the first is only fetched when it is about to be seen.
 */
export default function Gallery({ product: p, children }: { product: Product; children?: ReactNode }) {
  const { t } = useLocale()
  const photos = p.image ? [p.image, ...p.images] : []
  const track = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(0)
  const [shape, setShape] = useState<number>()
  const [large, setLarge] = useState(false)
  const now = Math.min(at, Math.max(0, photos.length - 1))

  const go = (i: number) => {
    const next = Math.max(0, Math.min(photos.length - 1, i))
    setAt(next)
    track.current?.scrollTo({ left: next * track.current.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
  const arrows = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    go(now + (e.key === 'ArrowLeft' ? -1 : 1))
  }
  /** The frame takes the first photo's own shape, except that a very tall or very wide one is trimmed. */
  const takeShape = (e: SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth: w, naturalHeight: h } = e.currentTarget
    if (w && h) setShape(Math.min(1.6, Math.max(0.9, w / h)))
  }
  const name = (i: number) => t(`Photo ${i + 1} of ${photos.length}`, `फ़ोटो ${i + 1} / ${photos.length}`, `第 ${i + 1} 张，共 ${photos.length} 张`)
  const left = photos.length - IN_ROW

  return (
    <div className="gallery">
      <div className="gallery__stage" style={{ ...stageTint(p.category), ...(shape && { '--shape': shape }) } as CSSProperties}>
        {photos.length ? (
          <div
            className="gallery__track no-scrollbar"
            ref={track}
            role="group"
            aria-label={t('Photos', 'फ़ोटो', '照片')}
            tabIndex={photos.length > 1 ? 0 : -1}
            onKeyDown={arrows}
            onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
          >
            {photos.map((url, i) => (
              <button key={url} type="button" className="gallery__slide" tabIndex={-1} aria-label={name(i)} onClick={() => setLarge(true)}>
                <Photo sources={[url]} className={i ? 'is-whole' : ''} loading={i ? 'lazy' : 'eager'} fetchPriority={i ? 'low' : 'high'} decoding="async" onLoad={i ? undefined : takeShape} />
              </button>
            ))}
          </div>
        ) : (
          <ProductImage image={null} category={p.category} size="lg" seed={p.brand} />
        )}
        <div className="gallery__tools">{children}</div>
        {photos.length > 0 && (
          <button type="button" className="gallery__tool gallery__large" aria-label={t('Show large', 'बड़ा देखें', '放大查看')} onClick={() => setLarge(true)}>
            <Icon name="expand" size={18} />
          </button>
        )}
      </div>
      {photos.length > 1 && (
        <div className="gallery__row">
          {photos.slice(0, left > 0 ? IN_ROW - 1 : IN_ROW).map((url, i) => (
            <button key={url} type="button" className="gallery__small" aria-current={i === now} aria-label={name(i)} onClick={() => go(i)}>
              <Photo sources={smallFirst(url)} loading="lazy" decoding="async" />
            </button>
          ))}
          {left > 0 && (
            <button type="button" className="gallery__small gallery__more" aria-current={now >= IN_ROW - 1} aria-label={t('More photos', 'और फ़ोटो', '更多照片')} onClick={() => { go(Math.max(now, IN_ROW - 1)); setLarge(true) }}>
              +{left + 1}
            </button>
          )}
        </div>
      )}
      {large && <Large photos={photos} at={now} go={go} name={name} title={p.title} onClose={() => setLarge(false)} />}
    </div>
  )
}

function Large({ photos, at, go, name, title, onClose }: { photos: string[]; at: number; go: (i: number) => void; name: (i: number) => string; title: string; onClose: () => void }) {
  const { t } = useLocale()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    d?.showModal()
    return () => d?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="large"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') go(at - 1)
        if (e.key === 'ArrowRight') go(at + 1)
      }}
    >
      <Photo sources={[photos[at]]} alt={name(at)} />
      <button type="button" className="gallery__tool large__x" aria-label={t('Close', 'बंद करें', '关闭')} onClick={onClose}>
        <Icon name="x" size={18} />
      </button>
      {photos.length > 1 && (
        <>
          <button type="button" className="gallery__tool large__go" aria-label={t('Previous photo', 'पिछली फ़ोटो', '上一张')} disabled={at === 0} onClick={() => go(at - 1)}>
            <Icon name="chevronLeft" size={20} />
          </button>
          <button type="button" className="gallery__tool large__go large__go--next" aria-label={t('Next photo', 'अगली फ़ोटो', '下一张')} disabled={at === photos.length - 1} onClick={() => go(at + 1)}>
            <Icon name="chevronRight" size={20} />
          </button>
          <span className="large__count tnum">
            {at + 1} / {photos.length}
          </span>
        </>
      )}
    </dialog>
  )
}
