import type { SolidName } from '../glyphs'
import Tile from './Tile'

export type EmptyName = 'receipt' | 'shop' | 'search' | 'heart' | 'wallet'

/** What isn't there yet: no orders, a shop without products. */
const tiles: Record<EmptyName, [SolidName, readonly [string, string]]> = {
  receipt: ['bag', ['#ffa24d', '#f0701a']],
  shop: ['store', ['#b49bff', '#7a4ff0']],
  search: ['find', ['#6dbbff', '#2580ee']],
  heart: ['heartFill', ['#ff86ab', '#e53a78']],
  wallet: ['wallet', ['#8f9dff', '#4d5be6']],
}

export default function EmptyArt({ name, size = 88 }: { name: EmptyName; size?: number }) {
  const [glyph, colors] = tiles[name]
  return <Tile name={glyph} colors={colors} size={size} />
}
