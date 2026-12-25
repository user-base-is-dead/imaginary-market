import { sql, type SQL } from 'drizzle-orm'
import { db } from '../db/client.js'

/*
 * Forgiving search. A word that matches nothing as typed is compared with the
 * words the shop really uses, so "netflx" finds Netflix and "freefire" finds
 * Free Fire. The database does the matching, so results are always current;
 * only the list of known words is kept in memory for a minute.
 */

/* --------------------------------- Words --------------------------------- */

// Spaces, punctuation and money signs. Kept the same on both sides, so "spider-man" and "Spider Man" are one name.
const GAP = /[\s!-/:-@[-`{-~₹₮]+/g
const GAP_PG = String.raw`[[:space:]!-/:-@\[-${'`'}{-~₹₮]+`

export const wordsOf = (text: string) => text.toLowerCase().normalize('NFC').split(GAP).filter(Boolean)
const squash = (text: string) => wordsOf(text).join('')

/** Said while searching, but never part of what is wanted. Dropped unless nothing else was typed. */
const FILLER = new Set('a an the of for in on with and to at buy get cheap best online price sasta saste chahiye wala wali wale ka ke ki ko se'.split(' '))

/** What people call things, written without spaces. Each name in a line finds the others. */
const NICKNAMES = [
  ['ff', 'freefire', 'garena'],
  ['bgmi', 'pubg', 'pubgm', 'battlegrounds'],
  ['uc', 'pubg', 'bgmi'],
  ['cod', 'codm', 'callofduty'],
  ['gta', 'grandtheftauto', 'gta5', 'gtav'],
  ['coc', 'clashofclans'],
  ['ml', 'mlbb', 'mobilelegends'],
  ['lol', 'leagueoflegends'],
  ['mc', 'minecraft'],
  ['cs', 'csgo', 'cs2', 'counterstrike'],
  ['val', 'valo', 'vp', 'valorant'],
  ['robux', 'rbx', 'roblox'],
  ['vbucks', 'fortnite'],
  ['psn', 'ps', 'ps4', 'ps5', 'playstation'],
  ['yt', 'youtube'],
  ['ig', 'insta', 'instagram'],
  ['fb', 'facebook'],
  ['tg', 'telegram'],
  ['wa', 'whatsapp'],
  ['dc', 'discord', 'nitro'],
  ['gpt', 'chatgpt', 'openai'],
  ['ms', 'microsoft'],
  ['win', 'windows'],
  ['gplay', 'googleplay', 'playstore'],
  ['hotstar', 'jiohotstar', 'disney'],
]
const nicknames = new Map<string, Set<string>>()
for (const line of NICKNAMES)
  // the short form finds the names, and a name finds the others that mean the same thing
  for (const word of line) nicknames.set(word, new Set([...(nicknames.get(word) ?? []), ...line.filter((w) => w !== word)]))

/* ------------------------------- Closeness -------------------------------- */

/** How many slips (a letter missing, extra, wrong, or two swapped) turn one word into the other. */
export function slips(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1
  let before: number[] = []
  let last = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1)
    }
    if (Math.min(...row) > most) return most + 1
    before = last
    last = row
  }
  return last[b.length]
}

/** Slips forgiven for a word: none in a very short one, where every other word would be close. */
const forgiven = (word: string) => (/^\d+$/.test(word) || word.length < 4 ? 0 : word.length < 6 ? 1 : 2)

/** The distance to a word, or to its beginning while it is still being typed. Infinity when it isn't close. */
function distance(typed: string, word: string) {
  const most = forgiven(typed)
  if (!most) return Infinity
  let d = slips(typed, word, most)
  if (word.length > typed.length + 1) d = Math.min(d, slips(typed, word.slice(0, typed.length), most) + 0.5)
  // two slips and another first letter is another word
  return d > most || (d >= 2 && typed[0] !== word[0]) ? Infinity : d
}

/* ------------------------------ Known words ------------------------------- */

interface Known {
  show: string
  n: number
}
let known: { at: number; words: Map<string, Known> } | undefined
let loading: Promise<Map<string, Known>> | undefined

async function load() {
  // only what shoppers can see: a draft's words must not leak through a correction
  const rows = (await db.execute(sql`
    select p.title, p.brand, p.platform, c.name as category, s.name as store,
      (select string_agg(v.label, ' ') from variants v where v.product_id = p.id and not v.archived) as options
    from products p join stores s on s.id = p.store_id and s.status = 'approved' left join categories c on c.id = p.category
    where p.status = 'active'`)) as unknown as { rows?: Record<string, string | null>[] } & Record<string, string | null>[]
  const words = new Map<string, Known>()
  const add = (key: string, show: string) => {
    if (key.length < 2 || /^\d+$/.test(key)) return
    const had = words.get(key)
    if (had) had.n++
    else words.set(key, { show, n: 1 })
  }
  for (const r of rows.rows ?? rows)
    for (const text of [r.title, r.brand, r.platform, r.category, r.store, r.options]) {
      const ws = wordsOf(text ?? '')
      ws.forEach((w, i) => {
        add(w, w)
        // "free fire" is also written "freefire"
        if (i && !FILLER.has(w)) add(ws[i - 1] + w, `${ws[i - 1]} ${w}`)
      })
    }
  known = { at: Date.now(), words }
  return words
}

const KEEP = 60_000
async function knownWords() {
  if (known && Date.now() - known.at < KEEP) return known.words
  loading ??= load().finally(() => (loading = undefined))
  // a list that is a little old still does; the fresh one is ready for the next search
  if (known && Date.now() - known.at < KEEP * 10) {
    loading.catch(() => undefined)
    return known.words
  }
  return loading
}
/** Tests change the shop faster than a minute. */
export const forgetWords = () => (known = undefined)

/* ---------------------------------- Plan ---------------------------------- */

interface Word {
  typed: string
  /** a nickname as short as "ff" must be a whole word: it is also inside "office" */
  whole: boolean
  /** other spellings and names that count as this word */
  same: string[]
  /** looser: also what is only close to it */
  near: string[]
}
export interface Plan {
  words: Word[]
  /** what was searched for instead, when a word had to be corrected */
  corrected: string | null
}

export async function plan(q: string): Promise<Plan> {
  const all = wordsOf(q)
  const kept = all.filter((w) => !FILLER.has(w))
  const typed = (kept.length ? kept : all.length ? all : q.trim() ? [q.trim().toLowerCase()] : []).slice(0, 8)
  if (!typed.length) return { words: [], corrected: null }
  const list = await knownWords()
  const keys = [...list.keys()]
  let fixed = false
  const shown: string[] = []
  const words = typed.map((w): Word => {
    const names = [...(nicknames.get(w) ?? [])]
    const close = keys
      .map((k) => ({ k, d: k === w ? Infinity : distance(w, k) }))
      .filter((x) => x.d < Infinity)
      .sort((a, b) => a.d - b.d || list.get(b.k)!.n - list.get(a.k)!.n || a.k.length - b.k.length)
    const exists = keys.some((k) => k.includes(w))
    const nameExists = names.some((n) => keys.some((k) => k.includes(n)))
    const instead = exists || nameExists ? [] : close.filter((x) => x.d === close[0].d).slice(0, 3).map((x) => x.k)
    if (instead.length) fixed = true
    shown.push(instead.length ? list.get(instead[0])!.show : w)
    return { typed: w, whole: names.length > 0 && w.length < 4, same: [...names, ...instead], near: close.slice(0, 6).map((x) => x.k) }
  })
  return { words, corrected: fixed ? shown.join(' ') : null }
}

/* ----------------------------------- SQL ---------------------------------- */

const esc = (w: string) => w.replace(/[\\%_]/g, (m) => `\\${m}`)
/** ' words with single spaces ' */
const plain = (text: SQL) => sql`(' ' || regexp_replace(lower(${text}), ${GAP_PG}, ' ', 'g') || ' ')`

/**
 * Everything a product can be found by, once per product: h with single spaces
 * between words, s without any. The store's name counts too, so searching a
 * seller finds what they sell.
 */
export const TEXTS = sql`(select t.id, t.h, replace(t.h, ' ', '') as s from (
  select p0.id, ${plain(sql`concat_ws(' ', p0.title, p0.brand, p0.platform, p0.region,
    (select name from stores where id = p0.store_id), (select name from categories where id = p0.category),
    (select string_agg(label, ' ') from variants where product_id = p0.id and not archived))`)} as h
  from products p0 where p0.status = 'active' offset 0) t offset 0)`

const has = (w: Word, looser = false): SQL => {
  const tests = [w.whole ? sql`x.h like ${`% ${esc(w.typed)} %`}` : sql`x.h like ${`%${esc(w.typed)}%`}`]
  // run together ("freefire"), and long enough not to be found across two unrelated words
  if (w.typed.length > 4) tests.push(sql`x.s like ${`%${esc(w.typed)}%`}`)
  for (const other of new Set([...w.same, ...(looser ? w.near : [])]))
    tests.push(other.length > 4 ? sql`x.s like ${`%${esc(other)}%`}` : sql`x.h like ${`% ${esc(other)}${other.length < 4 ? ' ' : ''}%`}`)
  return sql`(${sql.join(tests, sql` or `)})`
}

/** Products that have every word. */
export const matches = (p: Plan, id: SQL): SQL | undefined =>
  p.words.length ? sql`${id} in (select x.id from ${TEXTS} x where ${sql.join(p.words.map((w) => has(w)), sql` and `)})` : undefined

/** The same, read once: a page of results asks for them five times over. */
export async function matchesOnce(p: Plan, id: SQL): Promise<SQL | undefined> {
  if (!p.words.length) return undefined
  const res = (await db.execute(sql`select x.id from ${TEXTS} x where ${sql.join(p.words.map((w) => has(w)), sql` and `)}`)) as unknown as { rows?: { id: string }[] } & { id: string }[]
  return sql`${id} = any(${`{${[...(res.rows ?? res)].map((r) => r.id).join(',')}}`}::uuid[])`
}

/** How well a row of TEXTS (as x) fits, 0 when nothing of it was asked for. A bare number or letter says too little to count. */
export function likeness(p: Plan): SQL<number> | null {
  const telling = p.words.filter((w) => w.same.length || (w.typed.length > 2 && !/^\d+$/.test(w.typed)))
  if (!telling.length) return null
  return sql<number>`(${sql.join(
    telling.map((w) => sql`(case when ${has(w)} then 3 when ${has(w, true)} then 1 else 0 end)`),
    sql` + `,
  )})`
}

/** Best first: the start of the title, then the start of a word in it, then anywhere, then the brand. */
export function closest(p: Plan, title: SQL, brand: SQL, sold: SQL): SQL {
  const t = plain(title)
  const score = (w: string, bonus: number) => {
    const e = esc(w)
    return sql`(case when replace(${t}, ' ', '') like ${`${e}%`} then ${6 + bonus}::int when ${t} like ${`% ${e}%`} then ${4 + bonus}::int when replace(${t}, ' ', '') like ${`%${e}%`} then ${2 + bonus}::int else 0 end
      + case when replace(${plain(brand)}, ' ', '') like ${`%${e}%`} then 2 else 0 end)`
  }
  const parts = p.words.map((w) => sql`greatest(${sql.join([score(w.typed, 1), ...w.same.map((o) => score(o, 0))], sql`, `)})`)
  return sql`(${sql.join(parts, sql` + `)} + ln(1 + ${sold}) * 0.4)`
}

/* ------------------------------ Close names ------------------------------- */

/** Ids of the rows whose name is close to what was typed, closest first. For stores and usernames. */
export async function closeNames(q: string, table: SQL, name: SQL, where: SQL, most: number): Promise<string[]> {
  const typed = squash(q)
  if (!forgiven(typed)) return []
  // names sharing the most two-letter pieces with it; the real comparison is made here
  const pieces = [...new Set(Array.from({ length: typed.length - 1 }, (_, i) => typed.slice(i, i + 2)))].slice(0, 24)
  const shared = sql.join(pieces.map((g) => sql`(case when lower(${name}) like ${`%${esc(g)}%`} then 1 else 0 end)`), sql` + `)
  const res = (await db.execute(sql`select id, name from (select id, ${name} as name, ${shared} as shared from ${table} where ${where}) n where shared > 0 order by shared desc, length(name), name limit 200`)) as unknown as { rows?: { id: string; name: string }[] } & { id: string; name: string }[]
  return [...(res.rows ?? res)]
    .map((r) => ({ id: r.id, d: Math.min(...[squash(r.name), ...wordsOf(r.name)].map((w) => distance(typed, w))) }))
    .filter((r) => r.d < Infinity)
    .sort((a, b) => a.d - b.d)
    .slice(0, most)
    .map((r) => r.id)
}
