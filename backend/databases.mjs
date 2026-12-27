/*
 * The site's own two databases. They are made by themselves on the first start, next to the code and never on GitHub:
 *   main-database/          shop, orders, chats, wallets: everything but the logins
 *   credentials-database/   logins only: email, password hash, sessions, codes, devices
 * Each folder is a whole Postgres server of its own ("postgres" is its data, "password.txt" its key), so each can be moved
 * alone. Uploaded files are in a third folder, media-storage/.
 *
 *   node databases.mjs run <script> [...]   runs one of the market's scripts with both databases on
 */
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseEnv } from 'node:util'

const here = import.meta.dirname
const windows = process.platform === 'win32'
const USER = 'imaginary'

/** What .env says; anything already set on the computer itself wins. */
export function settings() {
  const file = join(here, '.env')
  return { ...(existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {}), ...process.env }
}

const databases = (env) => [
  { url: 'MAIN_DATABASE_URL', name: 'main', folder: resolve(here, env.MAIN_DATABASE_DIR?.trim() || '../main-database'), port: Number(env.MAIN_DATABASE_PORT?.trim() || 5501), memory: '48MB' },
  { url: 'CREDENTIALS_DATABASE_URL', name: 'credentials', folder: resolve(here, env.CREDENTIALS_DATABASE_DIR?.trim() || '../credentials-database'), port: Number(env.CREDENTIALS_DATABASE_PORT?.trim() || 5502), memory: '16MB' },
]

/**
 * Where PostgreSQL (17 or newer) is installed: POSTGRES_BIN, MSYS2 on Windows, or the newest one of Debian or Ubuntu. Data only
 * opens with the version that made it, so an older one that is still installed is taken for older data.
 */
function programs(env, data) {
  const debian = '/usr/lib/postgresql'
  const versions = !windows && existsSync(debian) ? readdirSync(debian).sort((a, b) => Number(b) - Number(a)).map((v) => `${debian}/${v}/bin`) : []
  const found = [env.POSTGRES_BIN?.trim(), windows && 'C:\\msys64\\ucrt64\\bin', ...versions]
    .filter((d) => d && existsSync(join(d, windows ? 'initdb.exe' : 'initdb')))
    .map((d) => ({ bin: d, version: Number(/(\d+)/.exec(spawnSync(join(d, 'postgres'), ['--version'], { encoding: 'utf8', windowsHide: true }).stdout)?.[1]) }))
  const file = join(data, 'PG_VERSION')
  if (!existsSync(file)) {
    const newest = found.find((f) => f.version >= 17)
    if (!newest) throw Error('PostgreSQL 17 or newer is not installed. Debian: apt install postgresql. Windows: see build-chat.mjs. Or set POSTGRES_BIN in .env.')
    return newest.bin
  }
  const made = Number(readFileSync(file, 'utf8'))
  const same = found.find((f) => f.version === made)
  if (!same) throw Error(`${data} was made by PostgreSQL ${made}, which is not installed. Install it, or bring the data over with "npm run backup" there and "npm run restore" here.`)
  return same.bin
}

function run(bin, program, args, quiet = false) {
  // "ignore": the server that pg_ctl starts would keep a pipe open, and this would wait for it for ever.
  const { status, error, stderr } = spawnSync(join(bin, program), args, {
    stdio: ['ignore', 'ignore', program === 'pg_ctl' ? 'ignore' : 'pipe'],
    windowsHide: true,
    encoding: 'utf8',
  })
  if (error) throw error
  if (status && !quiet) throw Error(`${program} failed. ${stderr ?? ''}`.trim())
  return status
}

function create(bin, { name, folder, port, memory }) {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const key = join(folder, 'password.txt')
  if (!existsSync(key)) writeFileSync(key, randomBytes(24).toString('hex'), { mode: 0o600 })
  // Sorting built into Postgres, not the computer's own: the same on Windows and Linux, and it never changes under an index.
  run(bin, 'initdb', ['-D', join(folder, 'postgres'), '-U', USER, '--pwfile', key, '-A', 'scram-sha-256', '-E', 'UTF8', '--locale-provider=builtin', '--builtin-locale=C.UTF-8', '--locale=C', '--data-checksums'])
  writeFileSync(
    join(folder, 'postgres', 'postgresql.auto.conf'),
    `# Written by backend/databases.mjs. Only this computer can reach the database.\nlisten_addresses = '127.0.0.1'\nport = ${port}\nunix_socket_directories = ''\nshared_buffers = ${memory}\nmax_connections = 30\n`,
  )
  console.log(`[databases] Made a new ${name} database in ${folder}`)
}

/** Makes what is missing and starts what is off. Answers the settings the servers need, and how to stop what was started. */
export function openDatabases(env = settings()) {
  if (!windows && process.getuid?.() === 0) throw Error('Postgres refuses to run as root. Start the site as an ordinary user.')
  const urls = {}
  const started = []
  const close = () => {
    for (const { bin, data } of started.splice(0)) run(bin, 'pg_ctl', ['stop', '-D', data, '-m', 'fast', '-w'], true)
  }
  try {
    for (const database of databases(env)) {
      const { url, name, folder, port } = database
      const data = join(folder, 'postgres')
      const bin = programs(env, data)
      if (!existsSync(join(data, 'PG_VERSION'))) create(bin, database)
      if (run(bin, 'pg_ctl', ['status', '-D', data], true) !== 0) {
        const log = join(folder, 'postgres.log')
        if (run(bin, 'pg_ctl', ['start', '-D', data, '-l', log, '-w', '-t', '60', '-o', `-p ${port}`], true) !== 0)
          throw Error(`The ${name} database does not start. ${log} says why.`)
        started.push({ bin, data })
      }
      urls[url] = `postgres://${USER}:${readFileSync(join(folder, 'password.txt'), 'utf8').trim()}@127.0.0.1:${port}/postgres`
    }
  } catch (e) {
    close()
    throw e
  }
  return { urls, close }
}

if (process.argv[1]?.endsWith('databases.mjs') && process.argv[2] === 'run') {
  let code = 1
  try {
    const env = settings()
    const { urls, close } = openDatabases(env)
    try {
      code = spawnSync(process.execPath, ['--import', 'tsx', ...process.argv.slice(3)], { cwd: join(here, 'market-backend'), env: { ...env, ...urls }, stdio: 'inherit' }).status ?? 1
    } finally {
      close()
    }
  } catch (e) {
    console.error(e.message)
  }
  process.exit(code)
}
