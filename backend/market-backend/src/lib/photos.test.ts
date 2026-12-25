import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import sharp from 'sharp'
import type { AppEnv } from './http.js'

test('uploaded photos are made small and kept in Cloudinary, and backups can be put back', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'imaginary-photos-'))
  // Stands in for Cloudinary: checks the signature and remembers what is stored.
  const stored = new Map<string, Buffer>()
  const cloud = createServer(async (req, res) => {
    const form = await new Request('http://x', { method: 'POST', headers: { 'content-type': req.headers['content-type']! }, body: req as never, duplex: 'half' } as RequestInit).formData()
    const signed = [...form].filter(([k]) => !['file', 'api_key', 'signature'].includes(k)).map(([k, v]) => `${k}=${v}`).sort().join('&')
    const good = form.get('signature') === createHash('sha1').update(signed + 'test-secret').digest('hex') && form.get('api_key') === '123456'
    const id = String(form.get('public_id'))
    if (good && req.url === '/v1_1/testcloud/image/upload') stored.set(id, Buffer.from(await (form.get('file') as File).arrayBuffer()))
    if (good && req.url === '/v1_1/testcloud/image/destroy') stored.delete(id)
    res.writeHead(good ? 200 : 401, { 'content-type': 'application/json' }).end(JSON.stringify(good ? { version: 42 } : { error: { message: 'Invalid Signature' } }))
  })
  await new Promise<void>((done) => cloud.listen(0, '127.0.0.1', done))
  Object.assign(process.env, {
    NODE_ENV: 'test', DATABASE_URL: '', PGLITE_DIR: join(dir, 'db'), UPLOAD_DIR: join(dir, 'up'), PAYMENT_MODE: 'test', SMTP_HOST: '',
    CLOUDINARY_URL: 'cloudinary://123456:test-secret@testcloud', CLOUDINARY_API: `http://127.0.0.1:${(cloud.address() as AddressInfo).port}`,
  })
  const { db, schema: s, closeDb } = await import('../db/client.js')
  t.after(async () => {
    cloud.close()
    await closeDb()
    await rm(dir, { recursive: true, force: true })
  })
  const { seller } = await import('../routes/seller.js')
  const { account } = await import('../routes/account.js')
  const { compress, photoUrl } = await import('./photos.js')
  const [user] = await db.insert(s.users).values({ username: 'sam', name: 'Sam', email: 'sam@example.test', passwordHash: 'x', emailVerifiedAt: new Date() }).returning()
  const [store] = await db.insert(s.stores).values({ ownerId: user.id, name: 'Sam', slug: 'sam', status: 'approved' }).returning()
  await db.insert(s.categories).values({ id: 'keys', name: 'Keys', short: 'Keys' })
  const site = new Hono<AppEnv>()
  site.use('*', async (c, next) => {
    c.set('user', { id: user.id, email: user.email, name: user.name, username: 'sam', role: 'buyer', emailVerified: true, muted: false })
    await next()
  })
  site.route('/', seller)
  site.route('/', account)

  // A noisy 4000 × 3000 phone photo, turned on its side, with a place in it.
  const photo = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: '#a65', noise: { type: 'gaussian', mean: 128, sigma: 12 } } })
    .jpeg({ quality: 92 })
    .withExif({ IFD0: { Make: 'Phone' }, IFD3: { GPSLatitude: '20/1 27/1 0/1' } })
    .withMetadata({ orientation: 6 })
    .toBuffer()
  const upload = async (data: Buffer) => {
    const form = new FormData()
    form.set('file', new File([new Uint8Array(data)], 'a.jpg'))
    const r = await site.request('/uploads', { method: 'POST', body: form })
    return { status: r.status, data: (await r.json().catch(() => ({}))) as { url: string } }
  }
  const product = (image: string | null) => ({
    title: 'Steam key', brand: 'Steam', category: 'keys', region: 'India', delivery: 'manual', eta: '10 min', image,
    variants: [{ label: 'One', price: 100, mrp: 100, stock: 5 }],
  })
  const send = async (method: string, path: string, data?: unknown) => {
    const r = await site.request(path, { method, body: data === undefined ? undefined : JSON.stringify(data) })
    return { status: r.status, data: (await r.json()) as any }
  }

  let first = ''
  await t.test('a big photo gets small, upright, and loses its place', async () => {
    const r = await upload(photo)
    assert.equal(r.status, 201)
    first = r.data.url
    assert.match(first, /^https:\/\/res\.cloudinary\.com\/testcloud\/image\/upload\/v42\/imaginary\/[a-f0-9]{32}\.webp$/)
    // The card-sized copy is ours too, so Cloudinary never has to make one (that would cost credits).
    const name = 'imaginary/' + first.slice(-37, -5)
    assert.deepEqual([...stored.keys()].sort(), [name, name + '-s'].sort())
    const sizes = await Promise.all([name, name + '-s'].map((n) => sharp(stored.get(n)!).metadata()))
    assert.deepEqual(sizes.map((i) => [i.format, i.width, i.height, i.exif]), [['webp', 900, 1200, undefined], ['webp', 450, 600, undefined]])
    assert.ok(stored.get(name)!.length < photo.length / 5, `${photo.length} -> ${stored.get(name)!.length}`)
    assert.deepEqual(await readdir(join(dir, 'up')).catch(() => []), []) // nothing stays on this computer
  })

  await t.test('only real pictures, and only from our own cloud', async () => {
    assert.equal((await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'))).status, 415)
    assert.equal((await upload(Buffer.from('not a picture'))).status, 415)
    assert.equal((await upload(Buffer.alloc(11 * 1024 * 1024))).status, 413)
    assert.equal(stored.size, 2)
    for (const bad of [first.replace('.webp', '-s.webp'), first.replace('testcloud', 'other'), first.replace('https', 'http'), first + '?x', '/uploads/../a.webp']) assert.equal(photoUrl.test(bad), false, bad)
    assert.equal((await send('POST', '/products', product(first.replace('testcloud', 'other')))).status, 422)
    assert.equal((await sharp(await compress(await sharp({ create: { width: 50, height: 40, channels: 4, background: '#0000' } }).png().toBuffer(), 'product')).metadata()).width, 50)
  })

  await t.test('a replaced photo, and one of a deleted product, leaves the storage', async () => {
    const made = await send('POST', '/products', product(first))
    assert.equal(made.status, 201, JSON.stringify(made.data))
    const twin = await send('POST', '/products', product(first))
    const second = (await upload(photo)).data.url
    assert.equal((await send('PUT', '/products/' + made.data.product.id, product(second))).status, 200)
    assert.equal(stored.size, 4) // the twin still shows the first one
    assert.equal((await send('DELETE', '/products/' + twin.data.product.id)).status, 200)
    assert.equal(stored.size, 2)
    assert.equal((await db.select().from(s.products).where(eq(s.products.storeId, store.id)))[0].image, second)
  })

  await t.test('profile and store pictures: cut to shape, replaced, and safe from someone else’s product', async () => {
    const put = async (path: string, data = photo, method = 'PUT') => {
      const form = new FormData()
      form.set('file', new File([new Uint8Array(data)], 'a.jpg'))
      const r = await site.request(path, { method, body: method === 'PUT' ? form : undefined })
      return { status: r.status, url: ((await r.json().catch(() => ({}))) as { url: string }).url }
    }
    const before = stored.size
    const shape = async (url: string) => {
      const file = stored.get('imaginary/' + url.slice(-37, -5))!
      const { width, height } = await sharp(file).metadata()
      return [width, height, file.length < 170 * 1024]
    }
    const avatar = (await put('/profile/photos/avatar')).url
    const cover = (await put('/profile/photos/cover')).url
    const logo = (await put('/photos/logo')).url
    const wide = (await put('/photos/cover')).url
    assert.deepEqual(await Promise.all([avatar, cover, logo, wide].map(shape)), [[320, 320, true], [1600, 500, true], [320, 320, true], [1600, 500, true]])
    assert.equal(stored.size, before + 4)
    const person = async () => (await db.select().from(s.users).where(eq(s.users.id, user.id)))[0]
    const shop = async () => (await db.select().from(s.stores).where(eq(s.stores.id, store.id)))[0]
    assert.deepEqual([(await person()).avatar, (await person()).cover, (await shop()).logo, (await shop()).cover], [avatar, cover, logo, wide])

    // A product that borrows the address can be deleted without taking the picture along.
    const thief = await send('POST', '/products', product(avatar))
    assert.equal((await send('DELETE', '/products/' + thief.data.product.id)).status, 200)
    assert.equal(stored.size, before + 4)

    const next = (await put('/profile/photos/avatar')).url
    assert.notEqual(next, avatar)
    assert.equal(stored.size, before + 4) // the old one went
    assert.equal((await put('/profile/photos/avatar', Buffer.from('nope'))).status, 415)
    assert.equal((await person()).avatar, next)
    assert.equal((await put('/profile/photos/other')).status, 404)
    assert.equal((await put('/profile/photos/cover', photo, 'DELETE')).status, 200)
    assert.equal((await put('/photos/logo', photo, 'DELETE')).status, 200)
    assert.deepEqual([(await person()).cover, (await shop()).logo, stored.size], [null, null, before + 2])
    const { publicUser } = await import('./catalog.js')
    const { me } = await import('../routes/auth.js')
    assert.deepEqual([(await publicUser('sam'))!.avatar, (await me({ id: user.id } as never)).stores[0].cover], [next, wide])

    // An admin can take pictures away, and a deleted store takes its own along.
    const { mod } = await import('../routes/mod.js')
    const panel = new Hono<AppEnv>()
    panel.use('*', async (c, go) => {
      c.set('user', { id: user.id, email: 'x', name: 'x', username: 'x', role: 'admin', emailVerified: true, muted: false })
      await go()
    })
    panel.route('/', mod)
    assert.equal(((await (await panel.request('/users/sam')).json()) as { photos: boolean }).photos, true)
    assert.equal((await panel.request('/users/sam/photos', { method: 'DELETE' })).status, 200)
    assert.equal(((await (await panel.request('/users/sam')).json()) as { photos: boolean }).photos, false)
    assert.equal(stored.size, before + 1)
    const [extra] = await db.insert(s.stores).values({ ownerId: user.id, name: 'Two', slug: 'two', status: 'approved' }).returning()
    assert.equal((await put('/photos/logo?store=' + extra.id)).status, 200)
    assert.equal(stored.size, before + 2)
    assert.equal((await send('DELETE', '/store/' + extra.id, { confirm: 'two' })).status, 200)
    assert.equal(stored.size, before + 1)
    assert.equal((await panel.request('/stores/' + store.id + '/photos', { method: 'DELETE' })).status, 200)
    assert.equal(stored.size, before)
  })

  await t.test('a backup is locked, and brings everything back into an empty database only', async () => {
    const { makeBackup, openBackup, restoreBackup } = await import('./backup.js')
    const { sql } = await import('drizzle-orm')
    const { rowsOf } = await import('../db/raw.js')
    const release = (versionCode: number) => db.insert(s.appReleases).values({ platform: 'android', versionCode, versionName: String(versionCode), notes: 'नमस्ते “hi” \\ 你好 $1' })
    await release(1)
    await db.execute(sql`insert into chat.chats (id, type) values (9007199254740993, 'group')`)
    await db.execute(sql`insert into chat.rooms (chat_id, title, is_public, invite_code) values (9007199254740993, 'Trade', false, 'abc')`)
    await db.execute(sql`insert into chat.chat_members (chat_id, user_id, role) values (9007199254740993, ${user.uid}, 'owner')`)
    await db.execute(sql`insert into chat.messages (chat_id, id, sender_id, sender_device_id, ciphertext) values (9007199254740993, 9007199254740995, ${user.uid}, 0, '\\xff00e0a4a8')`)
    const file = await makeBackup('a-long-test-password')
    assert.equal(file.includes('sam@example.test'), false)
    assert.throws(() => openBackup(file, 'another-test-password'), /Wrong BACKUP_PASSWORD/)
    const data = openBackup(file, 'a-long-test-password')
    await assert.rejects(restoreBackup(data), /already has accounts/)
    await db.execute(sql`truncate users, stores, products, categories cascade`)
    await restoreBackup(data)
    assert.deepEqual(openBackup(await makeBackup('a-long-test-password'), 'a-long-test-password'), data)
    // numbers too long for JavaScript, and bytes that are no text, came back as they were
    const said = rowsOf<{ id: string; bytes: string }>(await db.execute(sql`select id::text as id, encode(ciphertext, 'hex') as bytes from chat.messages where chat_id = 9007199254740993`))
    assert.deepEqual(said, [{ id: '9007199254740995', bytes: 'ff00e0a4a8' }])
    // new rows go on counting after the restored ones
    await release(2)
    assert.equal((await db.select().from(s.appReleases)).length, 2)
  })
})
