import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import { gunzipSync, gzipSync } from 'node:zlib'
import { sql } from 'drizzle-orm'
import { db, logins } from '../db/client.js'
import { rowsOf } from '../db/raw.js'

/*
 * Both databases in one locked file (AES-256-GCM, key from BACKUP_PASSWORD): the shop, the chats, the wallets and the logins.
 * It can be put back into empty databases on any computer and any newer PostgreSQL, which is how to move to another server.
 */

const MAGIC = Buffer.from('IMBACKUP1')
/** Tables of the chats and wallets are called "chat.messages", those of the shop just by their name. */
type Table = { in: Place; name: string; columns: string[]; rows: string }
type Place = 'main' | 'credentials'
const places: [Place, typeof db][] = [['main', db], ['credentials', logins as unknown as typeof db]]

const key = (password: string, salt: Buffer) => scryptSync(password, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
const parts = (name: string) => (name.includes('.') ? name.split('.') : ['public', name])
const table = (name: string) => sql.join(parts(name).map((p) => sql.identifier(p)), sql`.`)

/** Table names, each one after the tables it points to. The parts of a split table count as the one table they make. */
async function tables(tx: Pick<typeof db, 'execute'>) {
  const name = (of: string) => sql.raw(`case ${of}.relnamespace::regnamespace::text when 'public' then '' else ${of}.relnamespace::regnamespace::text || '.' end || ${of}.relname`)
  const ours = (of: string) => sql.raw(`${of}.relnamespace::regnamespace::text in ('public', 'chat', 'wallet') and not ${of}.relispartition`)
  const all = rowsOf<{ name: string }>(await tx.execute(sql`select ${name('a')} as name from pg_class a where a.relkind in ('r', 'p') and ${ours('a')} order by 1`)).map((t) => t.name)
  const links = rowsOf<{ from: string; to: string }>(
    await tx.execute(sql`select ${name('a')} as "from", ${name('b')} as "to" from pg_constraint c join pg_class a on a.oid = c.conrelid join pg_class b on b.oid = c.confrelid
      where c.contype = 'f' and c.conrelid <> c.confrelid and ${ours('a')} and ${ours('b')}`),
  )
  const sorted: string[] = []
  while (sorted.length < all.length) {
    const next = all.filter((t) => !sorted.includes(t) && links.every((l) => l.from !== t || sorted.includes(l.to)))
    if (!next.length) throw Error('Tables point at each other in a circle')
    sorted.push(...next)
  }
  return sorted
}

async function read(place: Place, from: typeof db) {
  return from.transaction(
    async (tx) => {
      const out: Table[] = []
      for (const name of await tables(tx)) {
        const [schema, plain] = parts(name)
        const columns = rowsOf<{ c: string }>(
          await tx.execute(sql`select column_name as c from information_schema.columns where table_schema = ${schema} and table_name = ${plain} and is_generated = 'NEVER' order by ordinal_position`),
        ).map((r) => r.c)
        const [{ rows }] = rowsOf<{ rows: string }>(await tx.execute(sql`select coalesce(json_agg(t), '[]')::text as rows from ${table(name)} t`))
        out.push({ in: place, name, columns, rows })
      }
      return out
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  )
}

export async function makeBackup(password: string) {
  const data = (await Promise.all(places.map(([place, from]) => read(place, from)))).flat()
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key(password, salt), iv)
  const body = Buffer.concat([cipher.update(gzipSync(JSON.stringify(data))), cipher.final()])
  return Buffer.concat([MAGIC, salt, iv, cipher.getAuthTag(), body])
}

export function openBackup(file: Buffer, password: string): Table[] {
  const at = MAGIC.length
  if (!file.subarray(0, at).equals(MAGIC)) throw Error('This is not a backup of this site')
  const open = createDecipheriv('aes-256-gcm', key(password, file.subarray(at, at + 16)), file.subarray(at + 16, at + 28))
  open.setAuthTag(file.subarray(at + 28, at + 44))
  try {
    return JSON.parse(gunzipSync(Buffer.concat([open.update(file.subarray(at + 44)), open.final()])).toString())
  } catch {
    throw Error('Wrong BACKUP_PASSWORD, or the file is damaged')
  }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
/** Fills two empty databases. With accounts in either of them, nothing is touched. */
export async function restoreBackup(data: Table[]) {
  if (!data.every((t) => t.in)) throw Error('This backup is from an older version of the site, before the logins had their own database.')
  const [[, main], [, credentials]] = places
  await main.transaction((tx) =>
    credentials.transaction(async (other) => {
      for (const [t, name] of [[tx, 'users'], [other, 'accounts']] as const)
        if (rowsOf(await t.execute(sql`select 1 from ${sql.identifier(name)} limit 1`)).length) throw Error('This database already has accounts in it. Restore only into an empty one.')
      await fill(tx, data.filter((t) => t.in === 'main'))
      await fill(other, data.filter((t) => t.in === 'credentials'))
    }),
  )
}

async function fill(tx: Tx, data: Table[]) {
  const known = await tables(tx)
  data = data.filter((t) => t.name !== 'cart_items') // the shop had a cart once
  const unknown = data.filter((t) => !known.includes(t.name))
  if (unknown.length) throw Error('This backup is from a newer version of the site. Update the code first.')
  // Only what the migrations themselves put into a new database.
  await tx.execute(sql`truncate ${sql.join(known.map(table), sql`, `)} restart identity`)
  for (const name of known) {
    const t = data.find((d) => d.name === name)
    if (!t || t.rows === '[]') continue
    const cols = sql.join(t.columns.map((c) => sql.identifier(c)), sql`, `)
    await tx.execute(sql`insert into ${table(name)} (${cols}) select ${cols} from json_populate_recordset(null::${table(name)}, ${t.rows}::text::json)`)
  }
  // Counters go on after the highest number in use.
  const serials = rowsOf<{ t: string; c: string; s: string }>(
    await tx.execute(sql`select table_name as t, column_name as c, pg_get_serial_sequence(quote_ident(table_name), column_name) as s from information_schema.columns where table_schema = 'public' and pg_get_serial_sequence(quote_ident(table_name), column_name) is not null`),
  )
  for (const { t, c, s } of serials)
    await tx.execute(sql`select setval(${s}::text::regclass, coalesce((select max(${sql.identifier(c)}) from ${sql.identifier(t)}), 0) + 1, false)`)
}
