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
 * department's icon instead. A photo that can't be loaded says "No image".
 */
export default function ProductImage({ image, category, size = 'md' }: { image: string | null; category: CategoryId; size?: 'sm' | 'md' | 'lg' }) {
  if (image) return <Photo className="art art--photo" sources={size === 'lg' ? [image] : smallFirst(image)} loading="lazy" decoding="async" />
  return (
    <span className="art art--fallback" aria-hidden="true">
      <CategoryIcon id={category} size={size === 'sm' ? 30 : size === 'lg' ? 120 : 72} />
    </span>
  )
}
