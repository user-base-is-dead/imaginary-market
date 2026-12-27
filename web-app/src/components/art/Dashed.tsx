import type { ReactNode } from 'react'

export type DashedName = 'bag' | 'receipt' | 'shop' | 'search' | 'heart' | 'wallet'

/**
 * What isn't there yet, drawn as a cut-out line: an empty cart, no orders, a shop without products. Always one dashed
 * outline and one solid stroke of the accent, so every empty page is recognisably ours.
 */
const shapes: Record<DashedName, [outline: ReactNode, solid: ReactNode]> = {
  bag: [<path d="M23 36h50l5 42a5 5 0 0 1-5 6H23a5 5 0 0 1-5-6Z" />, <path d="M35 46V28a13 13 0 0 1 26 0v18" />],
  receipt: [<path d="M24 12h48v72l-8-6-8 6-8-6-8 6-8-6-8 6Z" />, <path d="M36 32h24M36 46h14" />],
  shop: [<path d="M20 48v32a4 4 0 0 0 4 4h48a4 4 0 0 0 4-4V48M40 84V62h16v22" />, <path d="M24 16h48l10 20a8.5 8.5 0 0 1-17 0 8.5 8.5 0 0 1-17 0 8.5 8.5 0 0 1-17 0 8.5 8.5 0 0 1-17 0Z" />],
  search: [<circle cx="42" cy="42" r="28" />, <path d="m63 63 20 20" />],
  heart: [<path d="M48 82C22 65 12 51 12 36a18 18 0 0 1 36-6 18 18 0 0 1 36 6c0 15-10 29-36 46Z" />, <path d="M48 44v16M40 52h16" />],
  wallet: [<path d="M72 34V22a6 6 0 0 0-6-6H20a8 8 0 0 0 0 18h58a6 6 0 0 1 6 6v38a6 6 0 0 1-6 6H20a8 8 0 0 1-8-8V26" />, <path d="M84 50H66a9 9 0 0 0 0 18h18" />],
}

export default function Dashed({ name, size = 88 }: { name: DashedName; size?: number }) {
  const [outline, solid] = shapes[name]
  return (
    <svg className="dashed" width={size} height={size} viewBox="0 0 96 96" fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <g stroke="currentColor" strokeDasharray="5 7">{outline}</g>
      <g stroke="var(--ember-500, #d9622b)" strokeWidth="4">{solid}</g>
    </svg>
  )
}
