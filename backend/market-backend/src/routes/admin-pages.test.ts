import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Hono } from 'hono'
import type { AppEnv } from '../lib/http.js'

/** Opens every admin page once. Run it on a real Postgres server too: that driver is stricter than PGlite. */
test('every admin page opens', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'imaginary-pages-'))
  Object.assign(process.env, { NODE_ENV: 'test', DATABASE_URL: '', PGLITE_DIR: dir, UPLOAD_DIR: join(dir, 'up'), SMTP_HOST: '', IMAP_HOST: '', CLOUDINARY_URL: '' })
  t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('no network in tests')
  })
  const { db, schema: s, closeDb } = await import('../db/client.js')
  t.after(async () => {
    await closeDb()
    await rm(dir, { recursive: true, force: true })
  })
  const { toUser } = await import('../lib/auth.js')
  const { admin } = await import('./admin.js')
  const now = new Date()
  const old = new Date(now.getTime() - 30 * 86_400_000)
  const [boss, buyer] = await db
    .insert(s.users)
    .values([
      { username: 'boss', name: 'Boss', email: 'boss@example.test', passwordHash: 'x', role: 'admin' as const, emailVerifiedAt: now },
      { username: 'buyer', name: 'Buyer', email: 'buyer@example.test', passwordHash: 'x', emailVerifiedAt: now, createdAt: old },
    ])
    .returning()
  await db.insert(s.orders).values([
    { code: 'IM-NEW', buyerId: buyer.id, total: 500, currency: 'INR', mode: 'direct', status: 'paid', paidAt: now },
    { code: 'IM-OLD', buyerId: buyer.id, total: 900, currency: 'INR', mode: 'direct', status: 'paid', paidAt: old },
  ])
  const site = new Hono<AppEnv>()
  site.use('*', async (c, next) => {
    c.set('user', toUser(boss))
    c.set('admin', toUser(boss))
    await next()
  })
  site.route('/admin', admin)
  const open = async (path: string) => {
    const res = await site.request('/admin' + path)
    return { status: res.status, data: res.status === 200 ? ((await res.json()) as any) : null }
  }

  const range = (days: number, bucket: string) => `/series?from=${new Date(now.getTime() - days * 86_400_000).toISOString()}&to=${new Date(now.getTime() + 60_000).toISOString()}&bucket=${bucket}`
  const pages = ['/me', '/fees', '/layout', '/insights', '/live', '/reviews', '/feedback', '/exchange-rates', '/overview', '/users', '/stores', '/products', '/orders', '/categories', '/photos', '/payments', '/payments/wallet', '/mail', '/escrow', '/mod/groups', '/mod/users/buyer', range(1, 'hour'), range(7, 'day'), range(0.1, '5m')]
  const broken: string[] = []
  await Promise.all(pages.map(async (p) => {
    const { status } = await open(p)
    if (status !== 200) broken.push(`${p.split('?')[0]} ${status}`)
  }))
  assert.deepEqual(broken, [])

  // and what a date decides is right, not only the page
  const { orders, users, setup } = (await open('/overview')).data
  assert.deepEqual([orders.revenue, orders.revenueWeek, users.n, users.newThisWeek], [1400, 500, 2, 1])
  assert.ok(setup.some((x: { id: string; must: boolean }) => x.id === 'pay-wallet' && x.must))
  const week = (await open(range(7, 'day'))).data
  assert.ok(JSON.stringify(week).includes('500') && !JSON.stringify(week).includes('900'))
})
