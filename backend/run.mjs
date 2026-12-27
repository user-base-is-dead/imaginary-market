/*
 * Starts the whole backend: the market (Node, market-backend) and, next to it, chats and wallets (C++, cpp-backend).
 *   npm run dev     starts both again when their files or the .env change
 *   npm start       for the real site
 * Both use the database and the settings in .env. The C++ server needs a Postgres server: without DATABASE_URL only the
 * market runs, on its built-in database.
 */
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, watch } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { parseEnv } from 'node:util'

const here = import.meta.dirname
const watching = process.argv.includes('--watch')
const market = join(here, 'market-backend')
const chat = join(here, 'cpp-backend')
const program = join(chat, 'build', process.platform === 'win32' ? 'imaginary-chat.exe' : 'imaginary-chat')
const TOOLS = 'C:\\msys64\\ucrt64\\bin'
/** The two servers know each other by this. New on every start, and never written down. */
const key = randomBytes(32).toString('hex')

const say = (text) => console.log('[backend] ' + text)

/** What .env says; anything already set on the computer itself wins. */
function settings() {
  const file = join(here, '.env')
  return { ...(existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {}), ...process.env }
}

/**
 * The same database for the C++ server, in the words its driver knows. Its own tables are in "chat" and "wallet".
 * On Windows that driver can't check the server's name when the certificate also names an IPv6 address, as Aiven's does
 * ("invalid length 16"). There it checks who signed it, which is enough: DATABASE_CA signs for your own servers only.
 */
function databaseFor(env) {
  const url = new URL(env.DATABASE_URL.trim())
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  const options = {
    ...(!local && { sslmode: !env.DATABASE_CA?.trim() ? 'require' : process.platform === 'win32' ? 'verify-ca' : 'verify-full' }),
    ...(!local && env.DATABASE_CA?.trim() && { sslrootcert: resolve(here, env.DATABASE_CA.trim()).replaceAll('\\', '/') }),
    connect_timeout: '10',
    application_name: 'imaginary-chat',
    options: '-csearch_path=chat,wallet,public',
  }
  url.search = Object.entries(options).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')
  return url.href
}

/** The C++ server runs from a copy, so that a new one can be built meanwhile. Every build has its own copy. */
function copyOfProgram() {
  const folder = join(chat, 'build', 'running')
  const name = `${Math.round(statSync(program).mtimeMs)}-${program.endsWith('.exe') ? 'chat.exe' : 'chat'}`
  mkdirSync(folder, { recursive: true })
  if (!existsSync(join(folder, name))) copyFileSync(program, join(folder, name))
  for (const old of readdirSync(folder).filter((f) => f !== name)) {
    try {
      rmSync(join(folder, old))
    } catch {
      // still running somewhere
    }
  }
  return join(folder, name)
}

let stopping = false

/** Keeps one program running: starts it again when it ends by itself, a little later each time. */
class Part {
  child = null
  fails = 0
  timer = null

  constructor(name, start) {
    this.name = name
    this.start = start
  }

  run() {
    clearTimeout(this.timer)
    if (stopping || this.child) return
    let child
    try {
      child = this.start()
    } catch (e) {
      return this.later(`could not start: ${e.message}`)
    }
    if (!child) return
    this.child = child
    const since = Date.now()
    /** Not "close": that never comes for a program we have disconnected from. */
    const ended = (why) => {
      if (this.child !== child) return
      this.child = null
      if (stopping || child.wanted) return
      if (Date.now() - since > 60_000) this.fails = 0
      this.later(why)
    }
    child.once('exit', (code) => ended(`stopped (${code})`))
    child.once('error', (e) => child.pid === undefined && ended(`could not start: ${e.message}`))
  }

  later(why) {
    const wait = Math.min(30, 2 ** this.fails++)
    say(`${this.name} ${why}. It starts again in ${wait} s.`)
    this.timer = setTimeout(() => this.run(), wait * 1000)
  }

  /** Asks it to end, and makes it end if it doesn't. */
  async stop() {
    clearTimeout(this.timer)
    const { child } = this
    if (!child) return
    child.wanted = true
    const gone = new Promise((done) => child.once('exit', done))
    if (child.connected) child.disconnect()
    child.stdin?.end()
    const force = setTimeout(() => child.kill(), 6000)
    await gone
    clearTimeout(force)
  }

  async again() {
    this.fails = 0
    await this.stop()
    this.run()
  }
}

const servers = {
  market: new Part('The market', () => {
    const env = settings()
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
      cwd: market,
      env: { ...env, IM_INTERNAL_KEY: key, IM_CHAT_URL: `http://127.0.0.1:${env.IM_CHAT_PORT?.trim() || 8788}` },
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      windowsHide: true,
    })
    // It says so once the database is up to date and it answers. The chat server needs both.
    child.on('message', (m) => m === 'ready' && servers.chat.run())
    return child
  }),

  chat: new Part('The chat server', () => {
    const env = settings()
    if (!env.DATABASE_URL?.trim()) {
      say('Chats and wallets are off: they need a Postgres server. Set DATABASE_URL in backend/.env.')
      return null
    }
    if (!existsSync(program)) {
      say('Chats and wallets are off: the C++ server isn’t built yet. Run "npm run build" in the backend folder once.')
      return null
    }
    return spawn(copyOfProgram(), [], {
      cwd: chat,
      env: {
        ...env,
        PATH: (process.platform === 'win32' && existsSync(TOOLS) ? TOOLS + delimiter : '') + (env.PATH ?? env.Path ?? ''),
        IM_DATABASE_URL: databaseFor(env),
        IM_MARKET_URL: `http://127.0.0.1:${env.PORT?.trim() || 8787}`,
        IM_APP_ORIGIN: env.APP_ORIGIN?.trim() || 'http://localhost:5173',
        IM_INTERNAL_KEY: key,
        IM_PARENT_PIPE: '1',
      },
      stdio: ['pipe', 'inherit', 'inherit'],
      windowsHide: true,
    })
  }),
}

async function stop() {
  if (stopping) return
  stopping = true
  await Promise.all([servers.market.stop(), servers.chat.stop()])
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
process.on('SIGHUP', stop)

servers.market.run()

if (watching) {
  /** Windows also reports a file that was only read (by git, a virus scanner): what counts is a new time of writing, or none. */
  const written = new Map()
  const started = Date.now()
  const reallyChanged = (path) => {
    const at = statSync(path, { throwIfNoEntry: false })
    if (at?.isDirectory()) return false
    const before = written.get(path) ?? started
    written.set(path, at?.mtimeMs ?? 0)
    return at ? at.mtimeMs > before : before !== 0
  }
  /** Several files saved at once count as one change. */
  const later = (act) => {
    let timer
    return () => {
      clearTimeout(timer)
      timer = setTimeout(act, 300)
    }
  }
  const marketChanged = later(() => {
    say('The market’s files changed, starting it again.')
    void servers.market.again()
  })
  const allChanged = later(async () => {
    say('The settings changed, starting both again.')
    await Promise.all([servers.market.stop(), servers.chat.stop()])
    servers.market.run()
  })
  const built = later(() => {
    if (existsSync(program)) void servers.chat.again()
  })
  watch(join(market, 'src'), { recursive: true }, (_, file) => file && !file.endsWith('.test.ts') && reallyChanged(join(market, 'src', file)) && marketChanged())
  watch(here, (_, file) => file === '.env' && reallyChanged(join(here, file)) && allChanged())
  if (existsSync(join(chat, 'build'))) watch(join(chat, 'build'), (_, file) => /^imaginary-chat(\.exe)?$/.test(file ?? '') && reallyChanged(join(chat, 'build', file)) && built())
}
