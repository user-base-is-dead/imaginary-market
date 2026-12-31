import { timingSafeEqual } from 'node:crypto'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { env } from '../env.js'
import { chatSession, limit } from '../lib/auth.js'
import { handleTaken } from '../lib/handles.js'
import { fail, type AppEnv } from '../lib/http.js'
import { saveRoomPhoto } from '../lib/photos.js'
import { MAX_IMAGE, roomForUpload, tooBig } from '../lib/uploads.js'
import { getText, setText } from '../lib/shared-cache.js'
import { RESERVED } from '../lib/username.js'

/*
 * What the chat server asks this one: who is behind a cookie, whether a username is free, and to keep a picture. The web
 * server never passes these addresses on, and without the key they don't exist.
 */
const key = Buffer.from(env.chatServer.key)

/** Wallet transactions made elsewhere are read from the blockchains. They are kept for a week, and never in the database. */
const WEEK = 7 * 24 * 60 * 60
const MOST_HISTORY = 4 * 1024 * 1024
const walletKey = (id: string) => {
  if (!/^\d{1,19}$/.test(id)) fail(404, 'Not found')
  return 'outside:' + id
}

export const internal = new Hono<AppEnv>()
  .use('*', async (c, next) => {
    const given = Buffer.from(c.req.header('x-internal-key') ?? '')
    if (!key.length || given.length !== key.length || !timingSafeEqual(given, key)) return c.json({ error: 'Not found' }, 404)
    await next()
  })

  /** The visitor's own cookies and address come along, so the same rules and the same list of devices count as in the shop. */
  .get('/session', async (c) => {
    const who = await chatSession(c)
    if (!who) return c.json({ error: 'Sign in to continue' }, 401)
    return c.json({ userId: String(who.uid), deviceId: String(who.deviceId), muted: who.muted })
  })

  /** Public groups and channels share one set of names with people and stores. */
  .get('/username', async (c) => {
    const name = (c.req.query('name') ?? '').toLowerCase()
    return c.json({ free: name !== '' && !RESERVED.has(name) && !(await handleTaken(name)) })
  })

  .get('/outside/:wallet', async (c) => c.body((await getText(walletKey(c.req.param('wallet')))) ?? 'null', 200, { 'content-type': 'application/json' }))
  .put('/outside/:wallet', bodyLimit({ maxSize: MOST_HISTORY }), async (c) => {
    await setText(walletKey(c.req.param('wallet')), JSON.stringify(await c.req.json()), WEEK)
    return c.json({ ok: true })
  })

  .post('/photo', bodyLimit({ maxSize: MAX_IMAGE, onError: tooBig }), roomForUpload, async (c) => {
    const uid = Number(c.req.query('user'))
    if (!Number.isSafeInteger(uid)) fail(400, 'Unknown user')
    limit('room-photo:' + uid, 60, 60 * 60_000)
    return c.json(await saveRoomPhoto(Buffer.from(await c.req.arrayBuffer()), uid))
  })
