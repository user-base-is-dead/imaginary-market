import { randomBytes } from 'node:crypto'
import { mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { and, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm'
import sharp from 'sharp'
import { db, schema } from '../db/client.js'
import { iso, rowsOf } from '../db/raw.js'
import { env } from '../env.js'
import { roomChanged, userChanged } from './chat-server.js'
import { fail } from './http.js'
import { queue } from './queue.js'
import { getSetting, setSetting } from './settings.js'

/*
 * Every uploaded picture is made small here first (with sharp, which is open source), then kept in
 * media-storage/photos on this computer. The original is never written down, and the database only
 * holds the address. This is the only way in: the shop, the chats, the web app and the Android app
 * all send their pictures through compress(). They make them small themselves first where they can (web-app/src/lib/shrink.ts,
 * SmallPhoto.kt), and such a picture is only checked here, which takes a tenth of the work. A product photo is stored with a smaller copy.
 *
 * The table "photos" lists everything stored. A picture leaves the storage the moment it is replaced;
 * if that fails it is tried again, and cleanPhotos() also takes out uploads that were never used.
 */

/**
 * The size each kind of picture is kept at. `crop` cuts it to exactly that shape, the others keep
 * their own. `kb` is what it may weigh at most, always under 1 MB. Few pictures get near it: a heavier one is made
 * a little smaller, never blurrier, because a slightly smaller picture still looks clean.
 */
const KINDS = {
  product: { width: 1200, height: 1200, crop: false, kb: 500 },
  /** goes next to a product photo, for cards and lists */
  small: { width: 600, height: 600, crop: false, kb: 160 },
  /** profile and store pictures */
  avatar: { width: 320, height: 320, crop: true, kb: 80 },
  /** the wide background of a profile or store */
  cover: { width: 1600, height: 500, crop: true, kb: 500 },
  /** the home page's slides */
  banner: { width: 2000, height: 2000, crop: false, kb: 900 },
  /** sent to Support, for a day. A whole phone screenshot keeps its size, so its small text can be read. */
  chat: { width: 2400, height: 2400, crop: false, kb: 900 },
} as const
export type PhotoKind = Exclude<keyof typeof KINDS, 'small'>
/** The least that still looks like the original: below it small text and faces get soft, above it files only get bigger. */
const QUALITY = 84

/** One picture for each processor at a time, on one thread each: more would not be faster, only take more memory. */
sharp.concurrency(1)
sharp.cache(false)
const inTurn = queue(Math.min(availableParallelism(), 8))

/** The address of a picture stored by this site. Pictures from anywhere else are refused. */
export const photoUrl = /^\/uploads\/[a-f0-9]{32}\.webp$/

/**
 * Shrinks a picture to the size of its kind and saves it as WebP. Nothing but the picture
 * itself stays: the place and camera a phone writes into its photos are left out.
 */
export async function compress(input: Buffer, kind: keyof typeof KINDS) {
  return (await inTurn(() => ready(input, kind), { quick: true })) ?? inTurn(() => shrink(input, kind))
}

/**
 * The picture alone out of a WebP file. Browsers add the colour profile sRGB, which is what everybody takes a picture for
 * without one. Null for a file with anything else in it, such as another profile, a place or an animation.
 */
function bare(file: Buffer) {
  if (file.length < 20 || file.toString('latin1', 0, 4) !== 'RIFF' || file.toString('latin1', 8, 12) !== 'WEBP') return null
  const parts: Buffer[] = []
  for (let at = 12; at + 8 <= file.length; ) {
    const name = file.toString('latin1', at, at + 4)
    const size = file.readUInt32LE(at + 4)
    const part = Buffer.from(file.subarray(at, at + 8 + size + (size % 2)))
    if (name === 'VP8X' && size === 10) part[8] &= 0x10 // of what it announces, only see-through stays
    if (name === 'ICCP') {
      if (!part.toString('latin1').replaceAll('\0', '').includes('sRGB')) return null
    } else if (['VP8X', 'ALPH', 'VP8 ', 'VP8L'].includes(name)) parts.push(part)
    else return null
    at += part.length
  }
  const head = Buffer.from('RIFF....WEBP', 'latin1')
  head.writeUInt32LE(4 + parts.reduce((sum, p) => sum + p.length, 0), 4)
  return Buffer.concat([head, ...parts])
}

/** The picture as it came, if that is already the way we keep it: a whole WebP of the right size. */
async function ready(input: Buffer, kind: keyof typeof KINDS) {
  const { width, height, crop, kb } = KINDS[kind]
  const photo = bare(input)
  if (!photo || photo.length > kb * 1024) return null
  try {
    const m = await sharp(photo).metadata()
    if (crop ? m.width !== width || m.height !== height : m.width > width || m.height > height) return null
    // Reads all of it, to be sure it is a whole picture, but keeps next to nothing of it in memory.
    await sharp(photo, { failOn: 'warning' }).resize(8, 8, { fit: 'fill', kernel: 'nearest' }).raw().toBuffer()
    return photo
  } catch {
    return null
  }
}

async function shrink(input: Buffer, kind: keyof typeof KINDS) {
  const { width, height, crop, kb } = KINDS[kind]
  try {
    const image = sharp(input, { limitInputPixels: 60_000_000 })
    const { format } = await image.metadata()
    if (!format || !['png', 'jpeg', 'webp'].includes(format)) throw Error('Not a picture we take')
    const { data, info } = await image
      .rotate()
      .resize(width, height, { fit: crop ? 'cover' : 'inside', withoutEnlargement: !crop })
      .toColourspace('srgb')
      .raw()
      .toBuffer({ resolveWithObject: true })
    const raw = { width: info.width, height: info.height, channels: info.channels }
    const at = (scale: number) => {
      const picture = sharp(data, { raw })
      if (scale < 1) picture.resize(Math.max(1, Math.round(info.width * scale)))
      return picture.webp({ quality: QUALITY, effort: 4, smartSubsample: true }).toBuffer()
    }
    let photo = await at(1)
    // One that is cut to a shape has to keep it, and is too small to ever weigh much.
    for (let scale = 1; !crop && photo.length > kb * 1024; ) photo = await at((scale *= Math.min(0.92, Math.sqrt((kb * 1024) / photo.length))))
    return photo
  } catch {
    return fail(415, 'Use a PNG, JPG or WebP image')
  }
}

const { products: P, stores: S, users: U, photos: F, supportMessages: HM } = schema

/** Compresses and stores a picture, and returns its address. The small copy of a product photo has the same address with "-s". */
export async function savePhoto(input: Buffer, kind: PhotoKind, userId: string | null = null, expiresAt: Date | null = null) {
  const { url, bytes } = await store(input, kind)
  await db.insert(F).values({ name: nameOf(url)!, url, kind, bytes, userId, expiresAt })
  return url
}
/** The picture of a group or channel. The chat server hands it over and keeps the address. */
export async function saveRoomPhoto(input: Buffer, uid: number) {
  const [user] = await db.select({ id: U.id }).from(U).where(eq(U.uid, uid))
  const { url, bytes } = await store(input, 'avatar')
  await db.insert(F).values({ name: nameOf(url)!, url, kind: 'avatar', bytes, userId: user?.id ?? null })
  return { url, bytes }
}
/** Under its real name only once all of it is there, so a full disk or a crash leaves no half picture. */
async function write(file: string, data: Buffer) {
  const path = join(env.photoDir, file)
  await writeFile(path + '.part', data)
  await rename(path + '.part', path)
}
async function store(input: Buffer, kind: PhotoKind) {
  const photo = await compress(input, kind)
  const copy = kind === 'product' ? await compress(photo, 'small') : null
  const name = randomBytes(16).toString('hex')
  const bytes = photo.length + (copy?.length ?? 0)
  try {
    await mkdir(env.photoDir, { recursive: true })
    if (copy) await write(name + '-s.webp', copy)
    await write(name + '.webp', photo)
    return { url: `/uploads/${name}.webp`, bytes }
  } catch (e) {
    console.error('Photo not saved:', (e as Error).message)
    for (const file of [name, name + '-s']) await rm(join(env.photoDir, file + '.webp'), { force: true }).catch(() => undefined)
    return fail(503, 'The photo could not be saved. Try again in a moment.')
  }
}

/** The part of an address that is the picture's own. */
const HEX = '[a-f0-9]{32}'
export const nameOf = (url: string) => new RegExp(HEX).exec(url)?.[0] ?? null
const named = (column: unknown) => sql`substring(${column} from ${sql.raw(`'${HEX}'`)})`

/** Everywhere a picture is shown right now: which picture, the kind of place, what to call it, its page, and whose it is. */
export const USES = sql`(
  select ${named(sql`avatar`)} as name, 'profile' as place, '@' || username as title, '/u/' || username as link, id as owner from users where avatar is not null
  union all select ${named(sql`cover`)}, 'profile-cover', '@' || username, '/u/' || username, id from users where cover is not null
  union all select ${named(sql`logo`)}, 'store', name, '/store/' || slug, owner_id from stores where logo is not null
  union all select ${named(sql`cover`)}, 'store-cover', name, '/store/' || slug, owner_id from stores where cover is not null
  union all select ${named(sql`p.image`)}, 'product', p.title, '/p/' || p.slug, s.owner_id from products p join stores s on s.id = p.store_id where p.image is not null
  union all select substring(more.url from ${sql.raw(`'${HEX}'`)}), 'product', p.title, '/p/' || p.slug, s.owner_id from products p join stores s on s.id = p.store_id cross join jsonb_array_elements_text(p.images) as more(url)
  union all select (regexp_matches(value::text, ${sql.raw(`'${HEX}'`)}, 'g'))[1], 'home', '', '/', null from site_settings where key in ('home-layout', 'banner-photos')
  union all select ${named(sql`m.storage_key`)}, 'room', r.title, '', u.id from chat.rooms r join chat.media m on m.id = r.photo_id left join users u on u.uid = m.owner_id
  union all select ${named(sql`m.photo`)}, 'support', t.subject, '/admin/support?thread=' || t.id, m.author_id from support_messages m join support_threads t on t.id = m.thread_id where m.photo is not null
)`

const inUse = async (name: string) => rowsOf(await db.execute(sql`select 1 from ${USES} u where u.name = ${name} limit 1`)).length > 0

type Stored = Pick<typeof F.$inferSelect, 'name' | 'url' | 'kind'>
const RETRY = 10 * 60_000

/** Takes a picture out of the storage. When that fails it stays on the list, to be tried again. */
async function erase({ name, url, kind }: Stored) {
  try {
    // Only product photos have a small copy; for a picture that was only found, look for one too.
    for (const file of kind === 'product' || !kind ? [name, name + '-s'] : [name]) await rm(join(env.photoDir, file + '.webp'), { force: true })
    await db.delete(F).where(eq(F.name, name))
    return true
  } catch (e) {
    console.error('Photo not removed yet:', (e as Error).message)
    const retryAt = new Date(Date.now() + RETRY)
    await db.insert(F).values({ name, url, kind, retryAt }).onConflictDoUpdate({ target: F.name, set: { retryAt } })
    return false
  }
}
/** Several at once, a few at a time. Answers how many are gone. */
async function eraseAll(rows: Stored[]) {
  const left = [...rows]
  let gone = 0
  await Promise.all(
    Array.from({ length: 5 }, async () => {
      for (let row = left.pop(); row; row = left.pop()) if (await erase(row)) gone++
    }),
  )
  return gone
}
const stored = { name: F.name, url: F.url, kind: F.kind }

/** Removes a picture that was replaced or whose owner is gone, unless something still shows it. */
export async function dropPhoto(url: string | null) {
  if (!url || !photoUrl.test(url)) return
  const name = nameOf(url)!
  try {
    if (await inUse(name)) return
    const [row] = await db.select(stored).from(F).where(eq(F.name, name))
    await erase(row ?? { name, url, kind: '' })
  } catch (e) {
    console.error('Old photo not removed:', (e as Error).message)
  }
}

/** Whether a picture someone wants to put somewhere is still stored. A chat photo can't be used elsewhere: it won't last. */
export async function stillStored(url: string) {
  const [row] = await db.select({ kind: F.kind }).from(F).where(eq(F.name, nameOf(url) ?? ''))
  return row !== undefined && row.kind !== 'chat'
}

/**
 * Runs every minute. Chat photos go when their day is over, failed removals are tried again, and
 * uploads that were never saved anywhere go after a day. Pictures that were only found in the
 * storage are never removed by themselves: another copy of the site may be using them.
 */
export async function cleanPhotos(everything = true) {
  const now = new Date()
  const mayTry = or(isNull(F.retryAt), lte(F.retryAt, now))
  const due = await db.select(stored).from(F).where(and(lte(F.expiresAt, now), mayTry)).limit(100)
  if (due.length) {
    const urls = due.map((d) => d.url)
    await db.update(HM).set({ photo: null }).where(inArray(HM.photo, urls))
    await eraseAll(due)
  }
  if (!everything) return
  // A picture picked for a group that was never made, or that was replaced.
  await db.execute(sql`delete from chat.media m where m.created_at < now() - interval '1 day' and not exists (select 1 from chat.rooms r where r.photo_id = m.id)`)
  const lost = rowsOf<Stored>(
    await db.execute(sql`
      select p.name, p.url, p.kind from photos p
      where not exists (select 1 from ${USES} u where u.name = p.name)
        and case
          when p.retry_at is not null then p.retry_at <= now()
          when p.kind = '' then false
          when p.kind = 'chat' then p.created_at < now() - interval '1 hour'
          else p.created_at < now() - interval '1 day'
        end
      limit 100`),
  )
  if (lost.length) await eraseAll(lost)
}

/** Puts a new picture (or none) on a person or a store, and removes the one it had. */
export async function setUserPhoto(id: string, kind: 'avatar' | 'cover', url: string | null) {
  const old = await db.transaction(async (tx) => {
    const [row] = await tx.select({ url: U[kind] }).from(U).where(eq(U.id, id)).for('update')
    await tx.update(U).set({ [kind]: url }).where(eq(U.id, id))
    return row?.url ?? null
  })
  await userChanged(id)
  if (old !== url) await dropPhoto(old)
}
export async function setStorePhoto(id: string, kind: 'logo' | 'cover', url: string | null) {
  const old = await db.transaction(async (tx) => {
    const [row] = await tx.select({ url: S[kind] }).from(S).where(eq(S.id, id)).for('update')
    await tx.update(S).set({ [kind]: url }).where(eq(S.id, id))
    return row?.url ?? null
  })
  if (old !== url) await dropPhoto(old)
}

/* ------------------------------ For the admin ------------------------------ */

/** Compares the list with what is really stored: adds pictures it doesn't know, forgets ones that are gone. */
export async function checkStorage() {
  const started = Date.now()
  const found = new Map<string, { url: string; bytes: number; at: Date }>()
  const add = (file: string, url: string, bytes: number, at: Date) => {
    const [, name, small] = /([a-f0-9]{32})(-s)?$/.exec(file) ?? []
    if (!name) return
    const old = found.get(name)
    found.set(name, { url: small ? (old?.url ?? url.replace('-s.', '.')) : url, bytes: bytes + (old?.bytes ?? 0), at })
  }
  const known = await db.select({ name: F.name, url: F.url, createdAt: F.createdAt }).from(F)
  // A folder that can't be read is a problem, not an empty storage: nothing may be forgotten because of it.
  const files = await readdir(env.photoDir).catch((e) => {
    if (known.length) throw e
    return []
  })
  for (const file of files) {
    const info = await stat(join(env.photoDir, file)).catch(() => null)
    if (info && file.endsWith('.webp')) add(file.slice(0, -5), '/uploads/' + file, info.size, info.mtime)
  }
  const names = new Set(known.map((k) => k.name))
  const fresh = [...found].filter(([name]) => !names.has(name)).map(([name, f]) => ({ name, url: f.url, bytes: f.bytes, createdAt: f.at }))
  for (let i = 0; i < fresh.length; i += 500) await db.insert(F).values(fresh.slice(i, i + 500)).onConflictDoNothing()
  // Only what this storage should hold, and not what was uploaded just now: it may not be listed yet.
  const gone = known.filter((k) => !found.has(k.name) && k.createdAt.getTime() < started - 3_600_000).map((k) => k.name)
  for (let i = 0; i < gone.length; i += 500) await db.delete(F).where(inArray(F.name, gone.slice(i, i + 500)))
  checkedAt = new Date().toISOString()
}
let checkedAt: string | null = null


export const PHOTO_GROUPS = ['all', 'unused', 'chat', 'product', 'people', 'home'] as const
type Group = (typeof PHOTO_GROUPS)[number]
const inGroup: Record<Group, ReturnType<typeof sql>> = {
  all: sql`true`,
  /** a picture uploaded within the hour may still be waiting for its form to be saved */
  unused: sql`(u.uses is null and p.created_at < now() - interval '1 hour')`,
  chat: sql`(p.kind = 'chat' or u.place = 'room')`,
  product: sql`(p.kind = 'product' or p.kind = '' and u.place = 'product')`,
  people: sql`(p.kind in ('avatar', 'cover') and u.place is distinct from 'room' or p.kind = '' and u.place in ('profile', 'profile-cover', 'store', 'store-cover'))`,
  home: sql`(p.kind = 'banner' or p.kind = '' and u.place = 'home')`,
}
const listed = sql`photos p
  left join (
    select x.name, min(x.place) as place, string_agg(coalesce(x.title, '') || ' ' || coalesce(o.username, ''), ' ') as words,
      json_agg(json_build_object('place', x.place, 'title', x.title, 'link', x.link, 'owner', o.username)) as uses
    from ${USES} x left join users o on o.id = x.owner group by x.name
  ) u on u.name = p.name
  left join users up on up.id = p.user_id`
const PAGE = 48

type Use = { place: string; title: string | null; link: string | null; owner: string | null }
type Row = Stored & { bytes: number; by: string | null; created: string; expires: string | null; stuck: boolean; uses: Use[] | null; fresh: boolean }

/** One page of everything stored: whose each picture is, where it is shown, and the totals. */
export async function photoPage(group: Group, q: string, offset: number) {
  const word = '%' + q.toLowerCase().replace(/^@/, '').replace(/[\\%_]/g, '\\$&') + '%'
  const sums = PHOTO_GROUPS.map((g) => sql`count(*) filter (where ${inGroup[g]})::int as ${sql.raw(g + '_n')}, coalesce(sum(p.bytes) filter (where ${inGroup[g]}), 0)::float8 as ${sql.raw(g + '_b')}`)
  const [rows, [total], [size]] = await Promise.all([
    db
      .execute(sql`
        select p.name, p.url, p.kind, p.bytes, up.username as by, ${iso('p.created_at')} as created, ${iso('p.expires_at')} as expires, p.retry_at is not null as stuck, u.uses, p.created_at >= now() - interval '1 hour' as fresh
        from ${listed}
        where ${inGroup[group]} and ${q ? sql`lower(coalesce(u.words, '') || ' ' || coalesce(up.username, '')) like ${word}` : sql`true`}
        order by p.created_at desc, p.name limit ${PAGE + 1} offset ${offset}`)
      .then((r) => rowsOf<Row>(r)),
    db.execute(sql`select ${sql.join(sums, sql`, `)} from ${listed}`).then((r) => rowsOf<Record<string, number>>(r)),
    db.execute(sql`select pg_database_size(current_database())::float8 as bytes`).then((r) => rowsOf<{ bytes: number }>(r)),
  ])
  return {
    photos: rows.slice(0, PAGE).map(({ uses, stuck, fresh, created, expires, ...p }) => {
      const places = uses ?? []
      return {
        name: p.name,
        url: p.url,
        kind: p.kind,
        bytes: p.bytes,
        by: p.by,
        createdAt: created,
        expiresAt: expires,
        state: places.length ? ('used' as const) : fresh ? ('new' as const) : ('unused' as const),
        stuck: stuck && !places.length,
        uses: places.slice(0, 4),
        more: Math.max(0, places.length - 4),
      }
    }),
    more: rows.length > PAGE,
    totals: Object.fromEntries(PHOTO_GROUPS.map((g) => [g, { n: Number(total[g + '_n']), bytes: Number(total[g + '_b']) }])) as Record<Group, { n: number; bytes: number }>,
    storage: { checkedAt },
    database: { bytes: Number(size.bytes) },
  }
}

/** Takes a picture away from wherever it is shown, then out of the storage. */
export async function removePhoto(name: string) {
  const [row] = await db.select(stored).from(F).where(eq(F.name, name))
  if (!row) fail(404, 'This photo is already gone')
  const places = rowsOf<{ place: string }>(await db.execute(sql`select u.place from ${USES} u where u.name = ${name}`)).map((u) => u.place)
  if (places.includes('home')) fail(409, 'This picture is on the home page. Change it under Home page first, then it goes by itself.')
  const { url } = row
  if (places.length) {
    const { faces, rooms } = await db.transaction(async (tx) => {
      const faces = await tx.update(U).set({ avatar: null }).where(eq(U.avatar, url)).returning({ id: U.id })
      await tx.update(U).set({ cover: null }).where(eq(U.cover, url))
      await tx.update(S).set({ logo: null }).where(eq(S.logo, url))
      await tx.update(S).set({ cover: null }).where(eq(S.cover, url))
      await tx.update(P).set({ images: sql`${P.images} - ${url}::text` }).where(sql`${P.images} ? ${url}::text`)
      // The next photo takes the place of a first one that goes.
      await tx.update(P).set({ image: sql`${P.images} ->> 0`, images: sql`${P.images} - 0` }).where(eq(P.image, url))
      await tx.update(HM).set({ photo: null }).where(eq(HM.photo, url))
      const rooms = rowsOf<{ id: string }>(await tx.execute(sql`update chat.rooms r set photo_id = null from chat.media m where m.id = r.photo_id and m.storage_key = ${url} returning r.chat_id::text as id`))
      await tx.execute(sql`delete from chat.media where storage_key = ${url}`)
      return { faces, rooms }
    })
    // Open chats show it at once.
    await userChanged(...faces.map((f) => f.id))
    rooms.forEach((r) => roomChanged(r.id))
  }
  return { gone: await erase(row) }
}

/** Removes unused pictures, up to 100 in one go. Says how many are left. */
export async function removeUnused() {
  const rows = rowsOf<Stored & { bytes: number }>(await db.execute(sql`select p.name, p.url, p.kind, p.bytes from ${listed} where ${inGroup.unused} order by p.created_at limit 101`))
  const batch = rows.slice(0, 100)
  const removed = await eraseAll(batch)
  return { removed, failed: batch.length - removed, more: rows.length > 100 }
}
