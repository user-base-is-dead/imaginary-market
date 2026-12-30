import type { CSSProperties, SVGProps } from 'react'

/*
 * The site's icon family: 24px grid, one even 1.7px line, round joins, optical size 18-20px
 * inside the box. Things (a bell, a store, a wallet) are solid in a colour of their own with
 * white details; arrows, ticks and other signs take the colour of their text. On a coloured
 * button every icon is a line in the button's text colour: styles/icons.css.
 *   b body · o line · d white line on the body · e white dot · f plain fill
 */
const F = { fill: 'currentColor', stroke: 'none' } as const


const SHIELD = 'M12 2.9 19.2 5.5v5.7c0 4.6-3 8-7.2 9.9-4.2-1.9-7.2-5.3-7.2-9.9V5.5L12 2.9Z'
const HEART = 'M12 20.2C7 16.9 3.4 13.6 3.4 9.3A4.9 4.9 0 0 1 12 6.1a4.9 4.9 0 0 1 8.6 3.2c0 4.3-3.6 7.6-8.6 10.9Z'
const BOLT = 'M13.3 2.8 4.9 13.6h6.2l-.9 7.6 8.9-11.3h-6.4l.6-7.1Z'
const SEAL =
  'M19.85 15.25A3.6 3.6 0 0 1 15.25 19.85A3.6 3.6 0 0 1 8.75 19.85A3.6 3.6 0 0 1 4.15 15.25A3.6 3.6 0 0 1 4.15 8.75A3.6 3.6 0 0 1 8.75 4.15A3.6 3.6 0 0 1 15.25 4.15A3.6 3.6 0 0 1 19.85 8.75A3.6 3.6 0 0 1 19.85 15.25Z'

const glyphs = {
  search: (
    <>
      <circle cx="10.8" cy="10.8" r="7" />
      <path d="m16 16 4.6 4.6" />
    </>
  ),
  bag: (
    <>
      <path className="b" d="M5.9 7.8h12.2a1 1 0 0 1 1 .9l1 10a2.2 2.2 0 0 1-2.2 2.4H6.1a2.2 2.2 0 0 1-2.2-2.4l1-10a1 1 0 0 1 1-.9Z" />
      <path className="o" d="M8.4 11V6.5a3.6 3.6 0 0 1 7.2 0V11" />
    </>
  ),
  user: (
    <>
      <path className="b" d="M4.4 20.4a7.6 7.6 0 0 1 15.2 0" />
      <circle className="b" cx="12" cy="7.8" r="4.2" />
    </>
  ),
  users: (
    <>
      <path className="b" d="M2.9 19.8a6.3 6.3 0 0 1 12.6 0" />
      <circle className="b" cx="9.2" cy="8.2" r="3.7" />
      <path className="o" d="M15.6 4.8a3.7 3.7 0 0 1 0 6.8M17.9 14.3a6.3 6.3 0 0 1 3.4 5.5" />
    </>
  ),
  usersPlus: (
    <>
      <path className="b" d="M2.6 19.8a6.3 6.3 0 0 1 12.6 0" />
      <circle className="b" cx="8.9" cy="8.2" r="3.7" />
      <path className="o" d="M18.6 8.2v6M15.6 11.200h6" />
    </>
  ),
  heart: <path className="o" d={HEART} />,
  heartFill: <path className="f" d={HEART} />,
  star: <path {...F} d="M12 3.6l2.55 5.17 5.7.83-4.13 4.02.98 5.68L12 16.62l-5.1 2.68.98-5.68L3.75 9.6l5.7-.83L12 3.6Z" />,
  bolt: <path className="f" d={BOLT} />,
  boltLine: <path className="b" d={BOLT} />,
  shield: (
    <>
      <path className="b" d={SHIELD} />
      <path className="d" d="M12 2.9v18.2" />
    </>
  ),
  shieldCheck: (
    <>
      <path className="b" d={SHIELD} />
      <path className="d" d="m8.6 11.9 2.4 2.4 4.5-4.8" />
    </>
  ),
  shieldPlus: (
    <>
      <path className="b" d={SHIELD} />
      <path className="d" d="M12 8.700v6.400M8.8 11.900h6.400" />
    </>
  ),
  alert: (
    <>
      <path className="b" d="M10.2 4.3 2.9 17.1a2.1 2.1 0 0 0 1.8 3.1h14.6a2.1 2.1 0 0 0 1.8-3.1L13.8 4.3a2.1 2.1 0 0 0-3.6 0Z" />
      <path className="d" d="M12 9.3v4.2" />
      <circle className="e" cx="12" cy="16.7" r="1.05" />
    </>
  ),
  clock: (
    <>
      <circle className="b" cx="12" cy="12" r="8.8" />
      <path className="d" d="M12 7v5.2l3.3 2" />
    </>
  ),
  chevronRight: <path d="m9.5 5.5 6.5 6.5-6.5 6.5" />,
  chevronLeft: <path d="M14.5 5.5 8 12l6.5 6.5" />,
  chevronDown: <path d="m5.5 9.2 6.5 6.5 6.5-6.5" />,
  arrowRight: <path d="M4 12h16M13.6 5.6 20 12l-6.4 6.4" />,
  arrowUpRight: <path d="M6.5 17.5 17.5 6.5M8.6 6.5h8.9v8.9" />,
  globe: (
    <>
      <circle className="b" cx="12" cy="12" r="8.8" />
      <ellipse className="d" cx="12" cy="12" rx="3.9" ry="8.8" />
      <path className="d" d="M3.6 9.2h16.8M3.6 14.8h16.8" />
    </>
  ),
  store: (
    <>
      <path className="b" d="M4.4 3.8h15.2l1.6 5.1a2.95 2.95 0 0 1-5.9.6 3.3 3.3 0 0 1-6.6 0 2.95 2.95 0 0 1-5.9-.6l1.6-5.1Z" />
      <path className="b" d="M4.6 12.2v6.9a1.4 1.4 0 0 0 1.4 1.4h12a1.4 1.4 0 0 0 1.4-1.4v-6.9" />
      <path className="d" d="M9.4 20.5v-4.3a1 1 0 0 1 1-1h3.2a1 1 0 0 1 1 1v4.3" />
    </>
  ),
  sliders: (
    <>
      <path className="o" d="M3.5 7h8.3M17.2 7h3.3M3.5 17h3.3M12.2 17h8.3" />
      <circle className="b" cx="14.5" cy="7" r="2.7" />
      <circle className="b" cx="9.5" cy="17" r="2.7" />
    </>
  ),
  settings: (
    <>
      <path className="b" d="M10.3 3.2h3.4l.6 2.5 1.9 1.1 2.5-.7 1.7 2.9-1.9 1.8v2.4l1.9 1.8-1.7 2.9-2.5-.7-1.9 1.1-.6 2.5h-3.4l-.6-2.5-1.9-1.1-2.5.7L3.6 15l1.9-1.8v-2.4L3.6 9l1.7-2.9 2.5.7 1.9-1.1.6-2.5Z" />
      <circle className="d" cx="12" cy="12" r="2.9" />
    </>
  ),
  grid: (
    <>
      <rect className="b" x="3.6" y="3.6" width="7" height="7" rx="1.9" />
      <rect className="b" x="13.4" y="3.6" width="7" height="7" rx="1.9" />
      <rect className="b" x="3.6" y="13.4" width="7" height="7" rx="1.9" />
      <rect className="b" x="13.4" y="13.4" width="7" height="7" rx="1.9" />
    </>
  ),
  check: <path d="m4.8 12.6 4.6 4.6L19.2 7" />,
  edit: (
    <>
      <path className="b" d="m4 20 1-4.6L16.2 4.2a2.2 2.2 0 0 1 3.1 0l.5.5a2.2 2.2 0 0 1 0 3.1L8.6 19 4 20Z" />
      <path className="d" d="m14 6.4 3.6 3.6" />
    </>
  ),
  x: <path d="m6 6 12 12M18 6 6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  trash: (
    <>
      <path className="o" d="M3.8 6.8h16.4M8.9 6.8V5a1.6 1.6 0 0 1 1.6-1.6h3A1.6 1.6 0 0 1 15.1 5v1.8" />
      <path className="b" d="m5.8 6.8.8 12.1a2 2 0 0 0 2 1.9h6.8a2 2 0 0 0 2-1.9l.8-12.1" />
      <path className="d" d="M10 11v5.6M14 11v5.6" />
    </>
  ),
  tag: (
    <>
      <path className="b" d="M3.6 5.2v6.1a2.2 2.2 0 0 0 .7 1.6l7.4 7.4a2.2 2.2 0 0 0 3.1 0l5.5-5.5a2.2 2.2 0 0 0 0-3.1l-7.4-7.4a2.2 2.2 0 0 0-1.6-.7H5.2a1.6 1.6 0 0 0-1.6 1.6Z" />
      <circle className="e" cx="8.2" cy="8.2" r="1.45" />
    </>
  ),
  gift: (
    <>
      <rect className="b" x="3.3" y="7.9" width="17.4" height="4.3" rx="1.2" />
      <path className="b" d="M4.9 12.2v7a1.5 1.5 0 0 0 1.5 1.5h11.2a1.5 1.5 0 0 0 1.5-1.5v-7" />
      <path className="d" d="M12 12.8v7" />
      <path className="o" d="M12 7.9C11.3 4.6 9.7 3 8.2 3a2.4 2.4 0 0 0-2.4 2.4c0 1.6 1.4 2.5 3 2.5H12Zm0 0C12.7 4.6 14.3 3 15.8 3a2.4 2.4 0 0 1 2.4 2.4c0 1.6-1.4 2.5-3 2.5H12Z" />
    </>
  ),
  gamepad: (
    <>
      <path className="b" d="M7.4 6.8h9.2a4.6 4.6 0 0 1 4.5 3.7l.9 4.6a2.8 2.8 0 0 1-4.9 2.3l-1.7-2H8.6l-1.7 2A2.8 2.8 0 0 1 2 15.1l.9-4.6a4.6 4.6 0 0 1 4.5-3.7Z" />
      <path className="d" d="M8.3 9.5v3.4M6.6 11.2H10" />
      <circle className="e" cx="14.9" cy="12.3" r="1.05" />
      <circle className="e" cx="17" cy="10.2" r="1.05" />
    </>
  ),
  key: (
    <>
      <circle className="b" cx="8" cy="15.9" r="4.6" />
      <path className="o" d="m11.3 12.6 8.8-8.8M16 7.9l2.9 2.9M13.2 10.7l1.9 1.9" />
      <circle className="e" cx="7.2" cy="16.7" r="1.1" />
    </>
  ),
  gem: (
    <>
      <path className="b" d="M7 4h10l4.2 5.5L12 20.6 2.8 9.5 7 4Z" />
      <path className="d" d="M2.8 9.5h18.4M9.4 4 7.9 9.5 12 20.6l4.1-11.1L14.6 4" />
    </>
  ),
  ticket: (
    <>
      <path className="b" d="M3.2 7.4a1.9 1.9 0 0 1 1.9-1.9h13.8a1.9 1.9 0 0 1 1.9 1.9v2.3a2.4 2.4 0 0 0 0 4.6v2.3a1.9 1.9 0 0 1-1.9 1.9H5.1a1.9 1.9 0 0 1-1.9-1.9v-2.3a2.4 2.4 0 0 0 0-4.6V7.4Z" />
      <path className="d" d="M14.2 6v1.8M14.2 11.1v1.8M14.2 16.2V18" />
    </>
  ),
  camera: (
    <>
      <path className="b" d="M3.2 8.6a2 2 0 0 1 2-2h2l1.5-2.3a1 1 0 0 1 .8-.4h5a1 1 0 0 1 .8.4l1.5 2.3h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5.2a2 2 0 0 1-2-2v-9Z" />
      <circle className="d" cx="12" cy="12.9" r="3.5" />
    </>
  ),
  at: (
    <>
      <circle className="o" cx="12" cy="12" r="3.9" />
      <path className="o" d="M15.9 8.1v5.1a2.5 2.5 0 0 0 5 0V12a8.9 8.9 0 1 0-3.6 7.1" />
    </>
  ),
  image: (
    <>
      <rect className="b" x="3.2" y="4.2" width="17.6" height="15.6" rx="2.6" />
      <path className="d" d="m3.4 16 4.4-4.2a1.6 1.6 0 0 1 2.2 0l7.4 7.6M14 15.9l1.8-1.7a1.6 1.6 0 0 1 2.2 0l2.6 2.5" />
      <circle className="e" cx="15.6" cy="8.9" r="1.5" />
    </>
  ),
  sun: (
    <>
      <circle className="b" cx="12" cy="12" r="4.1" />
      <path className="o" d="M12 2.9v2.2M12 18.9v2.2M2.9 12h2.2M18.9 12h2.2M5.6 5.6l1.5 1.5M16.9 16.9l1.5 1.5M18.4 5.6l-1.5 1.5M7.1 16.9l-1.5 1.5" />
    </>
  ),
  signOut: (
    <>
      <path className="o" d="M10 20.4H6.200a2 2 0 0 1-2-2V5.600a2 2 0 0 1 2-2H10" />
      <path className="o" d="M15.4 7.600 19.8 12l-4.400 4.400M19.600 12H9.600" />
    </>
  ),
  headset: (
    <>
      <path className="o" d="M4 14.6V12a8 8 0 0 1 16 0v2.6" />
      <path className="b" d="M4 13.4h1.9a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5H5.5A1.5 1.5 0 0 1 4 17.9v-4.5ZM20 13.4h-1.9a1.5 1.5 0 0 0-1.5 1.5v3a1.5 1.5 0 0 0 1.5 1.5h.4a1.5 1.5 0 0 0 1.5-1.5v-4.5Z" />
      <path className="o" d="M18.5 19.4c-.6 1.3-2 1.9-4.1 1.9H13" />
    </>
  ),
  lock: (
    <>
      <rect className="b" x="4.6" y="10.4" width="14.8" height="10.4" rx="2.5" />
      <path className="o" d="M7.8 10.4V7.6a4.2 4.2 0 0 1 8.4 0v2.8" />
      <path className="d" d="M12 14.6v2.2" />
    </>
  ),
  refresh: <path className="o" d="M20.2 10.4A8.4 8.4 0 0 0 5.1 7.2L3.6 9M3.8 13.6a8.4 8.4 0 0 0 15.1 3.2l1.5-1.8M3.6 4.6V9H8M20.4 19.4V15H16" />,
  info: (
    <>
      <circle className="b" cx="12" cy="12" r="8.8" />
      <path className="d" d="M12 11.2v5" />
      <circle className="e" cx="12" cy="7.9" r="1.1" />
    </>
  ),
  copy: (
    <>
      <rect className="b" x="8.4" y="8.4" width="12.2" height="12.2" rx="2.5" />
      <path className="o" d="M15.6 8.4V5.9a2.5 2.5 0 0 0-2.5-2.5H5.9a2.5 2.5 0 0 0-2.5 2.5v7.2a2.5 2.5 0 0 0 2.5 2.5h2.5" />
    </>
  ),
  bell: (
    <>
      <path className="b" d="M5.6 10.4a6.4 6.4 0 0 1 12.8 0c0 3.6.9 5.2 1.8 6.2.4.4.1 1.1-.5 1.1H4.3c-.6 0-.9-.7-.5-1.1.9-1 1.8-2.6 1.8-6.2Z" />
      <path className="o" d="M9.8 20.6a2.6 2.6 0 0 0 4.4 0" />
    </>
  ),
  wallet: (
    <>
      <path className="b" d="M17.2 7.6V5.7a1.9 1.9 0 0 0-1.9-1.9H5.3a1.9 1.9 0 0 0 0 3.8h13.1a2 2 0 0 1 2 2v8.6a2 2 0 0 1-2 2H5.8a2.4 2.4 0 0 1-2.4-2.4V5.7" />
      <path className="d" d="M20.4 12h-3.7a2 2 0 0 0 0 4h3.7" />
    </>
  ),
  fire: (
    <>
      <path className="b" d="M12 21.2c-4.1 0-7-2.8-7-6.7 0-3.5 2.3-5.5 3.7-8.6.7 1.6 1.6 2.6 2.6 3.1C11.2 6.2 12.2 4 14.2 2.600c.2 3.5 4.8 5.9 4.8 11.2 0 4.4-2.9 7.4-7 7.400Z" />
      <path className="d" d="M12 21.200a3.3 3.3 0 0 1-3.3-3.300c0-2 1.5-2.9 2.5-4.6 2 1 4.1 2.4 4.1 4.700a3.2 3.2 0 0 1-3.3 3.200Z" />
    </>
  ),
  pause: <path d="M8.2 5.500v13M15.8 5.500v13" strokeWidth="3" />,
  inbox: (
    <>
      <path className="b" d="m3.4 13.4 2.3-8a2 2 0 0 1 1.9-1.400h8.800a2 2 0 0 1 1.9 1.400l2.3 8v4.800a2 2 0 0 1-2 2H5.400a2 2 0 0 1-2-2v-4.800Z" />
      <path className="d" d="M3.4 13.400h4.700l1.5 2.500h4.800l1.5-2.500h4.7" />
    </>
  ),
  trending: <path className="o" d="m3.2 17.2 5.9-5.9 3.9 3.9 7.8-7.800M14.9 7.400h5.900v5.9" />,
  crown: (
    <>
      <path className="b" d="m3.2 7.8 4.5 3.600L12 4.400l4.3 7 4.5-3.6-1.7 9.600a1.2 1.2 0 0 1-1.2 1H6.100a1.2 1.2 0 0 1-1.2-1L3.2 7.800Z" />
      <path className="d" d="M5.5 14.800h13" />
    </>
  ),
  percent: (
    <>
      <path className="o" d="M18.5 5.5 5.5 18.5" />
      <circle className="b" cx="7.3" cy="7.3" r="2.7" />
      <circle className="b" cx="16.7" cy="16.7" r="2.7" />
    </>
  ),
  menu: <path d="M3.8 6.800h16.400M3.8 12h16.400M3.8 17.200h10" />,
  sort: <path d="M7.5 4.200v15.600M4 16.300l3.5 3.5 3.5-3.500M16.5 19.800V4.200M13 7.700l3.5-3.500L20 7.7" />,
  calendar: (
    <>
      <rect className="b" x="3.6" y="5" width="16.8" height="15.6" rx="2.3" />
      <path className="d" d="M3.6 9.800h16.800" />
      <path className="o" d="M8.3 3v4M15.7 3v4" />
    </>
  ),
  chat: (
    <>
      <path className="b" d="M5.8 4.200h12.400a2.6 2.6 0 0 1 2.6 2.600v7.800a2.6 2.6 0 0 1-2.6 2.600h-6.400l-4.6 3.500a.6.6 0 0 1-1-.5v-3h-.4a2.6 2.6 0 0 1-2.6-2.600V6.800a2.6 2.6 0 0 1 2.6-2.600Z" />
      <path className="d" d="M8 9h8M8 12.600h5" />
    </>
  ),
  chats: (
    <>
      <path className="b" d="M4.9 3.600h8.600a2.3 2.3 0 0 1 2.3 2.300v4.700a2.3 2.3 0 0 1-2.3 2.300H8.900l-3.2 2.500a.5.5 0 0 1-.8-.4v-2.100a2.3 2.3 0 0 1-2.3-2.300V5.900a2.3 2.3 0 0 1 2.3-2.300Z" />
      <path className="b" d="M18.7 8.900h.4a2.3 2.3 0 0 1 2.3 2.300v4.300a2.3 2.3 0 0 1-2.3 2.300v2.100a.5.5 0 0 1-.8.4l-3.2-2.500h-3.200a2.3 2.3 0 0 1-1.9-1" />
    </>
  ),
  send: (
    <>
      <path className="b" d="M20.7 3.3 14.6 20.200a.8.8 0 0 1-1.5 0l-2.7-6.6-6.6-2.700a.8.8 0 0 1 0-1.500L20.7 3.300Z" />
      <path className="d" d="m20.7 3.3-10.3 10.3" />
    </>
  ),
  monitor: (
    <>
      <rect className="b" x="2.9" y="4" width="18.2" height="12.4" rx="2.2" />
      <path className="o" d="M8.4 20.400h7.200M12 16.400v4" />
    </>
  ),
  phone: (
    <>
      <rect className="b" x="6.4" y="2.6" width="11.2" height="18.8" rx="2.7" />
      <path className="d" d="M10.7 18.200h2.6" />
    </>
  ),
  layers: (
    <>
      <path className="b" d="M11.2 3.5 3.7 7.200a.6.6 0 0 0 0 1.100l7.5 3.700a1.8 1.8 0 0 0 1.6 0l7.5-3.700a.6.6 0 0 0 0-1.100l-7.5-3.700a1.8 1.8 0 0 0-1.6 0Z" />
      <path className="o" d="m3.4 12.2 7.8 3.900a1.8 1.8 0 0 0 1.6 0l7.8-3.900M3.4 16.300l7.8 3.900a1.8 1.8 0 0 0 1.6 0l7.8-3.9" />
    </>
  ),
  play: <path className="b" d="M7.6 5.300v13.400a1 1 0 0 0 1.5.8l10.6-6.700a1 1 0 0 0 0-1.700L9.1 4.500a1 1 0 0 0-1.5.8Z" />,
  eye: (
    <>
      <path className="b" d="M2.5 12.500a1 1 0 0 1 0-1C4.5 7.7 8 5.4 12 5.400s7.5 2.3 9.5 6.100a1 1 0 0 1 0 1c-2 3.8-5.5 6.1-9.5 6.100s-7.5-2.3-9.5-6.100Z" />
      <circle className="d" cx="12" cy="12" r="3.1" />
    </>
  ),
  mail: (
    <>
      <rect className="b" x="2.9" y="4.7" width="18.2" height="14.6" rx="2.5" />
      <path className="d" d="m3.6 6.8 7.2 5.300a2 2 0 0 0 2.4 0l7.2-5.3" />
    </>
  ),
  verified: (
    <>
      <path {...F} d={SEAL} />
      <path d="M8.4 12.200l2.5 2.5 4.7-5.1" stroke="#fff" strokeWidth="1.9" />
    </>
  ),
  /** Outline twin of `verified`, for lists where the other icons are line icons. */
  verifiedLine: (
    <>
      <path className="b" d={SEAL} />
      <path className="d" d="M8.4 12.200l2.5 2.5 4.7-5.1" />
    </>
  ),
  /** Badges of a store, solid like the tick so they read at a small size. */
  badgeOfficial: (
    <>
      <path {...F} d={SHIELD} />
      <path d="M12 7.2l1.45 2.95 3.25.47-2.35 2.3.55 3.24L12 14.63l-2.9 1.53.55-3.24-2.35-2.3 3.25-.47Z" fill="#fff" stroke="none" />
    </>
  ),
  badgePremium: <path {...F} d="M3 8.3a1.15 1.15 0 0 1 1.8-.95l3.5 2.45 2.7-5a1.15 1.15 0 0 1 2 0l2.7 5 3.500-2.450a1.15 1.15 0 0 1 1.8.95l-1.500 9.300a1.8 1.8 0 0 1-1.800 1.500H6.300a1.8 1.8 0 0 1-1.800-1.500L3 8.300Z" />,
  badgeBest: (
    <>
      <path {...F} d="M7.7 13 6 21.300l6-3 6 3L16.300 13Z" />
      <circle {...F} cx="12" cy="9.2" r="6.7" />
      <path d="M12 5.500l1.120 2.270 2.500.36-1.810 1.770.43 2.500L12 11.220 9.760 12.400l.43-2.500-1.810-1.770 2.500-.36Z" fill="#fff" stroke="none" />
    </>
  ),
  home: (
    <>
      <path className="b" d="M3.7 10.600a2 2 0 0 1 .7-1.500l6.3-5.300a2 2 0 0 1 2.6 0l6.3 5.300a2 2 0 0 1 .7 1.500v7.900a2 2 0 0 1-2 2H5.700a2 2 0 0 1-2-2v-7.900Z" />
      <path className="d" d="M9.3 20.500v-5.100a1 1 0 0 1 1-1h3.400a1 1 0 0 1 1 1v5.1" />
    </>
  ),
  thumbUp: (
    <>
      <path className="b" d="M7.4 10.6 11 3.800a.9.9 0 0 1 .8-.5 2.3 2.3 0 0 1 2.3 2.700l-.5 3.300h4.600a2.2 2.2 0 0 1 2.2 2.600l-1.2 6.600a2.2 2.2 0 0 1-2.2 1.800H7.400v-9.700Z" />
      <path className="b" d="M7.4 10.600H4.800a1.2 1.2 0 0 0-1.2 1.200v7.300a1.2 1.2 0 0 0 1.2 1.200h2.6" />
    </>
  ),
  thumbDown: (
    <>
      <path className="b" d="M7.4 13.4 11 20.2a.9.9 0 0 0 .8.5 2.3 2.3 0 0 0 2.3-2.7l-.5-3.3h4.6a2.2 2.2 0 0 0 2.2-2.6l-1.2-6.6A2.2 2.2 0 0 0 17 3.7H7.4v9.7Z" />
      <path className="b" d="M7.4 13.4H4.8a1.2 1.2 0 0 1-1.2-1.2V4.9a1.2 1.2 0 0 1 1.2-1.2h2.6" />
    </>
  ),
  rupee: <path className="o" d="M6.5 4.500h11M6.5 8.900h11M9.3 4.500c5.7 0 5.7 8.7 0 8.700H6.500l7.8 7" />,
} as const

export type IconName = keyof typeof glyphs

const HUES = {
  blue: '#2f80ed',
  indigo: '#5b6cf0',
  purple: '#8b5cf6',
  pink: '#e64980',
  red: '#e5484d',
  orange: '#f2801c',
  amber: '#f0a020',
  green: '#22a559',
  teal: '#12a594',
  sky: '#1ba0e2',
  grey: '#7a8494',
}
const HUE: Partial<Record<IconName, keyof typeof HUES>> = {
  bag: 'orange', store: 'purple', edit: 'orange', ticket: 'orange', fire: 'orange', home: 'orange',
  user: 'blue', globe: 'blue', at: 'blue', info: 'blue', inbox: 'blue', send: 'blue', mail: 'blue',
  users: 'indigo', usersPlus: 'indigo', grid: 'indigo', monitor: 'indigo', wallet: 'indigo',
  heart: 'pink', heartFill: 'pink', gift: 'pink',
  bolt: 'amber', boltLine: 'amber', key: 'amber', sun: 'amber', lock: 'amber', bell: 'amber', crown: 'amber',
  shield: 'green', shieldCheck: 'green', shieldPlus: 'green', tag: 'green', image: 'green', refresh: 'green', trending: 'green', chat: 'green', chats: 'green', phone: 'green', play: 'green', verifiedLine: 'green', rupee: 'green',
  alert: 'red', trash: 'red', signOut: 'red', percent: 'red', calendar: 'red', thumbDown: 'red',
  clock: 'teal', gem: 'teal', headset: 'teal',
  sliders: 'purple', gamepad: 'purple', layers: 'purple', eye: 'purple',
  settings: 'grey',
  camera: 'sky', copy: 'sky', thumbUp: 'sky',
}
/** The icon's own colour, for the tile it sits on. */
export const iconColor = (name: IconName) => HUES[HUE[name] ?? 'grey']

type Props = SVGProps<SVGSVGElement> & { name: IconName; size?: number; title?: string }

export default function Icon({ name, size = 20, title, strokeWidth = 1.7, className, style, ...rest }: Props) {
  const hue = HUE[name]
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      className={hue ? 'ci' + (className ? ' ' + className : '') : className}
      style={hue ? ({ '--ic': HUES[hue], ...style } as CSSProperties) : style}
      {...rest}
    >
      {title ? <title>{title}</title> : null}
      {glyphs[name]}
    </svg>
  )
}
