/*
 * The light waves behind every page of the site, drawn here and written into the page itself. They need no picture, no
 * stylesheet and no script, so they are there with the first byte of the page, however slow the connection is.
 * It is one still drawing: the browser paints it once and scrolls the page over it.
 */

/** Where the ribbons run, on a 1672 x 941 sheet. */
const VALLEY = 'M-260 236C-160 300 -100 350 -40 392 130 500 240 610 380 658 470 692 560 696 650 682 800 652 940 604 1100 556 1320 488 1520 398 1712 290 1800 240 1880 200 1960 150'
const RISE = 'M300 740C420 700 540 654 640 610 800 540 940 470 1080 390 1230 306 1330 236 1440 160 1530 100 1610 62 1712 18 1800 -20 1880 -50 1960 -80'
const ARC = 'M300 -30C360 -28 420 -20 470 -10 640 22 780 84 880 154 970 216 1040 286 1110 352 1160 400 1200 450 1240 500'
const WING = 'M1120 580C1150 550 1175 528 1200 508 1300 430 1370 356 1450 288 1540 212 1610 164 1712 104 1800 50 1880 10 1960 -40'
const FOOT = 'M1250 846C1350 794 1430 758 1500 718 1580 672 1630 622 1712 548'
const CORNER = 'M-240 520C-160 590 -100 650 -40 706 40 776 80 838 140 884 180 914 216 932 262 960 340 1006 420 1040 520 1070'
const THREAD = 'M-40 528C120 566 250 612 330 640 400 664 440 672 500 686'

/** A soft glow along a ribbon: many thin veils on top of each other. A blur would look the same and keep a slow phone busy. */
const glow = (id, colour, width, strength, steps = 18) => {
  let veils = ''
  for (let i = 1; i <= steps; i++) veils += `<use href='#${id}' stroke-width='${Math.round(width * (i / steps))}'/>`
  return `<g fill='none' stroke='${colour}' stroke-opacity='${+(1 - (1 - strength) ** (1 / steps)).toFixed(4)}'>${veils}</g>`
}
const fade = (id, x1, y1, x2, y2, colour, ...stops) =>
  `<linearGradient id='${id}' gradientUnits='userSpaceOnUse' x1='${x1}' y1='${y1}' x2='${x2}' y2='${y2}'>${stops.map(([at, seen]) => `<stop offset='${at}' stop-color='${colour}' stop-opacity='${seen}'/>`).join('')}</linearGradient>`
/** Lets a glow come and go along its way. Done to the finished glow, not to each veil: those are too faint to fade without showing rings. */
const ends = (id, x1, x2, ...stops) => `${fade(id, x1, 0, x2, 0, '#fff', ...stops)}<mask id='m${id}' maskUnits='userSpaceOnUse' x='-300' y='-300' width='2300' height='1500'><path d='M-300-300H2000V1200H-300Z' fill='url(#${id})'/></mask>`

const drawing = (c) => `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1672 941' preserveAspectRatio='xMidYMid slice'>
<defs>
<path id='V' d='${VALLEY}'/><path id='R' d='${RISE}'/><path id='C' d='${CORNER}'/><path id='A' d='${ARC}'/><path id='W' d='${WING}'/>
${fade('l', 0, 0, 1672, 0, c.line, [0, 0.5], [0.3, 1], [0.72, 0.75], [1, 0.9])}
${ends('r', 720, 1672, [0, 0], [0.5, 1], [1, 1])}${ends('p', 40, 1600, [0, 0], [0.32, 1], [0.66, 1], [1, 0])}${ends('e', 380, 1120, [0, 0], [0.55, 1], [1, 0])}${ends('h', 1200, 1672, [0, 0], [1, 1])}
${fade('a', 470, 0, 1110, 0, c.line, [0, 0.1], [0.45, 0.95], [1, 0])}
${fade('g', 1200, 0, 1672, 0, c.line, [0, 0], [1, 0.9])}
${fade('u', 1500, 330, 1240, 900, c.deep, [0, c.floor], [1, 0])}
<clipPath id='o'><path d='${RISE}V-300H300Z'/></clipPath>
<clipPath id='i'><path d='${ARC}V900H300Z'/></clipPath>
<clipPath id='j'><path d='${WING}V900H1120Z'/></clipPath>
<clipPath id='v'><path d='${VALLEY}V-300H-260Z'/></clipPath>
<clipPath id='k'><path d='${CORNER}V300H-240Z'/></clipPath>
</defs>
<g clip-path='url(#i)' mask='url(#me)'>${glow('A', c.deep, 460, c.shade)}</g>
<g clip-path='url(#v)'><g clip-path='url(#j)' mask='url(#mh)'>${glow('W', c.deep, 460, c.wing)}</g></g>
<path d='${VALLEY}V960H-260Z' fill='url(#u)'/>
<g clip-path='url(#v)' mask='url(#mp)'>${glow('V', c.peach, 420, c.soft)}</g>
<g clip-path='url(#o)' mask='url(#mr)'>${glow('R', c.warm, 340, c.soft)}${glow('R', c.warm, 90, c.edge, 12)}</g>
<g clip-path='url(#k)'>${glow('C', c.warm, 260, c.soft)}${glow('C', c.warm, 80, c.edge, 12)}</g>
<g fill='none' stroke-width='1.6'><use href='#V' stroke='url(#l)'/><path d='${ARC}' stroke='url(#a)'/><path d='${WING}' stroke='url(#g)'/><path d='${FOOT}' stroke='url(#g)'/><path d='${THREAD}' stroke='${c.line}' stroke-opacity='.35'/></g>
</svg>`

const address = (svg) => 'url("data:image/svg+xml,' + svg.replace(/>\s+</g, '><').replace(/[%#<>]/g, (x) => '%' + x.charCodeAt(0).toString(16)) + '")'

const LIGHT = {
  ground: '#dfe6f8',
  /* soft fields of colour under the ribbons */
  fields: 'radial-gradient(46% 60% at 12% 34%,#c9e1fb,#c9e1fb00),radial-gradient(40% 44% at 52% 6%,#c6d2f1,#c6d2f100),radial-gradient(56% 50% at 46% 74%,#f9e6e0,#f9e6e000),radial-gradient(40% 60% at 100% 100%,#bfdffc,#bfdffc00),radial-gradient(34% 40% at 2% 100%,#c8c9ec,#c8c9ec00)',
  svg: { line: '#fff', warm: '#ffeeda', peach: '#fdeae2', deep: '#a3bbe8', soft: 0.72, edge: 0.85, shade: 0.5, wing: 0.85, floor: 0.6 },
}
const DARK = {
  ground: '#0b0f1a',
  fields: 'radial-gradient(46% 60% at 10% 30%,#14243f,#14243f00),radial-gradient(44% 46% at 56% 0%,#1a2140,#1a214000),radial-gradient(56% 46% at 44% 78%,#2a1d17,#2a1d1700),radial-gradient(42% 60% at 100% 100%,#122c4a,#122c4a00)',
  svg: { line: '#c9d8ff', warm: '#c9853f', peach: '#33406b', deep: '#1f3a6d', soft: 0.5, edge: 0.7, shade: 0.5, wing: 0.8, floor: 0.5 },
}
const lines = { light: 1, dark: 0.5 }

export const waves = `html{background:${LIGHT.ground}}
html[data-theme=dark]{background:${DARK.ground}}
html::before,html::after{content:"";position:fixed;inset:0 0 auto;height:100vh;height:100lvh;z-index:-1;pointer-events:none}
html::before{background:${LIGHT.fields}}
html::after{background:${address(drawing(LIGHT.svg))} center/cover no-repeat;opacity:${lines.light}}
html[data-theme=dark]::before{background:${DARK.fields}}
html[data-theme=dark]::after{background-image:${address(drawing(DARK.svg))};opacity:${lines.dark}}
html.support-over{background:none!important}
html.support-over::before,html.support-over::after{display:none}
@media(forced-colors:active),print{html::before,html::after{display:none}}`

/** Puts them at the very top of every page the site serves. */
export const lightWaves = {
  name: 'light-waves',
  transformIndexHtml: () => [{ tag: 'style', attrs: { id: 'waves' }, children: waves, injectTo: 'head-prepend' }],
}
