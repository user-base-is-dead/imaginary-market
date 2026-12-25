import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { and, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm'
import sharp from 'sharp'
import { db, schema } from '../db/client.js'
import { iso, rowsOf } from '../db/raw.js'
import { env } from '../env.js'
import { roomChanged, userChanged } from './chat-server.js'
import { fail } from './http.js'
import { getSetting, setSetting } from './settings.js'

/*
 * Every uploaded picture is made small here first (with sharp, which is open source), then kept
 * in Cloudinary (with CLOUDINARY_URL) or in UPLOAD_DIR on this computer. The database only holds
 * its address. Cloudinary's own resizing is never used, because every size it makes costs credits:
 * a product photo is stored together with a small copy that we make ourselves.
 *
 * The table "photos" lists everything stored. A picture leaves the storage the moment it is replaced;
 * if that fails it is tried again, and cleanPhotos() also takes out uploads that were never used.
 */

/**
 * The size each kind of picture is kept at. `crop` cuts it to exactly that shape, the others keep
 * their own. `kb` is what it should weigh at most: quality is only lowered while it is heavier.
 */
const KINDS = {
  product: { width: 1200, height: 1200, crop: false, kb: 170 },
  /** goes next to a product photo, for cards and lists */
  small: { width: 600, height: 600, crop: false, kb: 50 },
  /** profile and store pictures */
  avatar: { width: 320, height: 320, crop: true, kb: 30 },
  /** the wide background of a profile or store */
  cover: { width: 1600, height: 500, crop: true, kb: 160 },
  /** the home page's slides */
  banner: { width: 2000, height: 2000, crop: false, kb: 300 },
  /** sent to Support, for a day */
  chat: { width: 1280, height: 1280, crop: false, kb: 140 },
} as const
export type PhotoKind = Exclude<keyof typeof KINDS, 'small'>
/** High enough that text and faces stay clean; below 66 WebP starts to look bad. */
const QUALITY = [84, 78, 72, 66]

const FOLDER = 'imaginary'
const cloud = env.cloudinary

/** The address of a picture stored by this site. Pictures from anywhere else are refused. */
export const photoUrl = new RegExp(
  '^(/uploads/[a-f0-9]{32}\\.(png|jpg|webp)' + (cloud ? `|https://res\\.cloudinary\\.com/${cloud.name}/image/upload/v\\d+/${FOLDER}/[a-f0-9]{32}\\.webp` : '') + ')$',
)

/**
 * Shrinks a picture to the size of its kind and saves it as WebP. Nothing but the picture
 * itself stays: the place and camera a phone writes into its photos are left out.
 */
export async function compress(input: Buffer, kind: keyof typeof KINDS) {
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
    let photo: Buffer
    let step = 0
    do {
      photo = await sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } })
        .webp({ quality: QUALITY[step], effort: 5, smartSubsample: true })
        .toBuffer()
    } while (photo.length > kb * 1024 && ++step < QUALITY.length)
    return photo
  } catch {
    return fail(415, 'Use a PNG, JPG or WebP image')
  }
}

/** Cloudinary's signed calls: the secret signs the fields and never leaves this server. */
async function cloudinary(action: 'upload' | 'destroy', fields: Record<string, string>, file?: Buffer) {
  const signed: Record<string, string> = { ...fields, timestamp: String(Math.floor(Date.now() / 1000)) }
  const text = Object.keys(signed).sort().map((k) => `${k}=${signed[k]}`).join('&')
  const form = new FormData()
  for (const [k, v] of Object.entries(signed)) form.set(k, v)
  form.set('api_key', cloud!.key)
  form.set('signature', createHash('sha1').update(text + cloud!.secret).digest('hex'))
  if (file) form.set('file', new Blob([new Uint8Array(file)], { type: 'image/webp' }), 'photo.webp')
  const r = await fetch(`${env.cloudinaryApi}/v1_1/${cloud!.name}/image/${action}`, { method: 'POST', body: form, signal: AbortSignal.timeout(25_000) })
  const result = (await r.json().catch(() => null)) as { version?: number; error?: { message?: string } } | null
  if (!r.ok || !result) throw Error(`Cloudinary ${action} failed (${r.status}): ${result?.error?.message ?? 'no answer'}`)
  return result
}

/** Cloudinary's own list of what is stored. Asked rarely: it allows 500 questions an hour. */
async function cloudAsk<T>(path: string) {
  const r = await fetch(`${env.cloudinaryApi}/v1_1/${cloud!.name}/${path}`, {
    headers: { authorization: 'Basic ' + Buffer.from(`${cloud!.key}:${cloud!.secret}`).toString('base64') },
    signal: AbortSignal.timeout(25_000),
  })
  if (!r.ok) throw Error(`Cloudinary did not answer (${r.status})`)
  return (await r.json()) as T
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
async function store(input: Buffer, kind: PhotoKind) {
  const photo = await compress(input, kind)
  const copy = kind === 'product' ? await compress(input, 'small') : null
  const name = randomBytes(16).toString('hex')
  const bytes = photo.length + (copy?.length ?? 0)
  if (!cloud) {
    await mkdir(env.uploadDir, { recursive: true })
    await writeFile(join(env.uploadDir, name + '.webp'), photo)
    if (copy) await writeFile(join(env.uploadDir, name + '-s.webp'), copy)
    return { url: `/uploads/${name}.webp`, bytes }
  }
  try {
    if (copy) await cloudinary('upload', { public_id: `${FOLDER}/${name}-s` }, copy)
    const { version } = await cloudinary('upload', { public_id: `${FOLDER}/${name}` }, photo)
    return { url: `https://res.cloudinary.com/${cloud.name}/image/upload/v${version}/${FOLDER}/${name}.webp`, bytes }
  } catch (e) {
    console.error((e as Error).message)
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
    for (const file of kind === 'product' || !kind ? [name, name + '-s'] : [name]) {
      if (!url.startsWith('/')) await cloudinary('destroy', { public_id: `${FOLDER}/${file}`, invalidate: 'true' })
      else for (const type of ['.webp', '.png', '.jpg']) await rm(join(env.uploadDir, file + type), { force: true })
    }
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
  if (kind === 'avatar') await userChanged(id)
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

/** Where the built-in banner pictures are kept once `npm run banners` has stored them: { kiro: address }. */
export const getBanners = () => getSetting<Record<string, string>>('banner-photos', {})
export const saveBanners = (b: Record<string, string>) => setSetting('banner-photos', b)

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
  if (cloud) {
    let next = ''
    do {
      const page = await cloudAsk<{ resources: { public_id: string; secure_url: string; bytes: number; created_at: string }[]; next_cursor?: string }>(
        `resources/image/upload?prefix=${FOLDER}/&max_results=500` + (next && '&next_cursor=' + encodeURIComponent(next)),
      )
      for (const r of page.resources) add(r.public_id, r.secure_url, r.bytes, new Date(r.created_at))
      next = page.next_cursor ?? ''
    } while (next)
  } else {
    for (const file of await readdir(env.uploadDir).catch(() => [])) {
      const info = await stat(join(env.uploadDir, file)).catch(() => null)
      if (info && /\.(webp|png|jpg)$/.test(file)) add(file.replace(/\.\w+$/, ''), '/uploads/' + file, info.size, info.mtime)
    }
  }
  const known = await db.select({ name: F.name, url: F.url, createdAt: F.createdAt }).from(F)
  const names = new Set(known.map((k) => k.name))
  const fresh = [...found].filter(([name]) => !names.has(name)).map(([name, f]) => ({ name, url: f.url, bytes: f.bytes, createdAt: f.at }))
  for (let i = 0; i < fresh.length; i += 500) await db.insert(F).values(fresh.slice(i, i + 500)).onConflictDoNothing()
  // Only what this storage should hold, and not what was uploaded just now: it may not be listed yet.
  const gone = known.filter((k) => !found.has(k.name) && k.url.startsWith('/') === !cloud && k.createdAt.getTime() < started - 3_600_000).map((k) => k.name)
  for (let i = 0; i < gone.length; i += 500) await db.delete(F).where(inArray(F.name, gone.slice(i, i + 500)))
  checked = { at: new Date().toISOString(), plan: cloud ? await planUse() : null }
}
let checked: { at: string; plan: { used: number; limit: number } | null } | null = null

/** How much of Cloudinary's monthly credits is used up. */
async function planUse() {
  const u = await cloudAsk<{ credits?: { usage?: number; limit?: number } }>('usage').catch(() => null)
  return u?.credits?.limit ? { used: u.credits.usage ?? 0, limit: u.credits.limit } : null
}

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
    storage: { cloud: Boolean(cloud), checkedAt: checked?.at ?? null, plan: checked?.plan ?? null },
    database: { bytes: Number(size.bytes), limit: /\.aivencloud\.com$/.test(env.databaseUrl ? new URL(env.databaseUrl).hostname : '') ? 1024 ** 3 : null },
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
      await tx.update(P).set({ image: null }).where(eq(P.image, url))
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
