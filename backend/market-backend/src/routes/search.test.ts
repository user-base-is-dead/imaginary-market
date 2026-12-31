import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import type { AppEnv } from '../lib/http.js'
import { addAccounts } from '../test/accounts.js'

// Forgiving search: slips, run-together words, nicknames, what is only similar, and what is recommended.
test('search', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'imaginary-market-'))
  Object.assign(process.env, { NODE_ENV: 'test', PGLITE_DIR: dir, PAYMENT_MODE: 'test', SMTP_HOST: '' })
  const { db, schema: s, closeDb } = await import('../db/client.js')
  t.after(async () => {
    await closeDb()
    await rm(dir, { recursive: true, force: true })
  })
  const { toUser } = await import('../lib/auth.js')
  const { catalog } = await import('./catalog.js')
  const { forgetWords, slips } = await import('../lib/search.js')

  const people = await addAccounts(['anna', 'sam', 'gamerkabir'].map((n) => ({ username: n, name: n, email: `${n}@example.test`, passwordHash: 'x' })))
  const site = new Hono<AppEnv>()
  site.use('*', async (c, next) => {
    const as = people.find((p) => p.username === c.req.header('as'))
    c.set('user', as ? toUser(as) : null)
    await next()
  })
  site.route('/', catalog)
  const get = async (path: string, as = '') => {
    const res = await site.request(path, { headers: { as } })
    assert.equal(res.status, 200, path)
    return (await res.json()) as any
  }
  const search = (q: string, more = '') => get(`/products?q=${encodeURIComponent(q)}${more}`)
  const titles = (r: any) => (r.items as any[]).map((i) => i.product.title)
  const similar = (r: any) => (r.similar?.items ?? []).map((i: any) => i.product.title)

  await db.insert(s.categories).values(
    [['top-ups', 'Top-ups'], ['subs', 'Subscriptions'], ['cards', 'Gift Cards']].map(([id, name], position) => ({ id, name, short: name, position })),
  )
  const [shop, hidden] = await db
    .insert(s.stores)
    .values([
      { ownerId: people[1].id, name: 'PixelHub', slug: 'pixelhub', status: 'approved' as const },
      { ownerId: people[2].id, name: 'Secret Shop', slug: 'secret', status: 'pending' as const },
    ])
    .returning()
  const add = async (title: string, brand: string, category: string, label = 'One', sold = 0, store = shop.id, status: 'active' | 'draft' = 'active', price = 100) => {
    const [p] = await db
      .insert(s.products)
      .values({ slug: title.toLowerCase().replace(/\W+/g, '-'), storeId: store, title, brand, category, delivery: 'instant', eta: 'Instant', soldCount: sold, status, basePrice: price, minPrice: price })
      .returning()
    await db.insert(s.variants).values({ productId: p.id, position: 0, label, price, mrp: price, stock: 5 })
    return p
  }

  await t.test('an empty shop answers without an error', async () => {
    assert.deepEqual(await get('/search/recommended'), { products: [], stores: [] })
    const r = await search('netflix')
    assert.deepEqual([r.total, r.similar, r.corrected], [0, null, null])
    forgetWords()
  })

  await add('Netflix Premium', 'Netflix', 'subs', '1 month', 50)
  await add('Spotify Premium', 'Spotify', 'subs', '3 months', 5)
  await add('Free Fire Diamonds', 'Garena', 'top-ups', '520 diamonds', 9)
  await add('PUBG Mobile UC', 'Krafton', 'top-ups', '660 UC', 7)
  await add('Steam Wallet Card', 'Valve', 'cards', '₹500', 3, shop.id, 'active', 500)
  await add('Office 365', 'Microsoft', 'subs')
  await add('Draft Zebraword', 'Zebraword', 'subs', 'One', 0, shop.id, 'draft')
  await add('Hidden Quokkaword', 'Quokkaword', 'subs', 'One', 0, hidden.id)

  await t.test('slips are counted', () => {
    assert.deepEqual([slips('netflx', 'netflix', 2), slips('pbug', 'pubg', 2), slips('steam', 'steam', 2), slips('abcdef', 'uvwxyz', 2)], [1, 1, 0, 3])
  })

  await t.test('a word as typed gives only what has it, the rest is similar', async () => {
    const r = await search('netflix')
    assert.deepEqual([titles(r), r.total, r.corrected, r.similar.kind], [['Netflix Premium'], 1, null, 'similar'])
    assert.ok(similar(r).includes('Spotify Premium'), 'same category')
    assert.ok(!similar(r).includes('Netflix Premium'), 'nothing twice')
  })

  await t.test('a misspelt word finds the right one and says so', async () => {
    for (const [typed, title, word] of [
      ['netflx', 'Netflix Premium', 'netflix'],
      ['Nteflix', 'Netflix Premium', 'netflix'],
      ['spotfy premum', 'Spotify Premium', 'spotify premium'],
      ['pbug', 'PUBG Mobile UC', 'pubg'],
      ['staem card', 'Steam Wallet Card', 'steam card'],
      ['frefire', 'Free Fire Diamonds', 'free fire'],
    ]) {
      const r = await search(typed)
      assert.deepEqual([typed, titles(r)[0], r.corrected], [typed, title, word])
    }
  })

  await t.test('joined words, nicknames, options, categories and filler', async () => {
    for (const [typed, title] of [
      ['freefire', 'Free Fire Diamonds'],
      ['free-fire', 'Free Fire Diamonds'],
      ['bgmi', 'PUBG Mobile UC'],
      ['buy netflix online', 'Netflix Premium'],
      ['netflix 1 month', 'Netflix Premium'],
      ['gift cards', 'Steam Wallet Card'],
      ['sasta spotify', 'Spotify Premium'],
    ]) {
      const r = await search(typed)
      assert.deepEqual([typed, titles(r)[0], r.corrected], [typed, title, null])
    }
    assert.deepEqual(titles(await search('ff')), ['Free Fire Diamonds'], 'ff is not the middle of Office')
    assert.deepEqual(titles(await search('off')), ['Office 365'])
  })

  await t.test('some of the words, or none of them', async () => {
    const some = await search('netflix hologram')
    assert.deepEqual([(await search('premium', '&page=9')).page, titles(await search('premium', '&page=9')).length], [1, 2], 'a page past the end is the last one')
    assert.deepEqual([some.total, some.similar.kind, similar(some)[0]], [0, 'similar', 'Netflix Premium'])
    const alone = await search('spotify', '&max=100&category=top-ups')
    assert.equal(alone.total, 0)
    const none = await search('qqqqzzzz')
    assert.deepEqual([none.total, none.similar.kind, similar(none)[0], none.corrected], [0, 'popular', 'Netflix Premium', null])
    for (const odd of ['%', '_', "'", '\\', '++', '@', '(', 'a b c d e f g h i j', 'नेटफ्लिक्स', '😀']) await search(odd)
    assert.equal((await search('%')).total, 0)
  })

  await t.test('similar products stay inside the filters', async () => {
    const r = await search('netflix', '&min=400')
    assert.deepEqual([r.total, similar(r)], [0, ['Steam Wallet Card']])
    assert.ok(!similar(await search('netflix', '&category=subs')).includes('Steam Wallet Card'))
  })

  await t.test('drafts and closed stores never show, not even as a correction', async () => {
    for (const word of ['zebraword', 'zebrawrd', 'quokkaword', 'quokkawrd']) {
      const text = JSON.stringify([await search(word), await get(`/search/suggest?q=${word}`)])
      assert.ok(!/Zebraword|Quokkaword/i.test(text.replaceAll(word, '')), word)
    }
    assert.equal((await get('/search/stores?q=secrt')).total, 0)
  })

  await t.test('stores and people with a close name', async () => {
    const store = await get('/search/stores?q=pixlhub')
    assert.deepEqual([store.items[0].slug, store.near, store.items[0].live, store.items[0].sold], ['pixelhub', true, 6, 74])
    assert.equal((await get('/search/stores?q=pixel')).near, false)
    const person = await get('/search/users?q=gamerkbir')
    assert.deepEqual([person.items[0].username, person.near, 'id' in person.items[0]], ['gamerkabir', true, false])
    await db.update(s.users).set({ deletedAt: new Date() }).where(eq(s.users.username, 'gamerkabir'))
    assert.equal((await get('/search/users?q=gamerkbir')).total, 0)
  })

  await t.test('the search box suggests corrected and similar products', async () => {
    const r = await get('/search/suggest?q=netflx')
    assert.deepEqual([r.products[0].title, r.corrected, r.similar.kind], ['Netflix Premium', 'netflix', 'similar'])
    assert.deepEqual((await get('/search/suggest?q=')).products, [])
  })

  await t.test('recommended: what sells, and first of all what someone follows', async () => {
    const all = await get('/search/recommended')
    assert.deepEqual([all.products[0].title, all.stores[0].slug], ['Netflix Premium', 'pixelhub'])
    const [other] = await db.insert(s.stores).values({ ownerId: people[0].id, name: 'Quiet', slug: 'quiet', status: 'approved' }).returning()
    await add('Quiet Item', 'Quiet', 'cards', 'One', 0, other.id)
    await db.insert(s.storeFollows).values({ userId: people[0].id, storeId: other.id })
    assert.equal((await get('/search/recommended', 'anna')).products[0].title, 'Quiet Item')
    assert.deepEqual((await get('/search/recommended?scope=users')), { products: [], stores: [] })
  })

  await t.test('four independent sellers appear for one product name',async()=>{
    const traders=await addAccounts(['kiroa','kirob','kiroc','kirod'].map(username=>({username,name:username,email:username+'@example.test',passwordHash:'x'})))
    for(const owner of traders){
      const [store]=await db.insert(s.stores).values({ownerId:owner.id,name:owner.username,slug:owner.username,status:'approved'}).returning()
      await add('Kiro '+owner.username,'Kiro','subs','Standard',0,store.id)
    }
    forgetWords()
    const page=await search('kiro')
    assert.equal(new Set(page.items.map((i:any)=>i.product.store.id)).size,4)
  })

  await t.test('reviews come ten at a time, newest first', async () => {
    const p = await add('Much Reviewed', 'Many', 'cards')
    const buyers = await addAccounts(Array.from({ length: 23 }, (_, i) => ({ username: 'buyer' + i, name: 'Buyer ' + i, email: `buyer${i}@example.test`, passwordHash: 'x' })))
    // two share every moment, so the order may not depend on the time alone
    await db.insert(s.reviews).values(buyers.map((b, i) => ({ productId: p.id, userId: b.id, rating: 5, title: 'Review ' + i, createdAt: new Date(Date.UTC(2026, 0, 1 + Math.floor(i / 2))) })))
    const page = (n: number | string) => get(`/products/${p.slug}/reviews?page=${n}`)
    const all = await Promise.all([1, 2, 3].map(page))
    assert.deepEqual(all.map((r) => [r.reviews.length, r.total, r.page, r.pages]), [[10, 23, 1, 3], [10, 23, 2, 3], [3, 23, 3, 3]])
    const seen = all.flatMap((r) => r.reviews)
    assert.equal(new Set(seen.map((r: any) => r.id)).size, 23)
    assert.equal(seen[0].title, 'Review 22')
    assert.deepEqual((await get('/products/' + p.slug)).reviews, all[0].reviews)
    assert.deepEqual([(await page(99)).page, (await page('x')).page, (await page(0)).page], [3, 1, 1])
    assert.equal((await site.request('/products/not-there/reviews')).status, 404)
  })
})
