import type { ReactNode } from 'react'
import type { CategoryIconName, CategoryId } from '../../api/types'
import { categoryById } from '../../lib/categories'

export type RailId = CategoryId | 'offers' | 'following' | 'popular'

/**
 * Draws a category's icon. Pass `id` (a category, or 'offers') and the icon the
 * admin picked for that category is used; pass `icon` to draw one directly.
 */
// Shared 32-unit grid: one outline, white inside, one flat accent. No tints or shading. Keep internal details legible in search thumbnails.
export default function CategoryIcon({ id, icon, size = 56 }: { id?: RailId; icon?: CategoryIconName; size?: number }) {
  const ink = 'var(--cat-ink, #69655b)'
  const accent = '#d9622b'
  const paper = 'var(--cat-paper, #fff)'
  let shape: ReactNode
  const key: CategoryIconName | 'offers' | 'following' | 'popular' =
    icon ?? (id === 'offers' || id === 'following' || id === 'popular' ? id : (id && categoryById.get(id)?.icon) || 'box')

  switch (key) {
    case 'offers':
      shape = (
        <g transform="rotate(-14 16 16)">
          <path d="M6 7h20a2 2 0 0 1 2 2v4a3 3 0 0 0 0 6v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-4a3 3 0 0 0 0-6V9a2 2 0 0 1 2-2Z" fill={paper}/>
          <path d="M12 20.5 20 11.5" stroke={ink}/>
          <g fill={accent} stroke="none"><circle cx="11.5" cy="12" r="2.2"/><circle cx="20.5" cy="20" r="2.2"/></g>
        </g>
      )
      break
    case 'following':
      // a storefront with a heart: stores you follow
      shape = (
        <>
          <path d="M5 12h22v13q0 2-2 2H7q-2 0-2-2Z" fill={paper}/>
          <path d="M4 12 6.5 5h19L28 12Z" fill={paper}/>
          <path d="M16 24.5c-5-3-6.5-5.3-6.5-7.2a3 3 0 0 1 6.5-1.3 3 3 0 0 1 6.5 1.3c0 1.9-1.5 4.2-6.5 7.2Z" fill={accent} stroke="none"/>
        </>
      )
      break
    case 'popular':
      // a rising bar chart with a flame tip: what sells most
      shape = (
        <>
          <rect x="5" y="18" width="5" height="9" rx="1.2" fill={paper}/>
          <rect x="13.5" y="13" width="5" height="14" rx="1.2" fill={paper}/>
          <rect x="22" y="8" width="5" height="19" rx="1.2" fill={accent} stroke="none"/>
          <path d="M5 12 12 7l4 3 7-6" stroke={accent} strokeWidth="1.9"/>
        </>
      )
      break
    case 'gift-cards':
      shape = (
        <>
          <rect x="5" y="6" width="21" height="14" rx="3" transform="rotate(-14 15 13)" fill={paper}/>
          <rect x="4" y="10" width="24" height="16" rx="3" fill={paper}/>
          <path d="M4 16h24M13 10v16" stroke={accent} strokeWidth="2"/>
          <path d="M13 16C3 12 9 7 13 16c3-9 10-4 0 0Z" stroke={ink} strokeWidth="1.55"/>
          <path d="M20 22h4" stroke={ink} strokeWidth="1.6"/>
        </>
      )
      break
    case 'top-ups':
      shape = (
        <>
          <circle cx="16" cy="16" r="11.6" fill={paper}/>
          <path d="M18 3 8.5 17h6L13 29l11-15h-7Z" fill={accent} stroke="none"/>
        </>
      )
      break
    case 'accounts':
      shape = (
        <>
          <path d="M16 3 27 7v7c0 7-5 12-11 15C10 26 5 21 5 14V7Z" fill={paper}/>
          <circle cx="16" cy="12" r="3.6" fill={accent} stroke="none"/>
          <path d="M9.5 20.5C11 15.5 21 15.5 22.5 20.5Q20 23.5 16 25q-4-1.5-6.5-4.5Z" fill={accent} stroke="none"/>
        </>
      )
      break
    case 'game-keys':
      shape = (
        <>
          <path d="m14 18 13-13m-4 4 4 4m-8 0 3 3" strokeWidth="2.6"/>
          <circle cx="11.5" cy="20.5" r="7.5" fill={accent}/>
          <circle cx="10" cy="22" r="2.2" stroke="none" fill={paper}/>
        </>
      )
      break
    case 'subscriptions':
      shape = (
        <>
          <path d="M6 12A11 11 0 0 1 25 9l2 3m0-6v6h-6M26 20A11 11 0 0 1 7 23l-2-3m0 6v-6h6" strokeWidth="1.9"/>
          <path d="M13 10.5v11l9-5.5Z" fill={accent} stroke="none"/>
        </>
      )
      break
    case 'items':
      shape = (
        <>
          <path d="M4 13 7 7q.7-1.5 3-1.5h12q2.3 0 3 1.5l3 6v11q0 2-2 2H6q-2 0-2-2Z" fill={paper}/>
          <path d="M4 14h24v10q0 2-2 2H6q-2 0-2-2Z" fill={paper}/>
          <path d="m11 6-1 7m11-7 1 7"/>
          <path d="M13 13h6v5.5L16 21l-3-2.5Z" fill={accent} stroke="none"/>
        </>
      )
      break
    case 'software':
      shape = (
        <>
          <rect x="3.5" y="5.5" width="25" height="21" rx="3.4" fill={paper}/>
          <path d="M4 11h24"/>
          <path d="m12 15-4 3.5 4 3.5m8-7 4 3.5-4 3.5"/>
          <path d="m17.5 14-3 9" stroke={accent}/>
          <path d="M7 8.3h.2m3.2 0h.2" strokeWidth="1.8"/>
        </>
      )
      break
    case 'services':
      shape = (
        <>
          <path d="M6 18v-3a10 10 0 0 1 20 0v5q0 7-9 7" strokeWidth="1.9"/>
          <rect x="4" y="14" width="6.5" height="9" rx="2.4" fill={paper}/>
          <rect x="21.5" y="14" width="6.5" height="9" rx="2.4" fill={paper}/>
          <rect x="12" y="24.5" width="7" height="4.5" rx="2.2" fill={accent} stroke="none"/>
        </>
      )
      break
    case 'creative':
      shape = (
        <g transform="rotate(43 16 16)">
          <path d="M10 10 16 3l6 7 3 5-5 9h-8l-5-9Z" fill={paper}/>
          <path d="M16 4v10"/>
          <circle cx="16" cy="15" r="2" fill={accent}/>
          <rect x="10" y="23" width="12" height="5" rx="1.4" fill={accent}/>
        </g>
      )
      break
    default:
      // 'box': a plain parcel, for categories without a more specific icon
      shape = (
        <>
          <path d="M16 4 27 9.5v13L16 28 5 22.5v-13Z" fill={paper}/>
          <path d="M5 9.5 16 15l11-5.5M16 15v13" />
          <path d="m10.5 6.8 11 5.5v4.2" stroke={accent} strokeWidth="1.9"/>
        </>
      )
  }

  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true"
      fill="none" stroke={ink} strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
      {shape}
    </svg>
  )
}
