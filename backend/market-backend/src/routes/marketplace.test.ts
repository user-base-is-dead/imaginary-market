import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { desc, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import type { AppEnv } from '../lib/http.js'
import { addAccounts } from '../test/accounts.js'

// Escrow and direct orders, category requests, support names, and deleting stores and accounts.
test('marketplace rules', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'imaginary-market-'))
  Object.assign(process.env, {
    NODE_ENV: 'test',
    WALLET_SECRET: 'test-only-secret-of-32-characters-1234',
    PGLITE_DIR: dir,
    PAYMENT_MODE: 'test',
    SMTP_HOST: '',
  })
  const { db, schema: s, closeDb } = await import('../db/client.js')
  t.after(async () => {
    await closeDb()
    await rm(dir, { recursive: true, force: true })
  })
  const { toUser, hashPassword } = await import('../lib/auth.js')
  const { orders } = await import('./orders.js')
  const { seller } = await import('./seller.js')
  const { catalog } = await import('./catalog.js')
  const { account } = await import('./account.js')
  const { admin } = await import('./admin.js')
  const { supportChat } = await import('./live-support.js')
  const { releaseDue } = await import('../lib/orders.js')

  const passwordHash = await hashPassword('test-only-pass')
  const people = await addAccounts(
    ['anna', 'sam', 'boss', 'newbie'].map((n) => ({
      username: n,
      name: n,
      email: `${n}@example.test`,
      passwordHash,
      emailVerifiedAt: new Date(),
      role: n === 'boss' ? ('admin' as const) : ('buyer' as const),
    })),
  )
  const user = Object.fromEntries(people.map((p) => [p.username, p]))
  const site = new Hono<AppEnv>()
  site.use('*', async (c, next) => {
    const as = c.req.header('as') ?? 'anna'
    c.set('user', toUser(user[as]))
    c.set('admin', as === 'boss' ? toUser(user.boss) : null)
    await next()
  })
  site.route('/', catalog).route('/', supportChat).route('/', account).route('/', orders).route('/seller', seller).route('/admin', admin)
  const call = async (as: string, method: string, path: string, data?: unknown) => {
    const res = await site.request(path, { method, headers: { as, 'content-type': 'application/json' }, body: data ? JSON.stringify(data) : undefined })
    return { status: res.status, data: (await res.json()) as any }
  }

  await db.insert(s.categories).values({ id: 'keys', name: 'Keys', short: 'Keys', blurb: '', icon: 'box', tint: '#aa7755', position: 0 })
  const [store] = await db.insert(s.stores).values({ ownerId: user.sam.id, name: 'Sam', slug: 'samstore', status: 'approved' }).returning()
  const listing = {
    title: 'Game key',
    brand: 'Acme',
    category: 'keys',
    description: 'Game key for PC',
    delivery: 'manual',
    eta: '10 min',
    variants: [{ label: 'One', price: 1000, mrp: 1000, stock: 10 }],
  }
  const made = await call('sam', 'POST', '/seller/products', listing)
  const product = made.data.product
  await call('sam', 'POST', `/seller/products/${product.id}/status`, { status: 'active' })
  assert.equal((await call('boss', 'POST', `/admin/listing-review/${product.id}`, { approve: true, version: 1, message: '' })).status, 200)
  const line = { variantId: product.variants[0].id, qty: 1 }
  const buy = async (mode: string, checkNote = '') => {
    const o = await call('anna', 'POST', '/orders', { lines: [line], mode, checkNote })
    await call('anna', 'POST', `/orders/${o.data.order.code}/pay-test`)
    return (await call('anna', 'GET', `/orders/${o.data.order.code}`)).data.order
  }
  const deliver = (id: string) => call('sam', 'POST', `/seller/orders/items/${id}/deliver`, { note: 'CODE-1' })

  await t.test('only the panel can assign the public admin store badge', async () => {
    const path = '/admin/mod/stores/' + store.id + '/badges'
    const data = { badges: ['admin'], verified: true }
    assert.equal((await call('sam', 'POST', path, data)).status, 401)
    assert.equal((await call('boss', 'POST', path, data)).status, 200)
    assert.deepEqual((await call('anna', 'GET', '/stores/samstore')).data.store.badges, ['admin'])
    assert.equal((await call('sam', 'GET', '/admin/stores')).status, 401)
  })

  await t.test('store review instructions stay private and keep the original question', async () => {
    const admin = { by: 'admin' as const, text: 'Please clarify your delivery times.', at: new Date().toISOString() }
    const seller = { by: 'seller' as const, text: 'My private response', at: new Date().toISOString() }
    await db.update(s.stores).set({ applicationMessages: [admin] }).where(eq(s.stores.id, store.id))
    await db.update(s.stores).set({ applicationMessages: [admin, seller] }).where(eq(s.stores.id, store.id))
    const notices = (await call('sam', 'GET', '/notices')).data.rows
    assert.ok(notices.some((r: any) => r.section === 'actions' && r.own_store === store.id && r.store_chat && r.detail.includes(admin.text)))
    assert.ok(!(await call('anna', 'GET', '/notices')).data.rows.some((r: any) => r.detail.includes(admin.text)))
  })

  await t.test('a first public release notifies only current followers and links to the storefront', async () => {
    const follow = (as: string, follow: boolean) => call(as, 'POST', '/stores/samstore/follow', { follow })
    const releases = async (as: string) => (await call(as, 'GET', '/notices')).data.rows.filter((r: any) => r.kind === 'product_release')
    const publish = (id: string) => call('sam', 'POST', '/seller/products/' + id + '/status', { status: 'active' })
    const pause = (id: string) => call('sam', 'POST', '/seller/products/' + id + '/status', { status: 'draft' })
    const approve = (id: string, version: number) =>
      call('boss', 'POST', '/admin/listing-review/' + id, { approve: true, version, message: 'Private review note' })

    assert.equal((await follow('anna', true)).status, 200)
    await follow('anna', true)
    await follow('newbie', true)
    await pause(product.id)
    await publish(product.id)
    assert.deepEqual(await releases('anna'), [])

    const p = (await call('sam', 'POST', '/seller/products', { ...listing, title: 'Launch edition' })).data.product
    await publish(p.id)
    assert.deepEqual(await releases('anna'), [])
    await follow('newbie', false)
    await follow('boss', true)
    assert.equal((await approve(p.id, 1)).status, 200)
    const alerts = await releases('anna')
    assert.equal(alerts.length, 1)
    const [notice] = alerts
    assert.equal(notice.section, 'stores')
    assert.match(notice.at, /T.*Z$/)
    assert.deepEqual([notice.subject, notice.detail, notice.product_slug, notice.seen, notice.store_id], ['Sam', 'Launch edition', p.slug, false, null])
    assert.deepEqual(await releases('newbie'), [])
    assert.deepEqual(await releases('sam'), [])
    assert.equal((await releases('boss'))[0].product_slug, p.slug)
    await follow('boss', false)
    assert.equal((await call('anna', 'GET', '/products/' + notice.product_slug)).status, 200)
    assert.equal((await call('anna', 'POST', '/notices', { through: String(notice.id) })).status, 200)
    await pause(p.id)
    assert.equal((await releases('anna'))[0].product_slug, null)
    await publish(p.id)
    const edit = { ...listing, variants: [{ ...listing.variants[0], id: p.variants[0].id, stock: 50 }] }
    await call('sam', 'PUT', '/seller/products/' + p.id, { ...edit, title: p.title })
    await call('sam', 'PUT', '/seller/products/' + p.id, { ...edit, title: 'Launch edition Plus' })
    await publish(p.id)
    const pending = (await call('boss', 'GET', '/admin/listing-review/item/' + p.id)).data.listing
    assert.equal((await approve(p.id, pending.review_version)).status, 200)
    assert.deepEqual(await releases('anna'), [{ ...notice, seen: true }])
    await call('sam', 'DELETE', '/seller/products/' + p.id)
    assert.equal((await releases('anna'))[0].product_slug, null)
    await follow('anna', false)
  })

  await t.test('each listing has its own review, private conversation, notice and one-use stock', async () => {
    const offer = { ...listing, title: 'Kiro', delivery: 'instant', variants: [{ ...listing.variants[0], entries: ['one\nline two', 'two'], stock: 100 }] }
    const p = (await call('sam', 'POST', '/seller/products', offer)).data.product
    assert.equal(p.variants[0].stock, 2)
    assert.equal((await call('sam', 'POST', '/seller/products', offer)).status, 409)
    const path = '/seller/products/' + p.id
    const review = '/admin/listing-review/' + p.id
    const ticket = async (id = p.id) => {
      const [t] = await db.select().from(s.supportThreads).where(eq(s.supportThreads.refId, id)).orderBy(desc(s.supportThreads.createdAt)).limit(1)
      return t && { id: t.id, status: t.status, outcome: t.outcome, closeReason: t.closeReason }
    }
    const status = (status: string) => call('sam', 'POST', path + '/status', { status })
    const decide = (version: number) => call('boss', 'POST', review, { approve: true, version, message: 'Approved' })
    assert.equal(await ticket(), undefined)
    assert.equal((await status('active')).data.product.status, 'draft')
    // Sending it in put a ticket in the admins’ queue. Its seller sees it once an admin writes in it, and nobody else does.
    const { id: tid } = await ticket()
    const queue = (kind: string) => call('boss', 'GET', '/admin/support?status=pending&kind=' + kind).then((r) => r.data.threads.map((x: any) => x.id))
    assert.ok((await queue('listing')).includes(tid))
    assert.ok(!(await queue('support')).includes(tid))
    const mine = async () => (await call('sam', 'GET', '/support/threads')).data.threads.some((x: any) => x.id === tid)
    assert.equal(await mine(), false)
    assert.equal((await call('sam', 'GET', '/support/chat?thread=' + tid)).data.thread, null)
    assert.equal((await call('sam', 'POST', '/support/chat', { body: 'Hello', threadId: tid })).status, 409)
    assert.equal((await call('boss', 'GET', '/admin/support/' + tid)).data.thread.shared, false)
    assert.equal((await call('boss', 'POST', '/admin/support/' + tid, { body: 'Which edition?' })).status, 201)
    assert.equal(await mine(), true)
    assert.equal((await call('anna', 'GET', '/support/chat?thread=' + tid)).data.thread, null)
    const seen = (await call('sam', 'GET', '/support/chat?thread=' + tid)).data
    assert.deepEqual([seen.thread.kind, seen.thread.refId, seen.messages.at(-1).body], ['listing', p.id, 'Which edition?'])
    assert.equal((await call('sam', 'POST', '/support/chat', { body: 'Standard', threadId: tid })).status, 201)
    // It ends with a decision, not before one.
    assert.equal((await call('sam', 'POST', '/support/chat/close', { threadId: tid })).status, 409)
    assert.equal((await call('boss', 'POST', '/admin/support/' + tid + '/status', { status: 'closed' })).status, 409)
    assert.equal((await decide(0)).status, 409)
    assert.equal((await decide(1)).status, 200)
    assert.deepEqual(await ticket(), { id: tid, status: 'closed', outcome: 'approved', closeReason: 'Approved' })
    assert.equal((await call('sam', 'POST', '/support/chat', { body: 'Thanks', threadId: tid })).status, 409)
    // Opening the ticket again is only for talking: the listing stays on sale.
    const talk = (to: string, reason?: string) => call('boss', 'POST', '/admin/support/' + tid + '/status', { status: to, reason })
    assert.equal((await talk('open', 'One more question')).data.thread.status, 'open')
    assert.equal((await call('sam', 'GET', '/support/chat?thread=' + tid)).data.messages.at(-1).body, 'One more question')
    assert.equal((await call('sam', 'GET', path)).data.product.status, 'active')
    assert.equal((await talk('closed')).data.thread.closeReason, '')
    assert.equal((await status('draft')).data.product.status, 'draft')
    assert.equal((await status('active')).data.product.status, 'active')
    const notices = (await call('sam', 'GET', '/notices')).data.rows
    assert.ok(notices.some((r: any) => r.section === 'actions' && r.detail.includes('Which edition?')))
    assert.ok(notices.some((r: any) => r.section === 'updates' && r.detail.includes('Approved')))
    assert.equal((await call('sam', 'POST', '/notices', { section: 'actions', through: String(notices[0].id) })).status, 200)
    const split = (await call('sam', 'GET', '/notices')).data.rows
    assert.ok(split.every((r: any) => r.section !== 'actions' || r.seen))
    assert.ok(split.some((r: any) => r.section === 'updates' && !r.seen))
    assert.equal((await call('sam', 'POST', '/notices', { through: String(notices[0].id) })).status, 200)
    assert.equal((await call('sam', 'GET', '/notices')).data.rows[0].seen, true)
    assert.ok((await call('boss', 'GET', '/admin/listing-review/activity?q=kiro')).data.rows.length)
    const order = (
      await call('anna', 'POST', '/orders', { lines: [{ ...line, variantId: p.variants[0].id, qty: 2 }], mode: 'escrow', checkNote: 'Check both' })
    ).data.order
    assert.equal(order.items[0].deliveryNote, null)
    const paid = (await call('anna', 'POST', '/orders/' + order.code + '/pay-test')).data.order
    assert.equal(paid.items[0].deliveryNote, 'one\nline two\n\ntwo')
    assert.ok(paid.items[0].releaseAt)
    assert.equal((await call('anna', 'POST', '/orders/' + order.code + '/pay-test')).status, 409)
    assert.equal((await call('anna', 'POST', '/orders/items/' + paid.items[0].id + '/confirm')).status, 200)
    const updated = (await call('sam', 'PUT', path, { ...offer, variants: [{ ...offer.variants[0], id: p.variants[0].id, entries: ['three'] }] })).data
      .product
    assert.equal(updated.status, 'active')
    assert.equal(updated.variants[0].stock, 1)
    assert.equal((await call('sam', 'DELETE', path)).status, 200)
    assert.equal((await status('active')).status, 404)
    const again = (await call('sam', 'POST', '/seller/products', { ...listing, title: 'Kiro' })).data.product
    assert.equal(again.reviewState, 'new')
    const other = await call('sam', 'POST', '/seller/products/' + again.id + '/status', { status: 'active' })
    assert.equal(other.data.product.reviewState, 'pending')
    // A submission can be taken back. It is a draft again, and an admin can't publish it any more.
    const back = (await call('sam', 'POST', '/seller/products/' + again.id + '/status', { status: 'draft' })).data.product
    assert.deepEqual([back.status, back.reviewState], ['draft', 'new'])
    const [taken] = await db.select().from(s.products).where(eq(s.products.id, again.id))
    assert.equal((await call('boss', 'POST', '/admin/listing-review/' + again.id, { approve: true, version: taken.reviewVersion, message: '' })).status, 409)
    assert.equal((await call('sam', 'POST', '/seller/products/' + again.id + '/status', { status: 'active' })).data.product.reviewState, 'pending')
    assert.equal(
      (await call('boss', 'POST', '/admin/listing-review/' + again.id, { approve: false, version: taken.reviewVersion + 1 })).status,
      200,
    )
    // Declined without a reason. Opening it again puts the listing back in line; a new submission gets a new ticket.
    const declined = await ticket(again.id)
    assert.deepEqual([declined.status, declined.outcome, declined.closeReason], ['closed', 'declined', ''])
    assert.equal((await call('boss', 'POST', '/admin/support/' + declined.id + '/status', { status: 'open' })).data.thread.status, 'pending')
    const waiting = (await call('boss', 'GET', '/admin/listing-review/item/' + again.id)).data.listing
    assert.equal(waiting.review_state, 'pending')
    assert.equal((await call('boss', 'POST', '/admin/listing-review/' + again.id, { approve: false, version: waiting.review_version, message: 'Clarify the region' })).status, 200)
    assert.equal((await call('sam', 'GET', '/seller/products/' + again.id)).data.product.reviewNote, 'Clarify the region')
    await call('sam', 'POST', '/seller/products/' + again.id + '/status', { status: 'active' })
    const next = await ticket(again.id)
    assert.notEqual(next.id, declined.id)
    assert.equal((await call('boss', 'GET', '/admin/support/' + next.id)).data.thread.previousId, declined.id)
    assert.equal((await call('boss', 'POST', '/admin/support/' + declined.id + '/status', { status: 'open' })).status, 409)
    const last = (await call('boss', 'GET', '/admin/listing-review/item/' + again.id)).data.listing
    assert.equal((await call('boss', 'POST', '/admin/listing-review/' + again.id, { approve: false, version: last.review_version })).status, 200)
    assert.equal((await call('sam', 'GET', '/seller/products/' + again.id)).data.product.reviewState, 'changes')
    assert.equal((await call('sam', 'DELETE', '/seller/products/' + again.id)).status, 200)
  })

  await t.test('the time a seller takes is picked, not written, and may be left out', async () => {
    const add = async (title: string, eta?: string) => (await call('sam', 'POST', '/seller/products', { ...listing, title, eta, region: 'Works worldwide, except China and Iran. '.repeat(6) })).data.product
    for (const [i, [sent, kept]] of [['2 hours', '2 hours'], ['within 1 hour', '1 hour'], ['1–3 days', '3 days'], ['900 days', '30 days'], ['whenever I like', ''], [undefined, '']].entries()) {
      const p = await add('Timed ' + i, sent)
      assert.equal(p.eta, kept)
      assert.ok(p.region.length > 200)
      assert.equal((await call('sam', 'DELETE', '/seller/products/' + p.id)).status, 200)
    }
  })

  await t.test('the delivery method can change, and stock never promises a unit that is not there', async () => {
    const { region: _, ...plain } = listing as any
    const p = (await call('sam', 'POST', '/seller/products', { ...plain, title: 'Switch', variants: [{ ...listing.variants[0], stock: 10 }] })).data.product
    assert.equal(p.region, '') // nothing is filled in for the seller
    const id = p.variants[0].id
    const path = '/seller/products/' + p.id
    await db.update(s.products).set({ status: 'active', reviewState: 'approved', description: 'x' }).where(eq(s.products.id, p.id))
    const now = async () => (await call('sam', 'GET', path)).data.product
    const save = (delivery: string, entries: string[] = [], more = {}) =>
      call('sam', 'PUT', path, { ...plain, title: 'Switch', description: 'x', delivery, variants: [{ ...listing.variants[0], id, stock: 10, stockWas: 10, entries, ...more }] })
    const order = async (qty: number) => (await call('anna', 'POST', '/orders', { lines: [{ variantId: id, qty }], mode: 'escrow', checkNote: '' })).data.order
    const pay = async (o: any) => (await call('anna', 'POST', '/orders/' + o.code + '/pay-test')).data.order.items[0]

    // One of the ten is in an unpaid order when the seller changes to saved units: three saved, one of them spoken for.
    const waiting = await order(1)
    const instant = await save('instant', ['s-one', 's-two', 's-three'])
    assert.equal(instant.status, 200, JSON.stringify(instant.data))
    assert.deepEqual([instant.data.product.delivery, instant.data.product.status, instant.data.product.variants[0].stock], ['instant', 'active', 2])
    const first = await pay(waiting)
    assert.equal(first.deliveryNote, 's-one')
    assert.equal((await now()).variants[0].stock, 2)
    // An unpaid order gives back what it held, and no more.
    const dropped = await order(2)
    assert.equal((await now()).variants[0].stock, 0)
    assert.equal((await call('anna', 'POST', '/orders/' + dropped.code + '/cancel')).status, 200)
    assert.equal((await now()).variants[0].stock, 2)

    // Back to sending it by hand: the saved units stay, but go to nobody by themselves.
    const manual = await save('manual', [], { stock: 5, stockWas: 2 })
    assert.deepEqual([manual.data.product.delivery, manual.data.product.variants[0].stock], ['manual', 5])
    const byHand = await pay(await order(1))
    assert.deepEqual([byHand.status, byHand.deliveryNote], ['to_deliver', null])
    await deliver(byHand.id)
    for (const item of [first, byHand]) assert.equal((await call('anna', 'POST', `/orders/items/${item.id}/confirm`)).status, 200)
    // An option with saved units can't be removed, whichever way it is sent now.
    assert.equal((await call('sam', 'PUT', path, { ...plain, title: 'Switch', description: 'x', delivery: 'manual', variants: [{ ...listing.variants[0], label: 'Other' }] })).status, 409)
    // And once more: the two still saved count, not the four left of the typed number.
    assert.equal((await save('instant')).data.product.variants[0].stock, 2)
    assert.equal((await call('sam', 'DELETE', path)).status, 200)
  })

  await t.test('a listing needs a category that exists', async () => {
    assert.equal((await call('sam', 'POST', '/seller/products', { ...listing, category: '' })).status, 422)
    assert.equal((await call('sam', 'POST', '/seller/products', { ...listing, category: 'made-up' })).status, 422)
    await db.update(s.products).set({ category: 'gone', status: 'draft' }).where(eq(s.products.id, product.id))
    assert.equal((await call('sam', 'POST', `/seller/products/${product.id}/status`, { status: 'active' })).status, 422)
    await db.update(s.products).set({ category: 'keys', status: 'active' }).where(eq(s.products.id, product.id))
  })

  await t.test('fees are split equally and the mode must be chosen', async () => {
    assert.equal((await call('boss', 'PUT', '/admin/fees', { marketPct: 2, escrowPct: 5, releaseHours: 72 })).status, 200)
    assert.equal((await call('sam', 'PUT', '/admin/fees', { marketPct: 0, escrowPct: 0, releaseHours: 72 })).status, 401)
    assert.equal((await call('anna', 'POST', '/orders', { lines: [line] })).status, 422)
    const direct = await buy('direct')
    assert.deepEqual([direct.subtotal, direct.fees, direct.escrowFees, direct.total, direct.items[0].escrow], [1000, 10, 0, 1010, null])
    await deliver(direct.items[0].id)
    const row = (await call('sam', 'GET', '/seller/orders')).data.items.find((i: any) => i.id === direct.items[0].id)
    assert.deepEqual([row.fee, row.payout], [10, 990])
  })

  await t.test('escrow holds, releases on confirm, and only for the buyer', async () => {
    const o = await buy('escrow', 'Check the region')
    const id = o.items[0].id
    assert.deepEqual([o.total, o.items[0].escrow, o.checkNote], [1035, 'held', 'Check the region'])
    assert.equal((await call('anna', 'POST', `/orders/items/${id}/confirm`)).status, 409)
    await deliver(id)
    assert.equal((await call('sam', 'POST', `/orders/items/${id}/confirm`)).status, 404)
    const done = await call('anna', 'POST', `/orders/items/${id}/confirm`)
    assert.equal(done.data.order.items[0].escrow, 'released')
    assert.equal((await call('boss', 'POST', `/admin/escrow/${id}/settle`, { decision: 'refund', note: 'too late now' })).status, 409)
  })

  await t.test('held money releases by itself only after its time', async () => {
    const id = (await buy('escrow')).items[0].id
    await deliver(id)
    await releaseDue()
    const state = async () => (await db.select().from(s.orderItems).where(eq(s.orderItems.id, id)))[0].escrow
    assert.equal(await state(), 'held')
    await db
      .update(s.orderItems)
      .set({ releaseAt: new Date(Date.now() - 1000) })
      .where(eq(s.orderItems.id, id))
    await releaseDue()
    assert.equal(await state(), 'released')
  })

  await t.test('a dispute stops the clock and an admin decides; an undelivered refund restocks', async () => {
    const o = await buy('escrow')
    const id = o.items[0].id
    const stock = async () => (await db.select().from(s.variants).where(eq(s.variants.id, line.variantId)))[0].stock
    const before = await stock()
    assert.equal((await call('anna', 'POST', `/orders/items/${id}/dispute`, { reason: 'short' })).status, 422)
    const d = await call('anna', 'POST', `/orders/items/${id}/dispute`, { reason: 'The seller never answered my messages.' })
    assert.equal(d.data.order.items[0].escrow, 'disputed')
    await releaseDue()
    assert.equal((await call('boss', 'GET', '/admin/live')).data.escrow_disputes, 1)
    assert.equal((await call('boss', 'GET', '/admin/escrow')).data.rows[0].id, id)
    assert.equal((await call('boss', 'POST', `/admin/escrow/${id}/settle`, { decision: 'refund', note: 'Not delivered in time.' })).status, 200)
    const after = (await call('anna', 'GET', `/orders/${o.code}`)).data.order.items[0]
    assert.deepEqual([after.escrow, after.status, after.settleNote], ['refunded', 'cancelled', 'Not delivered in time.'])
    assert.equal(await stock(), before + 1)
  })

  const ask = {
    name: 'Vinyl',
    reason: 'Collectors keep asking me for digital vinyl rips and sleeves.',
    sells: 'Sleeve art packs and licensed audio files.',
    process: 'Bought from labels, delivered as a download link.',
  }
  await t.test('category requests: described, approved for everyone, or declined with a reason', async () => {
    assert.equal((await call('sam', 'POST', '/seller/category-requests', { ...ask, reason: 'please' })).status, 422)
    assert.equal((await call('sam', 'POST', '/seller/category-requests', { ...ask, name: 'keys' })).status, 409)
    const sent = await call('sam', 'POST', '/seller/category-requests', ask)
    assert.equal(sent.status, 201)
    assert.equal((await call('sam', 'POST', '/seller/category-requests', ask)).status, 409)
    const id = sent.data.requests[0].id
    assert.equal((await call('sam', 'POST', `/admin/category-requests/${id}/approve`, { name: 'Vinyl' })).status, 401)

    const { threadId } = sent.data.requests[0]
    assert.equal((await call('boss', 'POST', '/admin/support/' + threadId, { body: 'Do you hold the licences?' })).status, 201)
    const seen = await call('sam', 'GET', `/support/chat?thread=${threadId}`)
    assert.deepEqual([seen.data.thread.kind, seen.data.thread.agentName, seen.data.messages.length], ['category', undefined, 2])
    assert.ok(seen.data.messages[0].body.includes(ask.sells))
    assert.ok(seen.data.messages[1].author)
    assert.equal((await call('boss', 'POST', `/admin/category-requests/${id}/mail`, { subject: 'Hi', text: 'Hi' })).status, 503)

    assert.equal((await call('boss', 'POST', `/admin/category-requests/${id}/approve`, { name: 'Vinyl', icon: 'creative', tint: '#aa7755' })).status, 200)
    assert.equal((await call('sam', 'GET', `/support/chat?thread=${threadId}`)).data.thread.outcome, 'approved')
    assert.equal((await call('sam', 'POST', '/seller/products', { ...listing, category: 'vinyl' })).status, 201)
    const second = await call('sam', 'POST', '/seller/category-requests', { ...ask, name: 'Other' })
    const other = second.data.requests.find((r: any) => r.name === 'Other').id
    const thread = second.data.requests.find((r: any) => r.id === other).threadId
    assert.equal((await call('boss', 'POST', `/admin/category-requests/${other}/decline`, { note: '' })).status, 200)
    assert.equal((await call('boss', 'POST', `/admin/support/${thread}/status`, { status: 'open' })).data.thread.status, 'pending')
    assert.equal((await call('boss', 'GET', '/admin/category-requests/' + other)).data.request.status, 'pending')
    assert.equal((await call('boss', 'POST', `/admin/category-requests/${other}/decline`, { note: 'Use Vinyl for this.' })).status, 200)
    const list = (await call('sam', 'GET', '/seller/category-requests')).data.requests
    assert.equal(list.find((r: any) => r.id === other).note, 'Use Vinyl for this.')
  })

  await t.test('every support chat gets its own agent name', async () => {
    const open = (subject: string) =>
      call('anna', 'POST', '/support/chat/request', {
        subject,
        reason: 'Something went wrong here.',
        contactEmail: 'anna@example.test',
        phone: '+911234567890',
      })
    const a = (await open('First')).data.thread.id
    const b = (await open('Second')).data.thread.id
    const name = async (id: string) => (await call('boss', 'GET', `/admin/support/${id}`)).data.thread.agentName
    assert.notEqual(await name(a), await name(b))
    await call('boss', 'POST', `/admin/support/${a}/agent`, { name: 'Custom Name' })
    await call('boss', 'POST', `/admin/support/${a}`, { body: 'Hello' })
    await call('boss', 'POST', `/admin/support/${a}/agent`, {})
    const messages = (await call('anna', 'GET', `/support/chat?thread=${a}`)).data.messages
    assert.equal(messages.at(-1).author, 'Custom Name')
    assert.notEqual(await name(a), 'Custom Name')
    const set = await call('boss', 'PUT', '/admin/support/settings', {
      mode: 'manual',
      online: true,
      from: '08:00',
      to: '21:00',
      repliesFrom: '08:30',
      showHours: false,
    })
    assert.equal(set.status, 200)
    assert.deepEqual((await call('anna', 'GET', '/support/status')).data, { online: true, showHours: false, hours: null })
  })

  await t.test('deleting stores and accounts protects unfinished orders and keeps receipts', async () => {
    const o = await buy('escrow')
    assert.equal((await call('sam', 'DELETE', `/seller/store/${store.id}`, { confirm: 'wrong' })).status, 422)
    assert.equal((await call('anna', 'DELETE', `/seller/store/${store.id}`, { confirm: 'samstore' })).status, 404)
    assert.equal((await call('sam', 'DELETE', `/seller/store/${store.id}`, { confirm: 'samstore' })).status, 409)
    assert.equal((await call('anna', 'DELETE', '/profile', { password: 'test-only-pass' })).status, 409)
    assert.equal((await call('sam', 'DELETE', '/profile', { password: 'test-only-pass' })).status, 409)
    await deliver(o.items[0].id)
    await call('anna', 'POST', `/orders/items/${o.items[0].id}/confirm`)
    assert.equal((await call('sam', 'DELETE', `/seller/store/${store.id}`, { confirm: '@samstore' })).status, 200)
    assert.equal((await call('anna', 'GET', `/orders/${o.code}`)).data.order.items[0].store, 'Sam')
    assert.equal((await call('boss', 'GET', '/admin/stores')).data.stores.length, 0)

    assert.equal((await call('anna', 'DELETE', '/profile', { password: 'nope' })).status, 403)
    assert.equal((await call('boss', 'DELETE', '/profile', { password: 'test-only-pass' })).status, 409)
    assert.equal((await call('newbie', 'DELETE', '/profile', { password: 'test-only-pass' })).status, 200)
    assert.equal((await db.select().from(s.users).where(eq(s.users.id, user.newbie.id))).length, 0)
    assert.equal((await call('anna', 'DELETE', '/profile', { password: 'test-only-pass' })).status, 200)
    const [gone] = await db.select().from(s.users).where(eq(s.users.id, user.anna.id))
    assert.equal(gone.name, 'Deleted user')
    assert.ok(gone.deletedAt)
    const { logins, loginSchema: l } = await import('../db/client.js')
    assert.deepEqual(
      (await logins.select({ id: l.accounts.id }).from(l.accounts)).filter((a) => [user.anna.id, user.newbie.id].includes(a.id)),
      [],
    ) // no login stays behind
  })
})
