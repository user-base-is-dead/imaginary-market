/*
 * The app on a real phone in the same home network, without a cable: npm run wifi, with the site running.
 *   It makes the app for this computer's address and opens a door to the site there. On the phone, open the address it
 *   prints, download the app and install it. The door is open for as long as this runs.
 *
 * Only for trying things out: it is plain http, so only use it in your own network. The admin panel stays on this
 * computer, and so does the wallet (its server sees that the visitor is a phone).
 * Run it again after changing the app: the phone then offers the new version by itself.
 * If this computer gets another address, run it again and install the app again from the new address.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { BlockList } from 'node:net'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'

const PORT = 5174
const SITE = { host: '127.0.0.1', port: 5173 }
const SITE_ORIGIN = 'http://localhost:5173'

const home = new BlockList()
home.addSubnet('192.168.0.0', 16)
home.addSubnet('10.0.0.0', 8)
home.addSubnet('172.16.0.0', 12)
home.addSubnet('127.0.0.0', 8)

/** This computer's address in the home network. IM_WIFI_ADDRESS says it when the guess is wrong. */
function ownAddress() {
  if (process.env.IM_WIFI_ADDRESS) return process.env.IM_WIFI_ADDRESS
  const found = Object.entries(networkInterfaces())
    .filter(([name]) => !/vethernet|virtual|vmware|docker|wsl|bluetooth|vpn|tailscale/i.test(name))
    .flatMap(([, list]) => list)
    .filter((a) => a.family === 'IPv4' && !a.internal && home.check(a.address))
  return (found.find((a) => a.address.startsWith('192.168.')) ?? found[0])?.address
}

const address = ownAddress()
if (!address) {
  console.error('This computer is not in a home network.')
  process.exit(1)
}
const origin = `http://${address}:${PORT}`

// Every build has a higher number, so that the app on the phone sees that there is a newer one.
const made = new Date()
const code = Math.floor(made / 60_000)
const two = (n) => String(n).padStart(2, '0')
const version = `1.0.${made.getMonth() + 1}${two(made.getDate())}.${two(made.getHours())}${two(made.getMinutes())}`
const build = spawnSync(process.execPath, [join(import.meta.dirname, 'build.mjs'), 'apk', '--site', origin, '--code', String(code), '--name', version], {
  stdio: ['ignore', 'pipe', 'inherit'],
  encoding: 'utf8',
})
if (build.status !== 0) process.exit(1)
const file = JSON.parse(build.stdout.trim().split('\n').at(-1)).file
const app = readFileSync(file)
rmSync(file)

/** What stays on this computer: the admin panel, and what the dev server offers only to its developer. */
function closed(url) {
  try {
    const path = decodeURIComponent(new URL(SITE_ORIGIN + url).pathname).toLowerCase().replace(/\/+/g, '/')
    return /%|\\/.test(path) || /^\/(api\/)?admin(\/|$)/.test(path) || /^\/(@fs|__[^/]*|internal)(\/|$)/.test(path) || /\/\.env/.test(path)
  } catch {
    return true
  }
}

const allowed = (req) => home.check(req.socket.remoteAddress ?? '') && req.headers.host === `${address}:${PORT}` && !closed(req.url)

/** The servers take changes only from their own pages, so a request from a page of this door counts as one of those. */
function toSite(req) {
  const headers = { ...req.headers, host: 'localhost:5173', 'x-forwarded-for': req.socket.remoteAddress }
  if (headers.origin === origin) headers.origin = SITE_ORIGIN
  delete headers['x-real-ip']
  return request({ ...SITE, method: req.method, path: req.url, headers })
}

/** What the app asks to learn of updates: the app made here is the newest, and an older one has to be updated first. */
async function versions() {
  const known = await fetch(`http://${SITE.host}:${SITE.port}/v1/app/version?platform=android`, { signal: AbortSignal.timeout(5000) })
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}))
  const release = { versionCode: code, versionName: version, notes: '', createdAt: made.getTime() }
  return JSON.stringify({ ...known, minVersion: code, blocked: [], latest: { ...release, downloadUrl: origin + '/app.apk', playUrl: '' }, releases: [release], history: [release] })
}

const PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Imaginary Market</title>
<body style="font:17px/1.5 system-ui,sans-serif;margin:0;padding:32px 20px;background:#f5f4f0;color:#1f1e1a">
<h1 style="font-size:24px;margin:0 0 8px">Imaginary Market for Android</h1>
<p>Download the app, open the file and press Install. It works while this phone is in the same network as the computer.</p>
<a href="/app.apk" style="display:inline-block;padding:14px 22px;border-radius:10px;background:#bf5020;color:#fff;font-weight:600;text-decoration:none">Download the app</a>`

const server = createServer((req, res) => {
  if (!allowed(req)) return res.writeHead(403, { 'content-type': 'text/plain' }).end('This is only open on the computer itself.')
  const path = req.url.split('?')[0]
  if (path === '/v1/app/version' && !/platform=(?!android)/.test(req.url)) {
    return void versions().then((text) => res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(text))
  }
  if (path === '/app') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGE)
  if (path === '/app.apk') {
    return res
      .writeHead(200, {
        'content-type': 'application/vnd.android.package-archive',
        'content-disposition': 'attachment; filename="ImaginaryMarket.apk"',
        'content-length': app.length,
        'cache-control': 'no-store',
      })
      .end(app)
  }
  const up = toSite(req)
  up.on('response', (answer) => {
    res.writeHead(answer.statusCode, answer.headers)
    answer.on('error', () => res.destroy())
    answer.pipe(res)
  })
  up.on('error', () => (res.headersSent ? res.destroy() : res.writeHead(502, { 'content-type': 'text/plain' }).end('The site is not running.')))
  res.on('close', () => up.destroy())
  req.pipe(up)
})

server.on('upgrade', (req, socket, head) => {
  socket.on('error', () => {})
  if (!allowed(req)) return socket.destroy()
  const up = toSite(req)
  up.on('upgrade', (answer, other, first) => {
    const lines = []
    for (let i = 0; i < answer.rawHeaders.length; i += 2) lines.push(`${answer.rawHeaders[i]}: ${answer.rawHeaders[i + 1]}`)
    socket.write(`HTTP/1.1 101 Switching Protocols\r\n${lines.join('\r\n')}\r\n\r\n`)
    if (first.length) socket.write(first)
    if (head.length) other.write(head)
    other.on('error', () => socket.destroy())
    other.on('close', () => socket.destroy())
    socket.on('close', () => other.destroy())
    other.pipe(socket).pipe(other)
  })
  up.on('response', () => socket.destroy())
  up.on('error', () => socket.destroy())
  up.end()
})

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? 'It is already running in another window.' : e.message)
  process.exit(1)
})
server.listen(PORT, address, () => console.log(`\nOn the phone, open  ${origin}/app\nKeep this window open. Ctrl+C closes the door.`))
