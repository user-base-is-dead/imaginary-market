import { Hono } from 'hono'
import { z } from 'zod'
import { limit, requireAdmin } from '../lib/auth.js'
import { fail, type AppEnv } from '../lib/http.js'
import { checkStorage, PHOTO_GROUPS, photoPage, removePhoto, removeUnused } from '../lib/photos.js'

/** The admin side of everything stored: /api/admin/photos */
export const adminPhotos = new Hono<AppEnv>()
  .use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    await next()
  })
  .get('/', async (c) => {
    const { show, q, offset } = z
      .object({ show: z.enum(PHOTO_GROUPS).catch('all'), q: z.string().trim().max(80).catch(''), offset: z.coerce.number().int().min(0).max(1_000_000).catch(0) })
      .parse(c.req.query())
    return c.json(await photoPage(show, q, offset))
  })
  /** Looks at what is really stored and brings the list up to date. */
  .post('/check', async (c) => {
    limit('photo-check:' + requireAdmin(c).id, 20, 3_600_000)
    try {
      await checkStorage()
    } catch (e) {
      console.error('Photo storage check failed:', (e as Error).message)
      fail(503, 'The photo storage did not answer. Try again in a moment.')
    }
    return c.json({ ok: true })
  })
  .post('/clean', async (c) => c.json(await removeUnused()))
  .delete('/:name', async (c) => {
    const name = c.req.param('name')
    if (!/^[a-f0-9]{32}$/.test(name)) fail(404, 'This photo is already gone')
    return c.json(await removePhoto(name))
  })
