import { randomBytes } from 'node:crypto'
import { and, desc, eq, lt, ne, type SQL } from 'drizzle-orm'
import type { Context } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import { db, logins, loginSchema, schema } from '../db/client.js'
import { env } from '../env.js'
import { loginOf } from './accounts.js'
import { devicesSignedOut } from './chat-server.js'
import { securityEmail } from './email-templates.js'
import { clientIp, clientZone, deviceOf, placeOf } from './geo.js'
import { sendMail } from './mail.js'

/*
 * Which devices are signed in, and from where. A session keeps one row for every place it was used from: when the
 * same device turns up somewhere else, the old row stays as it was and a new one is added next to it.
 */
const { sessions: S, signInPlaces: P } = loginSchema
const KEEP_DAYS = 90
const FRESH = 5 * 60_000

/* ---------------------------------- Live ---------------------------------- */

const watchers = new Map<string, Set<() => void>>()
/** Calls back whenever this person's list of sign-ins changes. */
export function watchSignIns(userId: string, fn: () => void) {
  const set = watchers.get(userId) ?? new Set()
  watchers.set(userId, set.add(fn))
  return () => {
    set.delete(fn)
    if (!set.size) watchers.delete(userId)
  }
}
const changed = (userId: string) => watchers.get(userId)?.forEach((fn) => fn())

/** Signs devices out. Every way of ending a session goes through here, so open pages hear of it at once. */
export async function endSessions(where: SQL | undefined) {
  const gone = await logins.delete(S).where(where).returning({ id: S.id, userId: S.userId, deviceId: S.deviceId })
  for (const s of gone) last.delete(s.id)
  devicesSignedOut(gone.map((s) => s.deviceId))
  for (const user of new Set(gone.map((s) => s.userId))) changed(user)
  return gone.length
}

/* --------------------------------- Places --------------------------------- */

const made = new WeakMap<Context, string>()
/** A random mark on this browser, so signing in again from it isn't called a new device. */
export function deviceId(c: Context) {
  const id = made.get(c) ?? getCookie(c, 'im_device')
  if (id && /^[\w-]{22}$/.test(id)) return id
  const fresh = randomBytes(16).toString('base64url')
  made.set(c, fresh)
  setCookie(c, 'im_device', fresh, { httpOnly: true, sameSite: 'Lax', secure: env.production, path: '/', maxAge: 390 * 86_400 })
  return fresh
}

const last = new Map<string, { from: string; zone: string; at: number }>()
type Seen = { id: string; userId: string; kind: 'shop' | 'admin'; admin?: boolean }

/** Notes that a session is in use here and now. Cheap when nothing changed: it writes every few minutes. */
export async function noteUse(c: Context, s: Seen, signingIn = false) {
  const ip = clientIp(c)
  const agent = (c.req.header('user-agent') ?? '').slice(0, 400)
  const zone = clientZone(c)
  const from = ip + '|' + agent
  const before = last.get(s.id)
  if (before && before.from === from && (!zone || zone === before.zone) && Date.now() - before.at < FRESH) return
  last.set(s.id, { from, zone: zone || (before?.zone ?? ''), at: Date.now() })

  const place = await placeOf(ip, zone)
  const { browser, system, type } = deviceOf(agent)
  const now = new Date()
  // The city of a phone's address wanders by itself, so a new place means another region, network kind or device.
  const spot = [place.local ? 'local' : place.country + '/' + place.region, place.vpn === 'network' ? 'vpn' : '', browser, system].join('|')
  const [row] = await logins
    .insert(P)
    .values({ userId: s.userId, sessionId: s.id, kind: s.kind, spot, device: deviceId(c), browser, system, type, ip, ...place, firstAt: now, seenAt: now })
    .onConflictDoUpdate({
      target: [P.sessionId, P.spot],
      set: { seenAt: now, ip, network: place.network, ...(zone && { vpn: place.vpn, ...(place.local && { country: place.country }) }) },
    })
    .returning()
  if (row.firstAt.getTime() !== now.getTime()) return
  changed(s.userId)
  await warn(row, signingIn, s.admin).catch((e) => console.error('Could not send a sign-in warning', e))
}

/**
 * An email when a new device signs in, or a signed-in one turns up in a country it was never in. An admin also hears
 * of a session that turns up in a browser or system never seen on the account: its cookie may have been copied.
 */
async function warn(row: typeof P.$inferSelect, signingIn: boolean, admin = false) {
  const known = await logins.select({ device: P.device, country: P.country, browser: P.browser, system: P.system }).from(P).where(and(eq(P.userId, row.userId), ne(P.id, row.id)))
  if (!known.length) return
  const newDevice = signingIn && !known.some((k) => k.device === row.device)
  const newCountry = Boolean(row.country) && !known.some((k) => !k.country || k.country === row.country)
  const newBrowser = admin && !signingIn && !known.some((k) => k.browser === row.browser && k.system === row.system)
  if (!newDevice && !newCountry && !newBrowser) return
  const where = [row.city, row.region !== row.city ? row.region : '', row.country && new Intl.DisplayNames('en', { type: 'region' }).of(row.country)].filter(Boolean).join(', ')
  await tell(row.userId, {
    title: newDevice ? 'New sign-in to your account' : newBrowser ? 'Your admin session is used in another browser' : 'Your account was used from a new country',
    intro: newDevice ? 'Someone signed in to your account on a device we haven’t seen before.' : newBrowser ? 'A signed-in session of yours turned up in a browser we haven’t seen on your account. If that isn’t you, sign it out.' : 'A device that is signed in to your account turned up in another country.',
    facts: [
      ['Device', [row.browser, row.system].filter(Boolean).join(' on ') || 'Unknown device'],
      ['Place', where || 'Unknown'],
      ['IP address', row.ip || 'Unknown'],
      ...(row.vpn ? [['Note', 'This looks like a VPN or proxy, so the real place may be different.'] as [string, string]] : []),
    ],
  })
}

const mails = new Map<string, { day: number; n: number }>()
/** Security mail to the account's own confirmed address, a few a day at most. */
export async function tell(userId: string, note: { title: string; intro: string; facts?: [string, string][] }) {
  const [login, [user]] = await Promise.all([loginOf(userId), db.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, userId))])
  if (!login?.emailVerifiedAt || !user) return
  const day = Math.floor(Date.now() / 86_400_000)
  const sent = mails.get(userId)
  if (sent?.day === day && sent.n >= 8) return
  mails.set(userId, { day, n: sent?.day === day ? sent.n + 1 : 1 })
  // Nobody waits for the mail server.
  void sendMail({ to: login.email, ...securityEmail({ name: user.name, at: new Date(), link: env.appOrigin + '/profile/security', ...note }) }).catch((e) =>
    console.error('Could not send a security email', e),
  )
}

/* ---------------------------------- List ---------------------------------- */

/** A session's name outside: enough to point at it, useless for anything else. */
export const publicId = (sessionId: string) => sessionId.slice(0, 20)

export async function signInsOf(kind: 'admin' | 'shop', userId: string, current: string) {
  const [open, places] = await Promise.all([
    logins.select({ id: S.id, kind: S.kind, createdAt: S.createdAt }).from(S).where(and(eq(S.userId, userId),eq(S.kind,kind))).orderBy(desc(S.createdAt)),
    logins.select().from(P).where(and(eq(P.userId, userId),eq(P.kind,kind))).orderBy(desc(P.seenAt)),
  ])
  const show = (p: typeof P.$inferSelect) => ({
    id: p.id,
    browser: p.browser,
    system: p.system,
    type: p.type,
    kind: p.kind,
    country: p.country,
    region: p.region,
    city: p.city,
    ip: p.ip,
    network: p.network,
    local: p.local,
    vpn: p.vpn,
    firstAt: p.firstAt.toISOString(),
    seenAt: p.seenAt.toISOString(),
  })
  const live = new Set(open.map((s) => s.id))
  const sessions = open
    .map((s) => ({ id: publicId(s.id), kind: s.kind, current: s.id === current, startedAt: s.createdAt.toISOString(), places: places.filter((p) => p.sessionId === s.id).map(show) }))
    .sort((a, b) => Number(b.current) - Number(a.current) || (b.places[0]?.seenAt ?? b.startedAt).localeCompare(a.places[0]?.seenAt ?? a.startedAt))
  return { sessions, earlier: places.filter((p) => !live.has(p.sessionId)).slice(0, 20).map(show) }
}

export const forgetPlaces = () => logins.delete(P).where(lt(P.seenAt, new Date(Date.now() - KEEP_DAYS * 86_400_000)))
export const sessionByPublicId = async (userId: string, id: string, kind: 'shop' | 'admin') => {
  const rows = await logins.select({ id: S.id }).from(S).where(and(eq(S.userId, userId), eq(S.kind, kind)))
  return rows.find((r) => publicId(r.id) === id)?.id
}
