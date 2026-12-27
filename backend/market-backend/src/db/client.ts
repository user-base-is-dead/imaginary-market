import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sql } from 'drizzle-orm'
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core'
import { env } from '../env.js'
import * as loginSchema from './credentials.js'
import { rowsOf } from './raw.js'
import * as schema from './schema.js'

/*
 * The site's two databases: `db` has everything but the logins, `logins` has only those. Both are Postgres servers on this
 * computer, made and started by backend/databases.mjs. The tests run them inside their own process instead (PGlite, real
 * Postgres compiled to WebAssembly). The migrations are the same either way.
 */

type Schema = Record<string, unknown>
export type DB<S extends Schema = typeof schema> = PgDatabase<PgQueryResultHKT, S>
type Opened<S extends Schema> = { db: DB<S>; close: () => Promise<void> }

async function open<S extends Schema>(name: 'main' | 'credentials', url: string, schema: S, folder: string, connections: number): Promise<Opened<S>> {
  const migrationsFolder = fileURLToPath(new URL('../../' + folder, import.meta.url))
  if (url) {
    const { default: postgres } = await import('postgres')
    const { drizzle } = await import('drizzle-orm/postgres-js')
    const { migrate } = await import('drizzle-orm/postgres-js/migrator')
    const client = postgres(url, { max: connections, onnotice: () => {} })
    const db = drizzle(client, { schema })
    // Drizzle hands dates on untouched, and this driver can only send text: a Date inside a sql`` part would fail.
    // PGlite takes both, so only a real server ever showed it. (date, timestamp, timestamptz)
    for (const type of [1082, 1114, 1184]) client.options.serializers[type] = (v: unknown) => (v instanceof Date ? v.toISOString() : v)
    await migrate(db, { migrationsFolder })
    return { db: db as unknown as DB<S>, close: () => client.end() }
  }
  if (!env.pgliteDir) throw Error('No database. Start the site with "npm run dev" or "npm start" in the backend folder, and scripts with "npm run <script>".')
  const { PGlite } = await import('@electric-sql/pglite')
  const { drizzle } = await import('drizzle-orm/pglite')
  const { migrate } = await import('drizzle-orm/pglite/migrator')
  mkdirSync(env.pgliteDir, { recursive: true })
  const client = new PGlite(join(env.pgliteDir, name))
  const db = drizzle(client, { schema })
  await migrate(db, { migrationsFolder })
  return { db: db as unknown as DB<S>, close: () => client.close() }
}

const [main, credentials] = await Promise.all([
  open('main', env.mainDatabase, schema, 'drizzle', 8),
  open('credentials', env.credentialsDatabase, loginSchema, 'drizzle-credentials', 4),
])
export const db = main.db
export const logins = credentials.db
export const closeDb = async () => void (await Promise.all([main.close(), credentials.close()]))
export { loginSchema, schema }

/* A folder that was left behind in a move is made again, empty. Better to stop than to lock everybody out, or show an empty shop. */
const any = async (d: Pick<typeof db, 'execute'>, table: string) => rowsOf(await d.execute(sql.raw(`select 1 from ${table} limit 1`))).length > 0
const [people, accounts] = await Promise.all([any(db, 'users where deleted_at is null'), any(logins as unknown as typeof db, 'accounts')])
if (people !== accounts) {
  await closeDb()
  throw Error(`The ${people ? 'credentials' : 'main'} database is empty, but the other one is not. Bring both folders from the same time: main-database and credentials-database.`)
}
