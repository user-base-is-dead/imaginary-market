import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { eq, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import sharp from 'sharp'
import type { AppEnv } from '../lib/http.js'
import { pretendChatServer } from '../test/chat-server.js'

test('photos in support chats end after a day, groups keep theirs, and the admin sees and cleans what is stored', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'imaginary-chat-photos-'))
  const stored = new Map<string, number>()
  let broken = false
  const cloud = createServer(async (req, res) => {
    const say = (status: number, data: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data))
    if (broken) return say(500, { error: { message: 'down' } })
    if (req.method === 'GET') {
      if (req.headers.authorization !== 'Basic ' + Buffer.from('123456:test-secret').toString('base64')) return say(401, {})
      if (req.url!.endsWith('/usage')) return say(200, { credits: { usage: 0.5, limit: 25 } })
      // two to a page, to see that every page is read
      const at = Number(new URL('http://x' + req.url).searchParams.get('next_cursor') ?? 0)
      const all = [...stored].sort()
      return say(200, {
        resources: all.slice(at, at + 2).map(([id, bytes]) => ({ public_id: id, bytes, created_at: '2026-01-01T00:00:00Z', secure_url: `https://res.cloudinary.com/testcloud/image/upload/v42/${id}.webp` })),
        next_cursor: at + 2 < all.length ? String(at + 2) : undefined,
      })
    }
    const form = await new Request('http://x', { method: 'POST', headers: { 'content-type': req.headers['content-type']! }, body: req as never, duplex: 'half' } as RequestInit).formData()
    const id = String(form.get('public_id'))
    if (req.url!.endsWith('/upload')) stored.set(id, (form.get('file') as File).size)
    else stored.delete(id)
    say(200, { version: 42 })
  })
  await new Promise<void>((done) => cloud.listen(0, '127.0.0.1', done))
  Object.assign(process.env, {
    NODE_ENV: 'test', DATABASE_URL: '', PGLITE_DIR: join(dir, 'db'), UPLOAD_DIR: join(dir, 'up'), PAYMENT_MODE: 'test', SMTP_HOST: '',
    CLOUDINARY_URL: 'cloudinary://123456:test-secret@testcloud', CLOUDINARY_API: `http://127.0.0.1:${(cloud.address() as AddressInfo).port}`,
  })
  const chats = await pretendChatServer()
  const { db, schema: s, closeDb } = await import('../db/client.js')
  t.after(async () => {
    chats.close()
    cloud.close()
    await closeDb()
    await rm(dir, { recursive: true, force: true })
  })
  const { toUser } = await import('../lib/auth.js')
  const { cleanPhotos } = await import('../lib/photos.js')
  const { internal } = await import('./internal.js')
  const { admin } = await import('./admin.js')
  const { seller } = await import('./seller.js')
  const { account } = await import('./account.js')
  const { supportChat } = await import('./live-support.js')
  const people = await db
    .insert(s.users)
    .values(['anna', 'sam', 'mei', 'boss'].map((u) => ({ username: u, name: u, email: `${u}@example.test`, passwordHash: 'x', emailVerifiedAt: new Date(), role: u === 'boss' ? ('admin' as const) : ('buyer' as const) })))
    .returning()
  const user = Object.fromEntries(people.map((p) => [p.username, p]))
  const [shop] = await db.insert(s.stores).values({ ownerId: user.sam.id, name: 'Key Shop', slug: 'key-shop', status: 'approved', allowContact: true }).returning()
  await db.insert(s.categories).values({ id: 'keys', name: 'Keys', short: 'Keys' })
  const site = new Hono<AppEnv>()
  site.use('*', async (c, next) => {
    const as = c.req.header('as') ?? ''
    c.set('user', user[as] ? toUser(user[as]) : null)
    c.set('admin', user[as]?.role === 'admin' ? toUser(user[as]) : null)
    await next()
  })
  site.route('/admin', admin).route('/seller', seller).route('/', account).route('/', supportChat).route('/internal', internal)
  const picture = await sharp({ create: { width: 2400, height: 1800, channels: 3, background: '#a65' } }).jpeg().toBuffer()
  let cookie = ''
  const call = async (as: string, method: string, path: string, data?: unknown, file?: Buffer) => {
    const form = new FormData()
    if (file) {
      form.set('data', JSON.stringify(data ?? {}))
      form.set(data ? 'photo' : 'file', new File([new Uint8Array(file)], 'a.jpg'))
    }
    const res = await site.request(path, { method, headers: { as, cookie }, body: file ? form : data ? JSON.stringify(data) : undefined })
    if (res.headers.get('set-cookie')) cookie = res.headers.get('set-cookie')!.split(';')[0]
    return { status: res.status, data: (await res.json()) as any }
  }
  const photos = async (query = '') => (await call('boss', 'GET', '/admin/photos' + query)).data
  const older = (hours: number, name?: string) => db.update(s.photos).set({ createdAt: new Date(Date.now() - hours * 3_600_000) }).where(name ? eq(s.photos.name, name) : undefined)
  /** The chat server hands over the picture of a group and keeps its address. */
  const roomPhoto = async (as: string, file: Buffer, key = process.env.IM_INTERNAL_KEY!) => {
    const res = await site.request('/internal/photo?user=' + user[as].uid, { method: 'POST', headers: { 'x-internal-key': key }, body: new Uint8Array(file) })
    return { status: res.status, data: (await res.json()) as any }
  }
  let group = ''
  let groupPhoto = ''
  let thread = ''
  const read = async (as = '') => (await call(as, 'GET', '/support/chat?thread=' + thread)).data.messages as any[]

  await t.test('support takes photos, from guests as well, but not in a closed chat', async () => {
    const ask = { subject: 'Help', reason: 'It does not work', contactEmail: 'g@example.test', phone: '+919876543210' }
    thread = (await call('', 'POST', '/support/chat/request', ask)).data.thread.id
    assert.equal((await call('', 'POST', '/support/chat', { body: '', threadId: thread })).status, 422)
    assert.equal((await call('', 'POST', '/support/chat', { body: '', threadId: thread }, picture)).status, 201)
    assert.equal(stored.size, 1) // one file, no small copy
    assert.equal((await call('boss', 'POST', '/admin/support/' + thread, { body: 'See @key-shop or @Sam, not mail@sam.test' }, picture)).status, 201)
    const rows = await read()
    assert.deepEqual(rows.map((m) => Boolean(m.image?.url)), [false, true, true])
    assert.match(rows[1].image.url, /^https:\/\/res\.cloudinary\.com\/testcloud\/image\/upload\/v42\/imaginary\/[a-f0-9]{32}\.webp$/)
    assert.ok(Math.abs(Date.parse(rows[1].image.until) - Date.now() - 86_400_000) < 60_000)
    assert.deepEqual(rows[2].tags, { 'key-shop': 'store', sam: 'user' })
    assert.equal((await call('mei', 'POST', '/support/chat', { body: '', threadId: thread }, picture)).status, 409)
    assert.equal((await call('', 'POST', '/support/chat', { body: 'x', threadId: thread }, Buffer.from('not a picture'))).status, 415)
    assert.equal(stored.size, 2)
  })

  await t.test('one name belongs to one person or one store', async () => {
    const apply = { name: 'New', handle: 'anna', about: '', application: 'I would like to sell many keys', country: 'IN', region: 'Delhi', city: 'Delhi' }
    assert.equal((await call('mei', 'POST', '/seller/store', apply)).status, 409)
    assert.equal((await call('mei', 'POST', '/seller/store', { ...apply, handle: 'support' })).status, 422)
    await db.insert(s.stores).values({ ownerId: user.sam.id, name: 'Two', slug: 'two_two' })
    assert.equal((await call('mei', 'PATCH', '/profile', { username: 'two_two' })).status, 409)
    assert.equal((await call('mei', 'PATCH', '/profile', { username: 'mei_two' })).status, 200)
    await db.update(s.users).set({ username: 'mei' }).where(eq(s.users.id, user.mei.id))
  })

  await t.test('a group’s picture is kept small, and only the chat server may bring one', async () => {
    const made = await roomPhoto('anna', picture)
    assert.equal(made.status, 200)
    groupPhoto = made.data.url
    assert.ok(made.data.bytes > 0 && made.data.bytes === stored.get('imaginary/' + groupPhoto.slice(-37, -5)))
    assert.equal(stored.size, 3)
    assert.equal((await roomPhoto('anna', picture, 'wrong')).status, 404)
    assert.equal((await roomPhoto('anna', Buffer.from('not a picture'))).status, 415)
    assert.equal(stored.size, 3)
    group = await chats.room('Trade', [user.anna.uid, user.mei.uid], { photo: groupPhoto })
  })

  await t.test('the admin sees whose photo it is and where', async () => {
    const all = await photos()
    assert.equal(all.totals.chat.n, 3)
    assert.ok(all.database.bytes > 0)
    const places = Object.fromEntries(all.photos.map((p: any) => [p.uses[0].place + ':' + p.by, p]))
    assert.deepEqual(Object.keys(places).sort(), ['room:anna', 'support:boss', 'support:null'])
    assert.deepEqual([places['room:anna'].uses[0].title, places['room:anna'].uses[0].owner, places['room:anna'].expiresAt], ['Trade', 'anna', null])
    assert.ok(all.photos.every((p: any) => p.url && p.state === 'used'))
    assert.ok(places['support:null'].expiresAt)
    assert.equal((await photos('?q=@anna')).photos.length, 1)
    assert.equal((await photos('?q=trade')).photos.length, 1)
    assert.equal((await call('anna', 'GET', '/admin/photos')).status, 401)
  })

  await t.test('after a day a support photo is gone from the storage and the message says so; a group’s stays', async () => {
    const first = (await read())[1]
    await older(48)
    await db.update(s.photos).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(s.photos.url, first.image.url))
    broken = true
    await cleanPhotos()
    assert.equal(stored.size, 3)
    const image = async () => (await read()).find((m) => m.id === first.id).image
    assert.equal((await image()).url, null) // nobody sees it, even while the storage is down
    broken = false
    await cleanPhotos()
    assert.equal(stored.size, 3) // not asked again right away
    await db.update(s.photos).set({ retryAt: new Date(0) }).where(eq(s.photos.url, first.image.url))
    await cleanPhotos()
    assert.equal(stored.size, 2)
    assert.ok((await image()).until)
    assert.equal((await db.select().from(s.photos).where(eq(s.photos.url, first.image.url))).length, 0)
    assert.ok(stored.has('imaginary/' + groupPhoto.slice(-37, -5)))
  })

  await t.test('a picture chosen for a group that was never made goes after a day', async () => {
    const { url } = (await roomPhoto('mei', picture)).data
    const name = url.slice(-37, -5)
    await db.execute(sql`insert into chat.media (id, owner_id, storage_key, size) values (5, ${user.mei.uid}, ${url}, 1)`)
    await cleanPhotos()
    assert.ok(stored.has('imaginary/' + name)) // still being chosen
    await db.execute(sql`update chat.media set created_at = now() - interval '25 hours' where id = 5`)
    await older(25, name)
    await cleanPhotos()
    assert.equal(stored.has('imaginary/' + name), false)
    assert.equal(stored.size, 2)
  })

  const offer = (image: string | null) => ({ title: 'Steam key', brand: 'Steam', category: 'keys', region: 'India', delivery: 'manual', eta: '10 min', image, variants: [{ label: 'One', price: 100, mrp: 100, stock: 5 }] })
  const upload = async () => (await call('sam', 'POST', `/seller/uploads?store=${shop.id}`, undefined, picture)).data.url as string
  const path = `/seller/products?store=${shop.id}`

  await t.test('unused uploads show as unused and leave after a day; used ones never do', async () => {
    const used = await upload()
    const { product } = (await call('sam', 'POST', path, offer(used))).data
    assert.ok(product)
    const lost = await upload()
    const name = lost.slice(-37, -5)
    const before = stored.size
    assert.equal((await photos()).photos.find((p: any) => p.name === name).state, 'new')
    assert.equal((await photos('?show=unused')).photos.length, 0)
    await older(3)
    const waste = await photos('?show=unused')
    assert.deepEqual(waste.photos.map((p: any) => [p.name, p.by, p.state]), [[name, 'sam', 'unused']])
    assert.equal(waste.totals.unused.n, 1)
    await cleanPhotos()
    assert.equal(stored.size, before)
    await older(25)
    await cleanPhotos()
    assert.equal(stored.size, before - 2) // the photo and its small copy
    assert.equal((await call('sam', 'POST', path, offer(lost))).status, 422) // and can't be used any more
    assert.equal((await call('sam', 'POST', path, offer((await read()).at(-1).image.url))).status, 422) // a support photo won’t last
    const shown = (await photos('?show=product')).photos
    assert.deepEqual(shown.map((p: any) => [p.uses[0].title, p.uses[0].owner, p.uses[0].link, p.state]), [['Steam key', 'sam', '/p/' + product.slug, 'used']])
  })

  await t.test('the storage check finds unknown files, forgets missing ones, and only the admin removes found ones', async () => {
    const ghost = randomBytes(16).toString('hex')
    stored.set('imaginary/' + ghost, 700)
    stored.set('imaginary/' + ghost + '-s', 300)
    stored.set('imaginary/not-ours', 5)
    const [gone] = (await photos('?show=product')).photos
    stored.delete('imaginary/' + gone.name)
    stored.delete('imaginary/' + gone.name + '-s')
    const n = (await photos()).totals.all.n
    assert.equal((await call('boss', 'POST', '/admin/photos/check')).status, 200)
    const now = await photos('?show=unused')
    assert.deepEqual(now.photos.map((p: any) => [p.name, p.bytes, p.kind, p.by]), [[ghost, 1000, '', null]])
    assert.equal(now.totals.all.n, n) // one came, one went
    assert.deepEqual(now.storage.plan, { used: 0.5, limit: 25 })
    await cleanPhotos()
    assert.ok(stored.has('imaginary/' + ghost))
    assert.deepEqual((await call('boss', 'POST', '/admin/photos/clean')).data, { removed: 1, failed: 0, more: false })
    assert.equal(stored.has('imaginary/' + ghost) || stored.has('imaginary/' + ghost + '-s'), false)
    assert.ok(stored.has('imaginary/not-ours'))
    broken = true
    assert.equal((await call('boss', 'POST', '/admin/photos/check')).status, 503)
    broken = false
    assert.ok((await photos()).totals.all.n >= n - 1) // nothing was forgotten because the storage was down
  })

  await t.test('removing a photo by hand takes it off its product, its message, its group and the storage', async () => {
    const url = await upload()
    const { product } = (await call('sam', 'POST', path, offer(url))).data
    const name = url.slice(-37, -5)
    assert.deepEqual((await call('boss', 'DELETE', '/admin/photos/' + name)).data, { gone: true })
    assert.equal((await db.select().from(s.products).where(eq(s.products.id, product.id)))[0].image, null)
    assert.equal(stored.has('imaginary/' + name), false)
    assert.equal((await call('boss', 'DELETE', '/admin/photos/' + name)).status, 404)
    const inChats = (await photos('?show=chat')).photos
    assert.deepEqual(inChats.map((p: any) => p.uses[0].place).sort(), ['room', 'support'])
    chats.heard.length = 0
    for (const p of inChats) assert.deepEqual((await call('boss', 'DELETE', '/admin/photos/' + p.name)).data, { gone: true })
    assert.equal((await read()).at(-1).image.url, null)
    assert.deepEqual(await chats.rows(sql`select photo_id from chat.rooms where chat_id = ${group}`), [{ photo_id: null }])
    await new Promise((done) => setTimeout(done, 80))
    assert.deepEqual(chats.heard.map((h) => h.path), [`/rooms/${group}/changed`]) // open chats show it at once
    const banner = (await call('boss', 'POST', '/admin/uploads', undefined, picture)).data.url
    const { layout } = (await call('boss', 'GET', '/admin/layout')).data
    delete layout.banners
    const slide = { id: 'a', image: banner, title: '', body: '', cta: '', link: '/', tone: 'dark', focusX: 50, focusY: 50, zoom: 100, visible: true }
    assert.equal((await call('boss', 'PUT', '/admin/layout', { ...layout, slides: [slide] })).status, 200)
    assert.equal((await call('boss', 'DELETE', '/admin/photos/' + banner.slice(-37, -5))).status, 409)
    assert.equal((await photos('?show=home')).photos[0].uses[0].place, 'home')
    assert.equal((await call('boss', 'PUT', '/admin/layout', { ...layout, slides: [] })).status, 200)
    assert.equal(stored.has('imaginary/' + banner.slice(-37, -5)), false)
    assert.equal((await call('boss', 'PUT', '/admin/layout', { ...layout, slides: [slide] })).status, 422)
  })
})
