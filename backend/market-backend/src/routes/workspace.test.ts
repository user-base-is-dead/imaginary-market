import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { Hono } from 'hono'
import { eq } from 'drizzle-orm'
import type { AppEnv } from '../lib/http.js'

test('mail reply headers, bulk actions, retention and independent layout presets', async (t) => {
  // Loopback only. No credentials, outside recipients or developer data are used.
  const received: string[] = []
  const server = createServer((socket) => {
    socket.setEncoding('utf8')
    socket.write('220 localhost ESMTP\r\n')
    let buf = ''
    let letter: string[] | null = null
    socket.on('data', (chunk) => {
      buf += chunk
      while (buf.includes('\r\n')) {
        const i = buf.indexOf('\r\n')
        const line = buf.slice(0, i)
        buf = buf.slice(i + 2)
        if (letter) {
          if (line !== '.') {
            letter.push(line)
            continue
          }
          received.push(letter.join('\n'))
          letter = null
        } else if (line.startsWith('EHLO')) {
          socket.write('250-localhost\r\n250 AUTH PLAIN\r\n')
          continue
        } else if (line.startsWith('AUTH PLAIN')) {
          socket.write('235 ok\r\n')
          continue
        } else if (line === 'DATA') {
          letter = []
          socket.write('354 send\r\n')
          continue
        } else if (line === 'QUIT') {
          socket.end('221 bye\r\n')
          return
        }
        socket.write('250 ok\r\n')
      }
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.close()
  })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const dir = await mkdtemp(join(tmpdir(), 'im-desk-'))
  Object.assign(process.env, {
    NODE_ENV: 'test',
    PGLITE_DIR: dir,
    DATABASE_URL: '',
    IMAP_HOST: '',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String(address.port),
    SMTP_USER: 'desk@example.test',
    MAIL_FROM: 'desk@example.test',
    SMTP_PASS: 'local-test',
  })
  const { db, schema, closeDb } = await import('../db/client.js')
  t.after(async () => {
    await closeDb()
    await rm(dir, { recursive: true, force: true })
  })
  const { workspace, purgeTrash } = await import('./workspace.js')
  const { toUser } = await import('../lib/auth.js')
  const [staff] = await db
    .insert(schema.users)
    .values({ email: 'admin@example.test', username: 'admin', name: 'Admin', role: 'admin', passwordHash: 'unused' })
    .returning()
  const app = new Hono<AppEnv>()
  app.use('*', async (c, next) => {
    c.set('admin', toUser(staff))
    await next()
  })
  app.route('/', workspace)
  const post = (path: string, data: unknown) => app.request('/mail/' + path, { method: 'POST', body: JSON.stringify(data) })
  const [m] = await db
    .insert(schema.mailbox)
    .values({
      sender: 'buyer@example.test',
      recipient: 'desk@example.test',
      subject: 'Question',
      messageId: '<question@example.test>',
      body: 'Help',
      createdAt: new Date(Date.now() - 3600000 * 48),
    })
    .returning()
  const draft = { subject: 'Re: Question', text: 'Checking your order', to: m.sender, reply: m.id }
  assert.equal((await post('send', { ...draft, to: 'other@example.test' })).status, 422)
  assert.equal((await post('send', draft)).status, 200)
  assert.equal((await post('send', { to: m.sender, subject: 'Hello', text: 'New message' })).status, 200)
  assert.equal(received.length, 2)
  assert.match(received[0], /In-Reply-To: <question@example.test>/i)
  assert.match(received[1], /New message/)
  for (const action of ['read', 'unread', 'archive', 'trash', 'restore']) {
    assert.equal((await post('bulk', { ids: [m.id], action })).status, 200)
    const [record] = await db.select().from(schema.mailbox).where(eq(schema.mailbox.id, m.id))
    if (action === 'trash' || action === 'restore') assert.equal(Boolean(record.deleted), action === 'trash')
    if (action === 'read' || action === 'unread') assert.equal(record.seen, action === 'read')
    if (action === 'archive') assert.ok(record.archived)
  }
  await purgeTrash()
  assert.equal((await db.select().from(schema.mailbox)).length, 3)
  assert.equal((await post('auto-sync', { enabled: true })).status, 503)
  assert.equal((await post('policy', { hours: 24 })).status, 200)
  const kept = await db.select().from(schema.mailbox)
  assert.equal(kept.length, 2)
  assert.ok(kept.every((r) => r.sent))
  const { DEFAULT_LAYOUT, layoutSchema, saveLayout, getLayout } = await import('../lib/layout.js')
  const preset = { ...DEFAULT_LAYOUT, devices: { desktop: { height: 400 }, tablet: { height: 320 }, mobile: { height: 210 } } }
  await saveLayout(layoutSchema.parse(preset))
  assert.deepEqual(await getLayout(), preset)
  assert.equal(layoutSchema.safeParse({ ...preset, devices: { mobile: { height: 0 } } }).success, false)
})
