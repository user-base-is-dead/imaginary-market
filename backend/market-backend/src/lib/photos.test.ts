import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import sharp from 'sharp'
import type { AppEnv } from './http.js'
import { addAccounts } from '../test/accounts.js'
import { photoFiles } from '../test/photo-files.js'

test('uploaded photos are made small and kept in the media folder, and backups can be put back', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'imaginary-photos-'))
  const stored = photoFiles(join(dir, 'media', 'photos'))
  Object.assign(process.env, {
    NODE_ENV: 'test', PGLITE_DIR: join(dir, 'db'), MEDIA_DIR: join(dir, 'media'), PAYMENT_MODE: 'test', SMTP_HOST: '',
  })
  const { db, logins, schema: s, closeDb } = await import('../db/client.js')
  t.after(async () => {
    await closeDb()
    await rm(dir, { recursive: true, force: true })
  })
  const { seller } = await import('../routes/seller.js')
  const { account } = await import('../routes/account.js')
  const { compress, photoUrl, removePhoto } = await import('./photos.js')
  const [user] = await addAccounts([{ username: 'sam', name: 'Sam', email: 'sam@example.test', passwordHash: 'x', emailVerifiedAt: new Date() }])
  const [store] = await db.insert(s.stores).values({ ownerId: user.id, name: 'Sam', slug: 'sam', status: 'approved' }).returning()
  await db.insert(s.categories).values({ id: 'keys', name: 'Keys', short: 'Keys' })
  const site = new Hono<AppEnv>()
  site.use('*', async (c, next) => {
    c.set('user', { id: user.id, email: user.email, name: user.name, username: 'sam', role: 'buyer', emailVerified: true, guest: false, muted: false })
    await next()
  })
  site.route('/', seller)
  site.route('/', account)

  // A noisy 2400 × 1800 phone photo, just under 1 MB, turned on its side, with a place in it.
  const photo = await sharp({ create: { width: 2400, height: 1800, channels: 3, background: '#a65', noise: { type: 'gaussian', mean: 128, sigma: 12 } } })
    .jpeg({ quality: 50 })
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
    assert.match(first, /^\/uploads\/[a-f0-9]{32}\.webp$/)
    const name = first.slice(-37, -5)
    assert.deepEqual(stored.names().sort(), [name, name + '-s'].sort())
    const sizes = await Promise.all([name, name + '-s'].map((n) => sharp(stored.get(n)).metadata()))
    assert.deepEqual(sizes.map((i) => [i.format, i.width, i.height, i.exif]), [['webp', 900, 1200, undefined], ['webp', 450, 600, undefined]])
    assert.ok(photo.length < 1024 * 1024 && stored.get(name).length < photo.length, `${photo.length} -> ${stored.get(name).length}`)
  })

  await t.test('only real pictures, and only our own addresses', async () => {
    assert.equal((await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'))).status, 415)
    assert.equal((await upload(Buffer.from('not a picture'))).status, 415)
    // Past 1 MB nothing gets in, however good a picture it is, and a video never does, whatever it calls itself.
    const heavy = await sharp({ create: { width: 2400, height: 1800, channels: 3, background: '#a65', noise: { type: 'gaussian', mean: 128, sigma: 40 } } }).jpeg({ quality: 90 }).toBuffer()
    assert.ok(heavy.length > 1024 * 1024)
    assert.equal((await upload(heavy)).status, 413)
    assert.equal((await upload(Buffer.concat([photo, Buffer.alloc(1024 * 1024 + 1 - photo.length)]))).status, 413)
    assert.equal((await upload(Buffer.alloc(101 * 1024 * 1024))).status, 413)
    assert.equal((await upload(Buffer.concat([Buffer.from('\0\0\0\x20ftypisom', 'latin1'), Buffer.alloc(5000)]))).status, 415)
    assert.equal(stored.size, 2)
    for (const bad of [first.replace('.webp', '-s.webp'), 'https://other.example' + first, '//other.example' + first, first + '?x', '/uploads/../a.webp']) assert.equal(photoUrl.test(bad), false, bad)
    assert.equal((await send('POST', '/products', product('https://other.example' + first))).status, 422)
    assert.equal((await sharp(await compress(await sharp({ create: { width: 50, height: 40, channels: 4, background: '#0000' } }).png().toBuffer(), 'product')).metadata()).width, 50)
  })

  await t.test('photos stay clean and always under 1 MB', async () => {
    const words = Array.from({ length: 60 }, (_, i) => `<text x="30" y="${40 + i * 39}" font-size="24" fill="${['#111', '#c00', '#06c'][i % 3]}">Order #${1000 + i} paid 853.87 USDT</text>`).join('')
    const screenshot = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="2400"><rect width="100%" height="100%" fill="#fff"/>${words}</svg>`)).png().toBuffer()
    const sent = await compress(screenshot, 'chat')
    const { width, height } = await sharp(sent).metadata()
    assert.deepEqual([width, height], [1080, 2400])
    const [was, is] = await Promise.all([screenshot, sent].map((p) => sharp(p).removeAlpha().greyscale().raw().toBuffer()))
    const off = was.reduce((sum, v, i) => sum + (v - is[i]) ** 2, 0) / was.length
    assert.ok(10 * Math.log10(255 ** 2 / off) > 38, 'text got blurry: ' + off)
    // The worst there is: pure noise, which hardly gets smaller.
    const noise = await sharp({ create: { width: 2600, height: 2600, channels: 3, background: '#777', noise: { type: 'gaussian', mean: 128, sigma: 90 } } }).jpeg({ quality: 80 }).toBuffer()
    for (const kind of ['product', 'small', 'avatar', 'cover', 'banner', 'chat'] as const) assert.ok((await compress(noise, kind)).length <= 1024 * 1024, kind)
  })

  await t.test('a photo made small on the device is kept as it is, but never what is hidden in it', async () => {
    const small = () => sharp({ create: { width: 320, height: 320, channels: 4, background: '#2a68' } })
    const plain = await small().webp({ quality: 78 }).toBuffer()
    assert.deepEqual(await compress(plain, 'avatar'), plain)
    const chrome = await small().withIccProfile('srgb').webp({ quality: 78 }).toBuffer()
    assert.ok(chrome.includes('ICCP'))
    const kept = await compress(chrome, 'avatar')
    assert.deepEqual([kept.includes('ICCP'), (await sharp(kept).metadata()).hasAlpha], [false, true])
    assert.deepEqual(await sharp(kept).raw().toBuffer(), await sharp(plain).raw().toBuffer())
    const located = await small().withExif({ IFD3: { GPSLatitude: '20/1 27/1 0/1' } }).webp().toBuffer()
    assert.ok(located.includes('EXIF'))
    assert.equal((await compress(located, 'avatar')).includes('EXIF'), false)
    assert.equal((await sharp(await compress(plain, 'cover')).metadata()).width, 1600)
    await assert.rejects(compress(plain.subarray(0, plain.length - 40), 'avatar'))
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

  await t.test('several photos: kept in order, at most eight, each one leaves the storage when it is taken away', async () => {
    const before = stored.size
    const urls = ['', ...(await Promise.all([1, 2].map(async () => (await upload(photo)).data.url)))]
    const own = (await upload(photo)).data.url
    const made = await send('POST', '/products', { ...product(null as never), images: [own, urls[1], own, urls[2]] })
    assert.equal(made.status, 201, JSON.stringify(made.data))
    // Without a first photo the next one takes its place, and none is there twice.
    assert.deepEqual([made.data.product.image, made.data.product.images], [own, [urls[1], urls[2]]])
    const path = '/products/' + made.data.product.id
    assert.equal((await send('PUT', path, { ...product(own), images: Array(8).fill(own) })).status, 422)
    assert.equal((await send('PUT', path, { ...product(own), images: ['/uploads/' + 'a'.repeat(32) + '.webp'] })).status, 422)
    // An older page that knows only one photo leaves the others alone.
    assert.deepEqual((await send('PUT', path, product(own))).data.product.images, [urls[1], urls[2]])
    assert.equal(stored.size, before + 6)
    assert.deepEqual((await send('PUT', path, { ...product(own), images: [urls[2]] })).data.product.images, [urls[2]])
    assert.equal(stored.size, before + 4)
    // An admin takes the first one away: the next moves up.
    await removePhoto(/[a-f0-9]{32}/.exec(own)![0])
    const [row] = await db.select().from(s.products).where(eq(s.products.id, made.data.product.id))
    assert.deepEqual([row.image, row.images], [urls[2], []])
    assert.equal((await send('DELETE', path)).status, 200)
    assert.equal(stored.size, before)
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
      const file = stored.get(url.slice(-37, -5))
      const { width, height } = await sharp(file).metadata()
      return [width, height, file.length < 1024 * 1024]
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
      c.set('admin', { id: user.id, email: 'x', name: 'x', username: 'x', role: 'admin', emailVerified: true, guest: false, muted: false })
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
    assert.ok(data.some((d) => d.in === 'credentials' && d.name === 'accounts' && d.rows.includes('sam@example.test')))
    assert.ok(data.every((d) => d.in === 'credentials' || !d.rows.includes('sam@example.test')), 'an email is only with the logins')
    await assert.rejects(restoreBackup(data), /already has accounts/)
    await db.execute(sql`truncate users, stores, products, categories cascade`)
    await assert.rejects(restoreBackup(data), /already has accounts/) // the logins are still there
    await logins.execute(sql`truncate accounts cascade`)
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
