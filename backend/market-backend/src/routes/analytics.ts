import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import { sql } from 'drizzle-orm'
import { db, schema } from '../db/client.js'
import { env } from '../env.js'
import { limit } from '../lib/auth.js'
import type { AppEnv } from '../lib/http.js'

/**
 * The storefront calls this when a page opens. A random cookie id marks one browser;
 * we keep one row per browser per hour, so "visitors" never double counts a refresh.
 */
export const analytics = new Hono<AppEnv>().post('/visit', async (c) => {
  let visitor = getCookie(c, 'im_vid')
  if (!visitor || !/^[\w-]{20,64}$/.test(visitor)) {
    visitor = randomUUID()
    setCookie(c, 'im_vid', visitor, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: env.production,
      path: '/',
      maxAge: 365 * 86_400,
    })
  }
  limit(`visit:${visitor}`, 120, 3_600_000)
  await db
    .insert(schema.visits)
    .values({ visitor, hour: sql`date_trunc('hour', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'` as unknown as Date })
    .onConflictDoNothing()
  return c.body(null, 204)
})
