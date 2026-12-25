import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Hono } from 'hono'
import { eq } from 'drizzle-orm'
import type { AppEnv } from '../lib/http.js'

// Run via node --import tsx --test src/routes/live-support.test.ts. The module
// opening the DB must be imported only after the isolated directory is set.
test('support chats belong to one shopper, open on the first reply, and only staff can reopen them', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'imaginary-support-'))
  Object.assign(process.env, { NODE_ENV: 'test', DATABASE_URL: '', PGLITE_DIR: dir })
  const { db, schema, closeDb } = await import('../db/client.js')
  t.after(async () => {
    await closeDb()
    await rm(dir, { recursive: true, force: true })
  })
  const { supportChat, adminSupport, expireSupport } = await import('./live-support.js')
  const { toUser } = await import('../lib/auth.js')
  const [buyer, other, staff] = await db
    .insert(schema.users)
    .values(
      ['buyer', 'other', 'admin'].map((name) => ({
        username: name,
        name,
        email: name + '@example.test',
        passwordHash: 'test',
        role: name === 'admin' ? ('admin' as const) : ('buyer' as const),
      })),
    )
    .returning()
  const site = new Hono<AppEnv>()
  site.use('*', async (c, next) => {
    c.set('user', toUser(c.req.header('other') ? other : buyer))
    c.set('admin', toUser(staff))
    await next()
  })
  site.route('/', supportChat)
  site.route('/staff', adminSupport)
  const post = (path: string, data: unknown, other = false) =>
    site.request(path, { method: 'POST', headers: other ? { other: 'yes' } : {}, body: JSON.stringify(data) })
  const request = {
    subject: 'Help with an order',
    reason: 'Where can I see my order?',
    phone: '+91 91000 00000',
    contactEmail: 'guest@example.test',
  }
  const create = '/support/chat/request'
  const chat = '/support/chat'
  assert.equal((await post(create, { ...request, phone: '12345' })).status, 422)
  const res = await post(create, request)
  assert.equal(res.status, 201)
  const { thread } = (await res.json()) as { thread: { id: string; status: string } }
  assert.equal(thread.status, 'pending')
  const path = '/staff/' + thread.id
  const message = { body: 'Hello', threadId: thread.id }
  // A waiting chat already takes messages; the first staff reply opens it.
  assert.equal((await post(chat, message)).status, 201)
  assert.equal((await post(path, message)).status, 201)
  assert.equal((await post(path + '/status', { status: 'open' })).status, 409)
  assert.equal((await post(chat, message, true)).status, 409)
  assert.equal((await post(chat, message)).status, 201)
  assert.equal((await post(path, message)).status, 201)
  assert.equal((await post(path + '/status', { status: 'closed' })).status, 200)
  assert.equal((await post(chat, message)).status, 409)
  // Support can reopen a closed chat.
  assert.equal((await post(path + '/status', { status: 'open' })).status, 200)
  assert.equal((await post(path + '/status', { status: 'closed' })).status, 200)
  const followup = { ...request, previousId: thread.id }
  assert.equal((await post(create, followup, true)).status, 422)
  const second = (await (await post(create, { ...followup, previousId: thread.id.slice(0, 8).toUpperCase() })).json()) as {
    thread: { id: string; previousId: string }
  }
  assert.equal(second.thread.previousId, thread.id)
  assert.notEqual(second.thread.id, thread.id)
  assert.equal((await post('/staff/' + second.thread.id + '/status', { status: 'closed', reason: 'Resolved' })).status, 200)
  const latest = (await (await site.request(chat)).json()) as { thread: { closeReason: string }; messages: unknown[] }
  assert.equal(latest.thread.closeReason, 'Resolved')
  assert.equal(latest.messages.length, 1)
  const third = (await (await post(create, request)).json()) as { thread: { id: string } }
  const threads = schema.supportThreads
  await db
    .update(threads)
    .set({ lastAt: new Date(Date.now() - 8 * 86400000) })
    .where(eq(threads.id, third.thread.id))
  await expireSupport()
  const [expired] = await db.select().from(threads).where(eq(threads.id, third.thread.id))
  assert.equal(expired.status, 'closed')
})
