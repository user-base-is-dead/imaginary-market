import type { CSSProperties, SyntheticEvent } from 'react'
import type { CategoryId } from '../api/types'
import { categoryTint } from '../lib/categories'
import CategoryIcon from './art/CategoryIcon'
import Photo from './Photo'
import './ProductImage.css'

/** The tint a stage around a product image takes, from its department. */
export const stageTint = (category: CategoryId) => ({ '--tint': categoryTint(category) }) as CSSProperties

/** The product page's frame takes the picture's own shape, except that a very tall or very wide one is trimmed. */
function takeShape(e: SyntheticEvent<HTMLImageElement>) {
  const { naturalWidth: w, naturalHeight: h, parentElement } = e.currentTarget
  if (w && h) parentElement?.style.setProperty('--shape', String(Math.min(2, Math.max(0.8, w / h))))
}

/** The small copy our own server made when the photo was uploaded; the big one steps in if it is missing. */
export const smallFirst = (url: string) => [url.replace(/(\/[a-f0-9]{32})\.webp$/, '$1-s.webp'), url]

/**
 * The seller's photo of a product. Listings without one show their
 * department's icon instead, on a paper colour that belongs to its `seed` (the brand). A photo that can't be loaded says "No image".
 */
const PAPERS = [
  ['#f3e2b6', '#4b3f22'],
  ['#d9e3cf', '#33432c'],
  ['#f2d5c5', '#54362a'],
  ['#d2dfe3', '#29414a'],
  ['#e2d9e6', '#443650'],
  ['#e9e0d0', '#453f34'],
]
/** The same game, brand or shop always gets the same coloured paper. */
const paperFor = (seed: string) => PAPERS[[...seed.toLowerCase()].reduce((n, c) => (n * 31 + c.codePointAt(0)!) >>> 0, 7) % PAPERS.length]

export default function ProductImage({ image, category, size = 'md', seed }: { image: string | null; category: CategoryId; size?: 'sm' | 'md' | 'lg'; seed?: string }) {
  if (image)
    return (
      <Photo
        className="art art--photo"
        sources={size === 'lg' ? [image] : smallFirst(image)}
        loading={size === 'lg' ? 'eager' : 'lazy'}
        decoding="async"
        onLoad={size === 'lg' ? takeShape : undefined}
      />
    )
  return (
    <span className="art art--fallback" style={seed ? ({ '--paper': paperFor(seed)[0], '--paper-dark': paperFor(seed)[1] } as CSSProperties) : undefined} aria-hidden="true">
      <CategoryIcon id={category} size={size === 'sm' ? 30 : size === 'lg' ? 120 : 72} />
    </span>
  )
}
