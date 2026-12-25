import { z } from 'zod'
import { getBanners, photoUrl } from './photos.js'
import { getSetting, setSetting } from './settings.js'

/*
 * The home page layout an admin builds in Admin → Layout: which sections show
 * and in what order, the banner's fixed height, and each banner slide with its
 * image crop (focus point and zoom), so every slide fills the same frame.
 */

export const SECTION_IDS = ['hero', 'following', 'popular', 'deals', 'budgets', 'topups', 'categories', 'newest'] as const

const devices = ['desktop', 'tablet', 'mobile'] as const
const crop = z.object({
  focusX: z.number().min(0).max(100),
  focusY: z.number().min(0).max(100),
  zoom: z.number().min(100).max(300),
})
const card = crop.extend({
  width: z.number().int().min(136).max(420),
  height: z.number().int().min(80).max(460),
  gap: z.number().int().min(0).max(32),
  radius: z.number().int().min(0).max(36),
})
const targets = [
  'following',
  'popular',
  'deals',
  'topups',
  'categories',
  'newest',
  'category',
  'search',
  'dealsPage',
  'popularPage',
  'followingPage',
  'store',
  'product',
  'wishlist',
] as const
const viewport = z.object({
  height: z.number().int().min(180).max(600).optional(),
  cards: z.partialRecord(z.enum(targets), card).optional(),
  photos: z
    .record(z.uuid(), crop)
    .refine((v) => Object.keys(v).length <= 250, 'Up to 250 custom photos per viewport')
    .optional(),
})

const slide = z.object({
  id: z.string().trim().min(1).max(40),
  image: z
    .string()
    .trim()
    .refine((v) => /^\/[a-z0-9-]+\.webp$/.test(v) || photoUrl.test(v), 'Upload the banner image again'),
  title: z.string().trim().max(80),
  body: z.string().trim().max(200),
  cta: z.string().trim().max(40),
  link: z
    .string()
    .trim()
    .max(300)
    .regex(/^\/(?!\/)/, 'Links must start with / (a page on this site)'),
  tone: z.enum(['dark', 'light']),
  /** where the picture is anchored inside the frame, in % from the left / top */
  focusX: z.number().min(0).max(100),
  focusY: z.number().min(0).max(100),
  /** 100 = fill the frame; more zooms in */
  zoom: z.number().min(100).max(300),
  visible: z.boolean(),
  crops: z.partialRecord(z.enum(devices), crop).optional(),
})

export const layoutSchema = z.object({
  devices: z.partialRecord(z.enum(devices), viewport).optional(),
  /** the banner's height in pixels on a wide screen; it stays fixed whichever slide shows */
  bannerHeight: z.number().int().min(180).max(600),
  /** null until the admin edits the slides: the shop then shows its built-in, translated slides */
  slides: z.array(slide).max(12).nullable(),
  sections: z
    .array(z.object({ id: z.enum(SECTION_IDS), visible: z.boolean(), title: z.string().trim().max(60).default('') }))
    .max(SECTION_IDS.length),
  /** products per shelf row */
  shelfSize: z.number().int().min(4).max(24),
})

export type Layout = z.infer<typeof layoutSchema>

export const DEFAULT_LAYOUT: Layout = {
  bannerHeight: 340,
  slides: null,
  sections: SECTION_IDS.map((id) => ({ id, visible: true, title: '' })),
  shelfSize: 14,
}

/** The saved layout, with any section added since the last save tacked on at the end. */
export async function getLayout(): Promise<Layout> {
  const saved = await getSetting<Layout>('home-layout', DEFAULT_LAYOUT)
  const have = new Set(saved.sections.map((s) => s.id))
  // settings removed since that save are left behind
  const known = Object.fromEntries(Object.entries(saved).filter(([key]) => key in layoutSchema.shape)) as Layout
  return { ...known, sections: [...saved.sections, ...DEFAULT_LAYOUT.sections.filter((s) => !have.has(s.id))] }
}

/** Adds where the built-in banner pictures are, once they are stored outside the code. */
export async function withBanners(layout: Layout) {
  const banners = await getBanners()
  const slides = layout.slides?.map((s) => ({ ...s, image: banners[/^\/([a-z0-9-]+)\.webp$/.exec(s.image)?.[1] ?? ''] ?? s.image })) ?? null
  return { ...layout, slides, banners }
}

export const saveLayout = (l: Layout) => setSetting('home-layout', l)
