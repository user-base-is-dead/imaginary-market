/*
 * Draws src/styles/coins.ttf and coins-old.ttf: a font with three characters, each one a currency's coin in its own colours.
 * ₹ rupee, ₮ USDT, ＄ dollar (the wide one, so a "$" somebody types stays a "$").
 * The two differ only in how the colours are stored. Browsers draw coins.ttf as shapes, with smooth edges;
 * coins-old.ttf is for browsers that can't (Windows leaves steps on the edges of that kind).
 * Prices are written with these characters, and coins.css puts this font in front of the others.
 * Only needed after changing a coin here:  node coins-font.mjs
 */
import { writeFileSync } from 'node:fs'

const EM = 1000
/** The coin's radius and centre: as wide as a line of text is tall, in the middle of the digits. */
const RADIUS = 450
const MIDDLE = { x: RADIUS + 15, y: 364 }
const ADVANCE = 2 * RADIUS + 200

const STROKE = 2.7
const coins = [
  { char: '＄', paint: 0x2f6fd0, line: 'M12 2.5V21.5M16.6 6.2H9.9C5.9 6.2 5.9 12.1 9.9 12.1H14.1C18.1 12.1 18.1 18 14.1 18H7' },
  { char: '₮', paint: 0x26a17b, fill: 'M17.922 17.383v-.002c-.11.008-.677.042-1.942.042-1.01 0-1.721-.03-1.971-.042v.003c-3.888-.171-6.79-.848-6.79-1.658 0-.809 2.902-1.486 6.79-1.66v2.644c.254.018.982.061 1.988.061 1.207 0 1.812-.05 1.925-.06v-2.643c3.88.173 6.775.85 6.775 1.658 0 .81-2.895 1.485-6.775 1.657m0-3.59v-2.366h5.414V7.819H8.595v3.608h5.414v2.365c-4.4.202-7.709 1.074-7.709 2.118 0 1.044 3.309 1.915 7.709 2.118v7.582h3.913v-7.584c4.393-.202 7.694-1.073 7.694-2.116 0-1.043-3.301-1.914-7.694-2.117' },
  { char: '₹', paint: 0xe8751a, line: 'M6.5 4H17.5M6.5 8.7H17.5M6.5 4H9.7C15.9 4 15.9 13.4 9.7 13.4H6.5L14.1 20.2' },
].sort((a, b) => a.char.codePointAt() - b.char.codePointAt())

/** An SVG path as lists of points; curves become short straight pieces. */
function flatten(d) {
  const parts = d.match(/[a-zA-Z]|-?(?:\d+\.\d*|\.\d+|\d+)/g)
  const lines = []
  let at = [0, 0], start = at, command = ''
  for (let i = 0; i < parts.length; ) {
    if (/[a-zA-Z]/.test(parts[i])) command = parts[i++]
    const kind = command.toUpperCase()
    const from = command === kind ? [0, 0] : at
    const next = () => Number(parts[i++])
    const point = () => [from[0] + next(), from[1] + next()]
    if (kind === 'M') {
      at = start = point()
      lines.push([at])
      command = command === 'M' ? 'L' : 'l'
      continue
    }
    if (kind === 'H') at = [from[0] + next(), at[1]]
    else if (kind === 'V') at = [at[0], from[1] + next()]
    else if (kind === 'L') at = point()
    else if (kind === 'C') {
      const [p, a, b, c] = [at, point(), point(), point()]
      for (let s = 1; s < 10; s++) {
        const t = s / 10, u = 1 - t
        lines.at(-1).push([0, 1].map((k) => u * u * u * p[k] + 3 * u * u * t * a[k] + 3 * u * t * t * b[k] + t * t * t * c[k]))
      }
      at = c
    } else throw Error('Unknown path command ' + command)
    lines.at(-1).push(at)
  }
  return lines
}

const area = (points) => points.reduce((sum, [x, y], i) => { const [a, b] = points[(i + 1) % points.length]; return sum + x * b - a * y }, 0)
/** Points [x, y, on the curve?] in font units, always clockwise so that overlapping pieces add up. */
const clockwise = (points) => (area(points) > 0 ? points.toReversed() : points)
const disc = (x, y, r) =>
  clockwise(Array.from({ length: 16 }, (_, i) => {
    const on = i % 2 === 0, turn = (i * Math.PI) / 8, far = on ? r : r / Math.cos(Math.PI / 8)
    return [x + far * Math.cos(turn), y + far * Math.sin(turn), on]
  }))

function mark({ line, fill }) {
  if (fill) {
    const k = RADIUS / 16
    return flatten(fill).map((points) => points.map(([x, y]) => [MIDDLE.x + (x - 16) * k, MIDDLE.y - (y - 16) * k, true]))
  }
  const k = (RADIUS / 16) * 0.92, r = (STROKE / 2) * k
  return flatten(line).flatMap((points) => {
    const p = points.map(([x, y]) => [MIDDLE.x + (x - 12) * k, MIDDLE.y - (y - 12) * k])
    const pieces = p.map(([x, y]) => disc(x, y, r))
    for (let i = 1; i < p.length; i++) {
      const [[a, b], [c, d]] = [p[i - 1], p[i]]
      const long = Math.hypot(c - a, d - b)
      if (!long) continue
      const [nx, ny] = [((b - d) / long) * r, ((c - a) / long) * r]
      pieces.push(clockwise([[a + nx, b + ny, true], [c + nx, d + ny, true], [c - nx, d - ny, true], [a - nx, b - ny, true]]))
    }
    return pieces
  })
}

/* Glyphs: 0 missing, 1–3 the characters, 4 the disc, 5–7 the white marks. */
const round = [disc(MIDDLE.x, MIDDLE.y, RADIUS)]
const glyphs = [[], ...coins.map(() => round), round, ...coins.map(mark)]
  .map((contours) => contours.map((points) => points.map(([x, y, on]) => [Math.round(x), Math.round(y), on])))

const u8 = (...n) => Buffer.from(n.map((v) => v & 255))
const u16 = (...n) => Buffer.concat(n.map((v) => u8(v >> 8, v)))
const u32 = (...n) => Buffer.concat(n.map((v) => u8(v >>> 24, v >>> 16, v >>> 8, v)))
const bytes = Buffer.concat
const pad = (b) => bytes([b, Buffer.alloc((4 - (b.length % 4)) % 4)])

const bounds = (contours) => {
  const all = contours.flat()
  if (!all.length) return [0, 0, 0, 0]
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}
const shapes = glyphs.map((contours) => {
  if (!contours.length) return Buffer.alloc(0)
  const points = contours.flat()
  let end = -1
  const steps = (k) => u16(...points.map((p, i) => p[k] - (i ? points[i - 1][k] : 0)))
  return pad(bytes([
    u16(contours.length, ...bounds(contours)),
    u16(...contours.map((c) => (end += c.length))),
    u16(0),
    u8(...points.map((p) => (p[2] ? 1 : 0))),
    steps(0),
    steps(1),
  ]))
})
const starts = shapes.reduce((list, s) => [...list, list.at(-1) + s.length], [0])
const box = bounds(glyphs.flat())
const codes = coins.map((c) => c.char.codePointAt())
const count = glyphs.length

const segments = [...codes.map((code, i) => [code, code, i + 1 - code]), [0xffff, 0xffff, 1]]
const map = bytes([
  u16(segments.length * 2, 8, 2, segments.length * 2 - 8),
  u16(...segments.map((s) => s[1])), u16(0),
  u16(...segments.map((s) => s[0])),
  u16(...segments.map((s) => s[2])),
  u16(...segments.map(() => 0)),
])
const names = [[1, 'Coins'], [2, 'Regular'], [3, 'Imaginary Market Coins'], [4, 'Coins'], [5, 'Version 1.0'], [6, 'Coins-Regular']]
const texts = names.map(([, text]) => Buffer.from(text, 'utf16le').swap16())
let offset = 0
const records = names.map(([id], i) => { const r = u16(3, 1, 0x409, id, texts[i].length, offset); offset += texts[i].length; return r })
const colour = (rgb) => u8(rgb, rgb >> 8, rgb >> 16, 255)

/** Each coin is two layers, [shape, colour]: the disc, then its white mark. */
const layers = coins.flatMap((_, i) => [[coins.length + 1, i], [coins.length + 2 + i, coins.length]])
const oldColours = bytes([u16(0, coins.length), u32(14, 14 + coins.length * 6), u16(layers.length),
  ...coins.map((_, i) => u16(i + 1, i * 2, 2)), ...layers.map((l) => u16(...l))])
function smoothColours() {
  const n = coins.length
  const u24 = (v) => u8(v >> 16, v >> 8, v)
  const bases = bytes([u32(n), ...coins.map((_, i) => bytes([u16(i + 1), u32(4 + n * 6 + i * 6)])), ...coins.map((_, i) => bytes([u8(1, 2), u32(i * 2)]))])
  const drawn = layers.map(([shape, paint]) => bytes([u8(10), u24(6), u16(shape), u8(2), u16(paint, 0x4000)]))
  const list = u32(layers.length, ...layers.map((_, i) => 4 + layers.length * 4 + i * 11))
  return bytes([u16(1, 0), u32(0, 0), u16(0), u32(34, 34 + bases.length, 0, 0, 0), bases, list, ...drawn])
}

const tables = {
  CPAL: bytes([u16(0, coins.length + 1, 1, coins.length + 1), u32(14), u16(0), ...coins.map((c) => colour(c.paint)), colour(0xffffff)]),
  'OS/2': bytes([u16(4, ADVANCE, 400, 5, 0, 650, 600, 0, 75, 650, 600, 0, 350, 50, 300, 0), Buffer.alloc(10), u32(0, 0, 0, 0), Buffer.from('IMKT'),
    u16(0x40, codes[0], codes.at(-1), 800, -200, 0, 900, 300), u32(1, 0), u16(546, 728, 0, 32, 1)]),
  cmap: bytes([u16(0, 1, 3, 1), u32(12), u16(4, map.length + 6, 0), map]),
  gasp: u16(1, 1, 0xffff, 0b1010), // smooth at every size, in both directions
  glyf: bytes(shapes),
  head: bytes([u32(0x10000, 0x10000, 0, 0x5f0f3cf5), u16(0b0011, EM), u32(0, 0, 0, 0), u16(...box, 0, 8, 2, 1, 0)]),
  hhea: bytes([u32(0x10000), u16(800, -200, 0, ADVANCE, box[0], ADVANCE - box[2], box[2], 1, 0, 0, 0, 0, 0, 0, 0, count)]),
  hmtx: u16(...glyphs.flatMap((g) => [ADVANCE, bounds(g)[0]])),
  loca: u32(...starts),
  maxp: bytes([u32(0x10000), u16(count, Math.max(...glyphs.map((g) => g.flat().length)), Math.max(...glyphs.map((g) => g.length)), 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0)]),
  name: bytes([u16(0, names.length, 6 + names.length * 12), ...records, ...texts]),
  post: bytes([u32(0x30000, 0), u16(-100, 50), u32(0, 0, 0, 0, 0)]),
}

const sum = (b) => { let s = 0; for (let i = 0; i < b.length; i += 4) s = (s + b.readUInt32BE(i)) >>> 0; return s }
function write(file, tables) {
  const tags = Object.keys(tables).sort((a, b) => (a < b ? -1 : 1))
  const power = 2 ** Math.floor(Math.log2(tags.length))
  const header = [u32(0x10000), u16(tags.length, power * 16, Math.log2(power), (tags.length - power) * 16)]
  let place = 12 + tags.length * 16, head = 0
  for (const tag of tags) {
    const body = pad(tables[tag])
    if (tag === 'head') head = place
    header.push(Buffer.from(tag), u32(sum(body), place, tables[tag].length))
    place += body.length
  }
  const font = bytes([...header, ...tags.map((tag) => pad(tables[tag]))])
  font.writeUInt32BE((0xb1b0afba - sum(font)) >>> 0, head + 8)
  writeFileSync(new URL('./src/styles/' + file, import.meta.url), font)
  console.log(file, font.length, 'bytes')
}
write('coins.ttf', { ...tables, COLR: smoothColours() })
write('coins-old.ttf', { ...tables, COLR: oldColours })
