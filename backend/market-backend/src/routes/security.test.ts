import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { and, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import type { AppEnv } from '../lib/http.js'
import { addAccounts } from '../test/accounts.js'

// Run via node --import tsx --test src/routes/security.test.ts. The database opens in its own temporary folder.
const JIO = '49.36.1.1' // Karnataka, India
const DELHI = '103.27.8.1'
const SERVER = '159.89.1.1' // a rented server in Germany
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
const PHONE = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'

test('devices, places, signing out and passwords', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'imaginary-security-'))
  Object.assign(process.env, { NODE_ENV: 'test', PGLITE_DIR: dir, PAYMENT_MODE: 'test', SMTP_HOST: '' })
  const mails: string[] = []
  const log = console.log
  console.log = (...a: unknown[]) => (String(a[0]).includes('Subject:') ? void mails.push(String(a[0])) : log(...a))
  const { closeDb, logins, loginSchema } = await import('../db/client.js')
  t.after(async () => {
    console.log = log
    await closeDb()
    await rm(dir, { recursive: true, force: true })
  })
  const { hashPassword, loadAdmin, loadUser, verifyPassword } = await import('../lib/auth.js')
  const { watchSignIns } = await import('../lib/sign-ins.js')
  const { clockCountry } = { clockCountry: (await import('../lib/geo.js')).countryOfZone }
  const { auth } = await import('./auth.js')
  const { admin } = await import('./admin.js')
  const { security } = await import('./security.js')
  const passwordHash = await hashPassword('first-password-1')
  const [asha, boss] = await addAccounts([
      { username: 'asha', name: 'Asha', email: 'asha@example.test', passwordHash, emailVerifiedAt: new Date() },
      { username: 'boss', name: 'Boss', email: 'boss@example.test', passwordHash, emailVerifiedAt: new Date(), role: 'admin' as const },
    ])
  const site = new Hono<AppEnv>()
  site.use('/api/*', loadUser)
  site.use('/api/admin/*', loadAdmin)
  site.route('/api/auth', auth)
  site.route('/api', security)
  site.route('/api/admin', admin)

  /** A browser with its own cookies. */
  const browser = (agent: string, ip: string, zone = 'Asia/Kolkata') => {
    const jar = new Map<string, string>()
    const b = {
      ip,
      zone,
      agent,
      jar,
      async go(method: string, path: string, data?: unknown) {
        const r = await site.request('/api' + path, {
          method,
          headers: { 'user-agent': b.agent, 'x-forwarded-for': b.ip, 'x-timezone': b.zone, cookie: [...jar].map(([k, v]) => k + '=' + v).join('; ') },
          body: data === undefined ? undefined : JSON.stringify(data),
        })
        for (const c of r.headers.getSetCookie()) {
          const [, k, v] = /^([^=]+)=([^;]*)/.exec(c)!
          if (v) jar.set(k, v)
          else jar.delete(k)
        }
        return { status: r.status, json: (await r.json()) as any }
      },
      login: (email = 'asha@example.test', password = 'first-password-1') => b.go('POST', '/auth/login', { email, password }),
      list: async () => (await b.go('GET', '/security')).json as { sessions: any[]; earlier: any[] },
      signedIn: async () => Boolean((await b.go('GET', '/auth/me')).json.user),
    }
    return b
  }

  const laptop = browser(WINDOWS, JIO)
  const phone = browser(PHONE, JIO)

  await t.test('a sign-in shows its device and place, and the first one sends no mail', async () => {
    assert.equal((await laptop.login()).status, 200)
    const { sessions, earlier } = await laptop.list()
    assert.equal(sessions.length, 1)
    assert.equal(earlier.length, 0)
    assert.equal(sessions[0].current, true)
    const [p] = sessions[0].places
    assert.deepEqual([p.browser, p.system, p.type, p.country, p.region, p.vpn, p.ip], ['Chrome', 'Windows', 'computer', 'IN', 'Karnataka', '', JIO])
    assert.equal(mails.length, 0)
  })

  await t.test('a new device sends a mail, the same one signing in again does not', async () => {
    await phone.login()
    assert.equal(mails.length, 1)
    assert.match(mails[0], /New sign-in to your account[\s\S]*Chrome on Android[\s\S]*Karnataka, India/)
    await phone.go('POST', '/auth/logout')
    await phone.login()
    assert.equal(mails.length, 1)
    const { sessions, earlier } = await laptop.list()
    assert.equal(sessions.length, 2)
    assert.equal(sessions.filter((s) => s.current).length, 1)
    assert.equal(sessions[0].current, true)
    assert.equal(earlier.length, 1, 'the signed-out one stays in the history')
  })

  await t.test('the same device somewhere else gets a new entry and keeps the old one', async () => {
    let told = 0
    const stop = watchSignIns(asha.id, () => told++)
    laptop.ip = SERVER
    const { sessions } = await laptop.list()
    const mine = sessions.find((s) => s.current)
    assert.equal(mine.places.length, 2)
    assert.deepEqual([mine.places[0].country, mine.places[0].vpn], ['DE', 'network'])
    assert.deepEqual([mine.places[1].country, mine.places[1].ip], ['IN', JIO])
    assert.equal(told, 1)
    assert.match(mails.at(-1)!, /used from a new country[\s\S]*Germany[\s\S]*VPN or proxy/)
    // Going back adds nothing: it is the first entry again.
    laptop.ip = JIO
    const again = (await laptop.list()).sessions.find((s) => s.current)
    assert.equal(again.places.length, 2)
    assert.equal(again.places[0].country, 'IN')
    assert.equal(mails.length, 2)
    stop()
  })

  await t.test('a clock from elsewhere is pointed out, and a missing one changes nothing', async () => {
    const b = browser(WINDOWS, DELHI, 'America/New_York')
    await b.login()
    assert.equal((await b.list()).sessions.find((s) => s.current).places[0].vpn, 'clock')
    b.zone = ''
    b.agent = WINDOWS + ' '
    const mine = (await b.list()).sessions.find((s) => s.current)
    assert.deepEqual([mine.places.length, mine.places[0].vpn], [1, 'clock'])
    b.zone = 'Not/AZone'
    assert.equal((await b.go('GET', '/security')).status, 200)
    await b.go('POST', '/auth/logout')
  })

  await t.test('a typed X-Forwarded-For entry is not believed, only the proxy’s own', async () => {
    const b = browser(WINDOWS, '8.8.8.8, ' + JIO)
    await b.login()
    assert.equal((await b.list()).sessions.find((s) => s.current).places[0].ip, JIO)
    await b.go('POST', '/auth/logout')
  })

  await t.test('the country for a phone number', async () => {
    assert.equal(clockCountry(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Kolkata' }).resolvedOptions().timeZone), 'IN')
    const where = async (ip: string, zone: string) => (await browser(PHONE, ip, zone).go('GET', '/where')).json.country
    assert.equal(await where(JIO, ''), 'IN')
    assert.equal(await where('192.168.1.5', 'Asia/Kolkata'), 'IN')
    assert.equal(await where(SERVER, 'Asia/Dubai'), 'AE', 'the clock wins over a VPN')
    assert.equal(await where('127.0.0.1', ''), '')
  })

  await t.test('one device can be signed out, but only by its owner', async () => {
    const target = (await laptop.list()).sessions.find((s) => !s.current).id
    const other = browser(WINDOWS, JIO)
    await other.login('boss@example.test')
    assert.equal((await other.go('POST', '/security/sign-out', { session: target })).status, 404)
    assert.equal(await phone.signedIn(), true)
    assert.equal((await laptop.go('POST', '/security/sign-out', { session: target })).status, 200)
    assert.equal(await phone.signedIn(), false)
    assert.equal(await laptop.signedIn(), true)
    assert.equal((await browser(PHONE, JIO).go('GET', '/security')).status, 401)
  })

  await t.test('a sign-in lasts as long as it is used, on the shop and in the admin panel', async () => {
    const S = loginSchema.sessions
    const panel = browser(WINDOWS, JIO)
    assert.equal((await panel.go('POST', '/admin/login', { email: 'boss@example.test', password: 'first-password-1' })).status, 200)
    const year = 365 * 86_400_000
    const ends = async (kind: 'shop' | 'admin', user: string) => {
      const rows = await logins.select({ at: S.expiresAt }).from(S).where(and(eq(S.kind, kind), eq(S.userId, user)))
      return Math.max(...rows.map((r) => r.at.getTime())) - Date.now()
    }
    // almost over, as sessions from before this rule are
    await logins.update(S).set({ expiresAt: new Date(Date.now() + 60_000) })
    assert.equal(await laptop.signedIn(), true)
    assert.equal((await panel.go('GET', '/admin/me')).json.admin.username, 'boss')
    assert.ok((await ends('shop', asha.id)) > year)
    assert.ok((await ends('admin', boss.id)) > year)
    const cookies = async (path: string, jar: Map<string, string>) =>
      (await site.request('/api' + path, { headers: { 'user-agent': WINDOWS, 'x-forwarded-for': JIO, cookie: [...jar].map(([k, v]) => k + '=' + v).join('; ') } })).headers.getSetCookie()
    assert.ok((await cookies('/auth/me', laptop.jar)).some((x) => x.startsWith('im_session=') && x.includes('Max-Age=34560000')))
    assert.equal((await cookies('/admin/me', panel.jar)).filter((x) => x.startsWith('im_admin=') && x.includes('Max-Age=34560000')).length, 2)
  })

  await t.test('all the others, then everything', async () => {
    await phone.login()
    await laptop.go('POST', '/security/sign-out', { scope: 'others' })
    assert.deepEqual([await phone.signedIn(), await laptop.signedIn()], [false, true])
    await phone.login()
    await laptop.go('POST', '/security/sign-out', { scope: 'all' })
    assert.deepEqual([await phone.signedIn(), await laptop.signedIn()], [false, false])
    assert.equal((await logins.select().from(loginSchema.sessions).where(eq(loginSchema.sessions.userId, asha.id))).length, 0)
    assert.ok((await logins.select().from(loginSchema.sessions).where(eq(loginSchema.sessions.userId, boss.id))).length > 0, 'nobody else is touched')
  })

  await t.test('a new password signs the others out and is not a weak one', async () => {
    await laptop.login()
    await phone.login()
    const set = (current: string, next: string) => laptop.go('POST', '/security/password', { current, next })
    assert.equal((await set('wrong', 'second-password-2')).status, 403)
    for (const weak of ['password123', '12345678', 'aaaaaaaa', 'first-password-1']) assert.equal((await set('first-password-1', weak)).status, 422, weak)
    assert.equal((await set('first-password-1', 'second-password-2')).status, 200)
    assert.deepEqual([await phone.signedIn(), await laptop.signedIn()], [false, true])
    const [{ hash }] = await logins.select({ hash: loginSchema.accounts.passwordHash }).from(loginSchema.accounts).where(eq(loginSchema.accounts.id, asha.id))
    assert.deepEqual([await verifyPassword('first-password-1', hash), await verifyPassword('second-password-2', hash)], [false, true])
    assert.ok(mails.some((m) => /Your password was changed/.test(m)))
  })

  await t.test('an admin session seen in another browser is told about, and ends when the others are signed out', async () => {
    const desk = browser(WINDOWS, JIO)
    assert.equal((await desk.go('POST', '/admin/login', { email: 'boss@example.test', password: 'first-password-1' })).status, 200)
    assert.equal((await desk.go('GET', '/admin/me')).json.admin?.username, 'boss')
    assert.equal(await desk.signedIn(), false)
    assert.equal((await desk.go('GET','/admin/security')).json.sessions[0].kind, 'admin')
    desk.jar.set('im_session',laptop.jar.get('im_session')!)
    const shop = await desk.list()
    assert.deepEqual(shop.sessions.filter(s=>s.current).map(s=>s.kind), ['shop'])
    const panel = (await desk.go('GET','/admin/security')).json
    assert.equal(panel.sessions[0].current,true)
    assert.equal((await desk.go('POST','/security/sign-out',{session:panel.sessions[0].id})).status,404)
    assert.equal((await desk.go('POST','/admin/security/sign-out',{scope:'others'})).status,200)
    assert.equal(await desk.signedIn(),true)
    assert.equal((await desk.go('POST','/admin/security/password',{current:'first-password-1',next:'new-admin-password-2'})).status,200)
    assert.equal(await desk.signedIn(),true)
    assert.equal((await desk.go('GET','/admin/me')).json.admin.username,'boss')
    const other = browser(PHONE, SERVER)
    other.jar.set('im_admin', desk.jar.get('im_admin')!)
    assert.equal((await other.go('GET', '/admin/fees')).status, 200)
    assert.ok(mails.some((m) => /Your admin session is used in another browser/.test(m)))
    assert.equal((await desk.go('POST', '/admin/logout')).status, 200)
    assert.notEqual((await other.go('GET', '/admin/fees')).status, 200)
  })
})
