import { useId } from 'react'
import { solid, type SolidName } from '../glyphs'

/** A white sign on a rounded tile in colour, like the icon of an app. */
export default function Tile({ name, colors: [top, bottom], size }: { name: SolidName; colors: readonly [string, string]; size: number }) {
  const id = useId()
  return (
    <svg className="tile" width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <linearGradient id={id} x2="0" y2="1">
        <stop stopColor={top} />
        <stop offset="1" stopColor={bottom} />
      </linearGradient>
      <rect width="40" height="40" rx="11.5" fill={`url(#${id})`} />
      <path d={solid[name]} fill="#fff" transform="translate(8 8)" />
    </svg>
  )
}
