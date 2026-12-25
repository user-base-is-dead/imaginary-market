import { and, eq, ne, notInArray } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { db, schema } from '../db/client.js'
import { currentSession, endSession, hashPassword, limit, refuseWeak, requireUser, verifyPassword } from '../lib/auth.js'
import { clientIp, clientZone, countryOfZone, placeOf } from '../lib/geo.js'
import { body, fail, type AppEnv } from '../lib/http.js'
import { adminHere, endSessions, sessionByPublicId, signInsOf, tell } from '../lib/sign-ins.js'

const { sessions: S, users: U } = schema

export const security = new Hono<AppEnv>()
  /** The visitor's country, for a phone number's code. A VPN's country says little, so the clock wins over it. */
  .get('/where', async (c) => {
    c.header('Cache-Control', 'private, no-store')
    const zone = clientZone(c)
    const place = await placeOf(clientIp(c), zone)
    return c.json({ country: (place.vpn && countryOfZone(zone)) || place.country || countryOfZone(zone) })
  })

  /** Where this account is signed in, and where it was before. */
  .get('/security', async (c) => {
    c.header('Cache-Control', 'private, no-store')
    return c.json(await signInsOf(c, requireUser(c).id, currentSession(c)))
  })

  /** Sign out one device, all the others, or every one with this one too. */
  .post('/security/sign-out', async (c) => {
    const user = requireUser(c)
    limit('sign-out:' + user.id, 60, 15 * 60_000)
    const input = await body(c, z.union([z.object({ session: z.string().max(40) }), z.object({ scope: z.enum(['others', 'all']) })]))
    if ('session' in input) {
      const id = await sessionByPublicId(user.id, input.session)
      if (!id) fail(404, 'That device is already signed out')
      if (id === currentSession(c)) await endSession(c, 'shop')
      else await endSessions(and(eq(S.id, id), eq(S.userId, user.id)))
    } else {
      await endSessions(and(eq(S.userId, user.id), input.scope === 'others' ? notInArray(S.id, [currentSession(c), ...(await adminHere(c, user.id))]) : undefined))
      if (input.scope === 'all') {
        await endSession(c, 'shop')
        if (user.role === 'admin') await endSession(c, 'admin')
      }
    }
    return c.json({ ok: true })
  })

  /** A new password signs every other device out, so whoever knew the old one is gone. */
  .post('/security/password', async (c) => {
    const user = requireUser(c)
    limit('password:' + user.id, 8, 15 * 60_000)
    const input = await body(
      c,
      z.object({
        current: z.string().min(1, 'Enter your password').max(200),
        next: z.string().min(8, 'Password must be at least 8 characters').max(200, 'Password is too long'),
      }),
    )
    const [row] = await db.select({ hash: U.passwordHash }).from(U).where(eq(U.id, user.id))
    if (!row || !(await verifyPassword(input.current, row.hash))) fail(403, 'That password is wrong')
    if (input.current === input.next) fail(422, 'Pick a password different from the old one')
    refuseWeak(input.next, user)
    await db.update(U).set({ passwordHash: await hashPassword(input.next) }).where(eq(U.id, user.id))
    await endSessions(and(eq(S.userId, user.id), ne(S.id, currentSession(c))))
    await tell(user.id, { title: 'Your password was changed', intro: 'The password of your account was just changed, and every other device was signed out.' })
    return c.json({ ok: true })
  })
