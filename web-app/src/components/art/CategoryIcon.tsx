import type { CategoryIconName, CategoryId } from '../../api/types'
import { categoryById } from '../../lib/categories'
import type { SolidName } from '../glyphs'
import Tile from './Tile'

export type RailId = CategoryId | 'offers' | 'following' | 'popular'

const tiles: Record<CategoryIconName | 'offers' | 'following' | 'popular', [SolidName, readonly [string, string]]> = {
  offers: ['percent', ['#ff8278', '#e63c3c']],
  following: ['heartFill', ['#ff86ab', '#e53a78']],
  popular: ['fire', ['#ffa24d', '#f0621a']],
  'gift-cards': ['giftCard', ['#ff86ab', '#e53a78']],
  'top-ups': ['bolt', ['#ffc14d', '#f49206']],
  accounts: ['account', ['#6dbbff', '#2580ee']],
  'game-keys': ['key', ['#b49bff', '#7a4ff0']],
  subscriptions: ['playCircle', ['#4fd8c6', '#0e9f92']],
  items: ['gem', ['#62cdf8', '#1595d6']],
  software: ['code', ['#8f9dff', '#4d5be6']],
  services: ['headset', ['#6bd993', '#1fa05a']],
  creative: ['brush', ['#ff9a72', '#ee5529']],
  box: ['box', ['#f8b46a', '#df7c26']],
}

/**
 * Draws a category's icon. Pass `id` (a category, or 'offers') and the icon the
 * admin picked for that category is used; pass `icon` to draw one directly.
 */
export default function CategoryIcon({ id, icon, size = 56 }: { id?: RailId; icon?: CategoryIconName; size?: number }) {
  const key = icon ?? (id === 'offers' || id === 'following' || id === 'popular' ? id : (id && categoryById.get(id)?.icon) || 'box')
  const [name, colors] = tiles[key] ?? tiles.box
  return <Tile name={name} colors={colors} size={size} />
}
