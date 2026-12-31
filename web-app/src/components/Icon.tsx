import type { CSSProperties, SVGProps } from 'react'
import { solid, type SolidName } from './glyphs'

/*
 * The site's icons, on a 24px grid. Things (a bell, a store, a wallet) are solid, each in a colour of
 * its own; arrows, ticks and other signs are lines in the colour of their text. On a coloured button
 * every icon takes the button's text colour: styles/icons.css.
 */
const signs = {
  search: (
    <>
      <circle cx="10.8" cy="10.8" r="7" />
      <path d="m16 16 4.6 4.6" />
    </>
  ),
  chevronRight: <path d="m9.5 5.5 6.5 6.5-6.5 6.5" />,
  chevronLeft: <path d="M14.5 5.5 8 12l6.5 6.5" />,
  chevronDown: <path d="m5.5 9.2 6.5 6.5 6.5-6.5" />,
  arrowRight: <path d="M4 12h16M13.6 5.6 20 12l-6.4 6.4" />,
  arrowUpRight: <path d="M6.5 17.5 17.5 6.5M8.6 6.5h8.9v8.9" />,
  check: <path d="m4.8 12.6 4.6 4.6L19.2 7" />,
  x: <path d="m6 6 12 12M18 6 6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  menu: <path d="M3.8 6.800h16.400M3.8 12h16.400M3.8 17.200h10" />,
  sort: <path d="M7.5 4.200v15.600M4 16.300l3.5 3.5 3.5-3.500M16.5 19.800V4.200M13 7.700l3.5-3.500L20 7.7" />,
  rupee: <path d="M6.5 4.500h11M6.5 8.900h11M9.3 4.500c5.7 0 5.7 8.7 0 8.700H6.500l7.8 7" />,
} as const

export type IconName = keyof typeof signs | SolidName

const HUES = {
  blue: '#2b8bf2',
  indigo: '#5b6cf0',
  purple: '#8b5cf6',
  pink: '#ea4583',
  red: '#ef4b4b',
  orange: '#f5811f',
  amber: '#f0a020',
  green: '#22b05a',
  teal: '#12a594',
  sky: '#1ba0e2',
  grey: '#7a8494',
}
const HUE: Partial<Record<IconName, keyof typeof HUES>> = {
  bag: 'orange', store: 'purple', edit: 'orange', ticket: 'orange', fire: 'orange', home: 'orange',
  user: 'blue', globe: 'blue', at: 'blue', info: 'blue', inbox: 'blue', send: 'blue', mail: 'blue',
  users: 'indigo', grid: 'indigo', monitor: 'indigo', wallet: 'indigo',
  heart: 'pink', heartFill: 'pink',
  bolt: 'amber', boltLine: 'amber', key: 'amber', sun: 'amber', lock: 'amber', bell: 'amber',
  shield: 'green', shieldCheck: 'green', tag: 'green', image: 'green', refresh: 'green', chat: 'green', chats: 'green', phone: 'green',
  alert: 'red', trash: 'red', signOut: 'red', percent: 'red', calendar: 'red', thumbDown: 'red',
  clock: 'teal', gem: 'teal', headset: 'teal',
  sliders: 'purple', layers: 'purple', eye: 'purple',
  settings: 'grey',
  megaphone: 'orange', receipt: 'orange', history: 'orange',
  bellOff: 'red', block: 'red', pin: 'red', cancel: 'red',
  attach: 'sky', link: 'blue', sendOut: 'blue', forward: 'blue', emoji: 'amber', sticker: 'purple', swap: 'purple',
  bubble: 'green', comment: 'green', reply: 'green', selected: 'green', redo: 'green', receive: 'green', undo: 'teal',
  camera: 'sky', copy: 'sky', thumbUp: 'sky',
}
/** The icon's own colour, for the tile it sits on. */
export const iconColor = (name: IconName) => HUES[HUE[name] ?? 'grey']

type Props = SVGProps<SVGSVGElement> & { name: IconName; size?: number; title?: string }

/** The white behind the tick of a badge, so it reads on any background. */
const TICKED: IconName[] = ['verified', 'badgeOfficial']

export default function Icon({ name, size = 20, title, strokeWidth = 1.8, className, style, ...rest }: Props) {
  const hue = HUE[name]
  const shape = name in solid ? solid[name as SolidName] : null
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      {...(shape ? { fill: 'currentColor' } : { fill: 'none', stroke: 'currentColor', strokeWidth, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const })}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      className={hue ? 'ci' + (className ? ' ' + className : '') : className}
      style={hue ? ({ '--ic': HUES[hue], ...style } as CSSProperties) : style}
      {...rest}
    >
      {title ? <title>{title}</title> : null}
      {TICKED.includes(name) && <circle cx="12" cy="12" r="5.5" fill="#fff" />}
      {shape ? <path d={shape} /> : signs[name as keyof typeof signs]}
    </svg>
  )
}
