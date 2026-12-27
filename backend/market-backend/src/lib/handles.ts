import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { db, schema } from '../db/client.js'
import { rowsOf } from '../db/raw.js'

/*
 * Usernames of people, stores and public groups. Nobody shares one, so "@name" always means one of them.
 */
const { users: U, stores: S } = schema

/** Whether a person, a store or a public group already has this username, other than the ones given. */
export async function handleTaken(name: string, except: { user?: string; store?: string } = {}) {
  const [people, stores, rooms] = await Promise.all([
    db.select({ id: U.id }).from(U).where(eq(U.username, name)),
    db.select({ id: S.id }).from(S).where(eq(S.slug, name)),
    db.execute(sql`select 1 from chat.rooms where lower(username) = ${name.toLowerCase()}`).then((r) => rowsOf(r)),
  ])
  return people.some((p) => p.id !== except.user) || stores.some((s) => s.id !== except.store) || rooms.length > 0
}

export type Tags = Record<string, 'user' | 'store'>
/** "@name", but not the middle of an email address or a link. */
const TAG = /(?<![\w@./-])@([a-z0-9_][a-z0-9_-]{2,29})/gi
const namesIn = (text: string) => [...text.matchAll(TAG)].flatMap(([, name]) => [name.toLowerCase(), name.toLowerCase().replace(/-+$/, '')])

/** Adds to each message which of the usernames written in it exist, so the page can link them. */
export async function withTags<T extends { body: string }>(messages: T[]): Promise<(T & { tags?: Tags })[]> {
  const wanted = [...new Set(messages.flatMap((m) => namesIn(m.body)))].slice(0, 300)
  if (!wanted.length) return messages
  const [people, stores] = await Promise.all([
    db.select({ name: U.username }).from(U).where(and(inArray(U.username, wanted), isNull(U.deletedAt))),
    db.select({ name: S.slug }).from(S).where(and(inArray(S.slug, wanted), eq(S.status, 'approved'))),
  ])
  const known: Tags = Object.fromEntries([...stores.map((s) => [s.name, 'store']), ...people.map((p) => [p.name, 'user'])])
  return messages.map((m) => {
    const tags = Object.fromEntries(namesIn(m.body).flatMap((n) => (known[n] ? [[n, known[n]]] : [])))
    return Object.keys(tags).length ? { ...m, tags } : m
  })
}

/** People and stores whose username starts with this, for the list that opens after typing "@". */
export async function namesLike(start: string) {
  const like = start.replace(/[\\%_]/g, '\\$&') + '%'
  const [people, stores] = await Promise.all([
    db
      .select({ name: U.username, photo: U.avatar })
      .from(U)
      .where(and(sql`${U.username} like ${like}`, isNull(U.deletedAt), isNull(U.suspendedAt), sql`${U.id} not in (select user_id from guests)`))
      .orderBy(sql`length(${U.username})`, U.username)
      .limit(6),
    db
      .select({ name: S.slug, photo: S.logo, title: S.name })
      .from(S)
      .where(and(sql`(${S.slug} like ${like} or lower(${S.name}) like ${like})`, eq(S.status, 'approved')))
      .orderBy(sql`length(${S.slug})`, S.slug)
      .limit(6),
  ])
  const both = [...people.map((p) => ({ ...p, title: '', kind: 'user' as const })), ...stores.map((s) => ({ ...s, kind: 'store' as const }))]
  // Up to six, and never only people when a store fits too.
  const n = Math.max(3, 6 - stores.length)
  return [...both.filter((x) => x.kind === 'user').slice(0, n), ...both.filter((x) => x.kind === 'store')].slice(0, 6)
}
