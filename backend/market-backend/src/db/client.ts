import { mkdirSync, openSync, readFileSync, rmSync, writeSync, closeSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sql } from 'drizzle-orm'
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core'
import { env } from '../env.js'
import * as schema from './schema.js'

/*
 * One database handle for the whole app. Without DATABASE_URL it runs PGlite:
 * real Postgres compiled to WebAssembly, stored in PGLITE_DIR, no server to
 * install. With DATABASE_URL it connects to a Postgres server instead. The
 * schema and the migrations are the same either way.
 */

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>

const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url))

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * PGlite is a single-process database: two processes writing the same folder
 * corrupt it. A lock file holding our process id keeps a second one out.
 */
function lockDir(dir: string) {
  const file = join(dir, '.lock')
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(file, 'wx')
      writeSync(fd, String(process.pid))
      closeSync(fd)
      const release = () => {
        try {
          if (readFileSync(file, 'utf8') === String(process.pid)) rmSync(file)
        } catch {
          /* already gone */
        }
      }
      process.once('exit', release)
      return release
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
      const owner = Number(readFileSync(file, 'utf8'))
      if (owner && owner !== process.pid && alive(owner))
        throw new Error(`The database in ${dir} is in use by another process (pid ${owner}). Stop the API server first, then try again.`)
      rmSync(file, { force: true }) // left behind by a process that crashed
    }
  }
  throw new Error(`Could not lock the database in ${dir}`)
}

async function open(): Promise<{ db: DB; close: () => Promise<void> }> {
  if (env.databaseUrl) {
    const { default: postgres } = await import('postgres')
    const { drizzle } = await import('drizzle-orm/postgres-js')
    const { migrate } = await import('drizzle-orm/postgres-js/migrator')
    const { hostname, port } = new URL(env.databaseUrl)
    const here = ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
    const client = postgres(env.databaseUrl, {
      // The chat server has its own connections, and a small database plan allows only 20 in all.
      max: 8,
      // Anything sent to another machine is encrypted, or not sent at all.
      ...(!here && { ssl: env.databaseCa ? { ca: readFileSync(env.databaseCa, 'utf8') } : 'require' }),
      // Supabase's transaction pooler (port 6543) can't keep prepared statements.
      prepare: port !== '6543',
      onnotice: () => {},
    })
    const db = drizzle(client, { schema })
    // Drizzle hands dates on untouched, and this driver can only send text: a Date inside a sql`` part would fail.
    // PGlite takes both, so only a real server ever showed it. (date, timestamp, timestamptz)
    for (const type of [1082, 1114, 1184]) client.options.serializers[type] = (v: unknown) => (v instanceof Date ? v.toISOString() : v)
    await migrate(db, { migrationsFolder })
    // Some hosts (Supabase) also offer the tables over the web. With row security on and no rules, nobody gets in that way; our
    // servers own the tables, so nothing changes for them.
    await db.execute(sql`do $$ declare t text; begin
      for t in select format('%I.%I', n.nspname, c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname in ('public', 'chat', 'wallet') and c.relkind in ('r', 'p') and not c.relrowsecurity and pg_get_userbyid(c.relowner) = current_user
      loop execute 'alter table ' || t || ' enable row level security'; end loop; end $$`)
    return { db: db as unknown as DB, close: () => client.end() }
  }
  const { PGlite } = await import('@electric-sql/pglite')
  const { drizzle } = await import('drizzle-orm/pglite')
  const { migrate } = await import('drizzle-orm/pglite/migrator')
  mkdirSync(env.pgliteDir, { recursive: true })
  const unlock = lockDir(env.pgliteDir)
  const client = new PGlite(env.pgliteDir)
  const db = drizzle(client, { schema })
  await migrate(db, { migrationsFolder })
  return {
    db: db as unknown as DB,
    close: async () => {
      await client.close()
      unlock()
    },
  }
}

const opened = await open()
export const db = opened.db
export const closeDb = opened.close
export { schema }
