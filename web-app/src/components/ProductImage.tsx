import type { CSSProperties } from 'react'
import type { CategoryId } from '../api/types'
import { categoryTint } from '../lib/categories'
import CategoryIcon from './art/CategoryIcon'
import Photo from './Photo'
import './ProductImage.css'

/** The tint a stage around a product image takes, from its department. */
export const stageTint = (category: CategoryId) => ({ '--tint': categoryTint(category) }) as CSSProperties

/** The small copy our own server made when the photo was uploaded; the big one steps in if it is missing. */
export const smallFirst = (url: string) => [url.replace(/(\/[a-f0-9]{32})\.webp$/, '$1-s.webp'), url]

/**
 * The seller's photo of a product. Listings without one show their
 * department's icon instead, on a paper colour that belongs to its `seed` (the brand). A photo that can't be loaded says "No image".
 */
const PAPERS = [
  ['#dde6fb', '#22305a'],
  ['#d9ebe6', '#1f4240'],
  ['#f8e4d9', '#4d3326'],
  ['#d5e9f6', '#1b3d52'],
  ['#e5def8', '#372b5c'],
  ['#f6e9cf', '#33384f'],
]
/** The same game, brand or shop always gets the same coloured paper. */
const paperFor = (seed: string) => PAPERS[[...seed.toLowerCase()].reduce((n, c) => (n * 31 + c.codePointAt(0)!) >>> 0, 7) % PAPERS.length]

export default function ProductImage({ image, category, size = 'md', seed }: { image: string | null; category: CategoryId; size?: 'sm' | 'md' | 'lg'; seed?: string }) {
  if (image)
    return <Photo className="art art--photo" sources={smallFirst(image)} loading="lazy" decoding="async" />
  return (
    <span className="art art--fallback" style={seed ? ({ '--paper': paperFor(seed)[0], '--paper-dark': paperFor(seed)[1] } as CSSProperties) : undefined} aria-hidden="true">
      <CategoryIcon id={category} size={size === 'sm' ? 30 : size === 'lg' ? 120 : 72} />
    </span>
  )
}
