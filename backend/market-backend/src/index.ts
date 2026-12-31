import { purgeTrash, syncMailbox } from './routes/workspace.js'
import { mkdirSync } from 'node:fs'
import { relative } from 'node:path'
import { createAdaptorServer } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { secureHeaders } from 'hono/secure-headers'
import { closeDb } from './db/client.js'
import { env } from './env.js'
import { loadAdmin, loadUser, pruneSessions, stillSignedIn } from './lib/auth.js'
import { watchSignIns } from './lib/sign-ins.js'
import { watchStoreUser } from './lib/store-events.js'
import { security } from './routes/security.js'
import { pruneGuests } from './lib/guests.js'
import { pruneCodes } from './lib/email-codes.js'
import { checkMail } from './lib/mail.js'
import { streamSSE } from 'hono/streaming'
import { currentRates, feed } from './lib/rate-settings.js'
import type { AppEnv } from './lib/http.js'
import { expireUnpaid, releaseDue } from './lib/orders.js'
import { account } from './routes/account.js'
import { analytics } from './routes/analytics.js'
import { admin } from './routes/admin.js'
import { auth } from './routes/auth.js'
import { catalog } from './routes/catalog.js'
import { orders } from './routes/orders.js'
import { seller } from './routes/seller.js'
import { watchSupport } from './lib/support-live.js'
import { supportChat, expireSupport } from './routes/live-support.js'
import { internal } from './routes/internal.js'
import { getLayout } from './lib/layout.js'
import { watchChain } from './lib/usdt.js'
import { cleanPhotos } from './lib/photos.js'
import { noticeChanges, stamp, watchChanges } from './lib/changes.js'
import { closeCache, openCache, sameForAll } from './lib/shared-cache.js'

const app = new Hono<AppEnv>()

app.use(secureHeaders({ crossOriginResourcePolicy: 'same-origin' }))

/*
 * Requests that change data must come from the site itself. Browsers always
 * send Origin on these, so a page on another site can't act with a shopper's cookie.
 */
app.use('/api/*', async (c, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    const origin = c.req.header('origin')
    const fetchSite = c.req.header('sec-fetch-site')
    if (origin ? origin !== env.appOrigin : fetchSite && fetchSite !== 'same-origin') {
      return c.json({ error: 'Cross-site request refused' }, 403)
    }
  }
  await next()
})

app.use('/api/*', noticeChanges)

app.route('/internal', internal)

app.get('/api/exchange-rates/stream', loadUser, (c) => {
  const user = c.get('user')
  c.header('X-Accel-Buffering', 'no')
  return streamSSE(
    c,
    (stream) =>
      new Promise<void>((resolve) => {
        let busy = false
        const unsubscribe = feed.subscribe((data) => {
          // Skip intermediate snapshots if the previous write is still blocked.
          if (busy) return
          busy = true
          void stream.writeSSE({ data }).finally(() => {
            busy = false
          })
        })
        const unwatch = watchSupport((data) => void stream.writeSSE({ event: 'support', data }))
        // A device signed out from elsewhere hears it at once, and the list of devices stays current.
        const alone = user
          ? watchSignIns(user.id, () => {
              void stillSignedIn(c).then((ok) => stream.writeSSE({ event: 'session', data: JSON.stringify({ ok }) })).catch(() => undefined)
            })
          : () => undefined
        const unstore = user
          ? watchStoreUser(user.id, (data) => {
              void stream.writeSSE({ event: 'store', data }).catch(() => undefined)
            })
          : () => undefined
        const tell = (data: string) => void stream.writeSSE({ event: 'changed', data }).catch(() => undefined)
        tell(stamp())
        const unhear = watchChanges(tell)
        stream.onAbort(() => {
          unhear()
          unstore()
          alone()
          unwatch()
          unsubscribe()
          resolve()
        })
      }),
  )
})

app.get('/api/exchange-rates', async (c) => {
  c.header('Cache-Control', 'no-store')
  const quote = await currentRates()
  if (!quote) return c.json({ error: 'Exchange rates are temporarily unavailable' }, 503)
  if ('paused' in quote) return c.json(quote, 503)
  return c.json(quote)
})

app.use('/api/*', loadUser)
app.use('/api/admin/*', loadAdmin)

app.route('/api/auth', auth)
app.route('/api', analytics)
app.route('/api', supportChat)
app.get('/api/layout', sameForAll(), async (c) => {
  c.header('Cache-Control', 'no-store')
  return c.json({ layout: await getLayout() })
})
app.route('/api', catalog)
app.route('/api', account)
app.route('/api', security)
app.route('/api', orders)
app.route('/api/seller', seller)
app.route('/api/admin', admin)

mkdirSync(env.photoDir, { recursive: true })
app.use(
  '/uploads/*',
  serveStatic({
    root: relative(process.cwd(), env.photoDir).replaceAll('\\', '/'),
    rewriteRequestPath: (p) => p.replace(/^\/uploads/, ''),
    onFound: (_path, c) => {
      c.header('Cache-Control', 'public, max-age=31536000, immutable')
      c.header('X-Content-Type-Options', 'nosniff')
    },
  }),
)

app.notFound((c) => c.json({ error: 'Not found' }, 404))
app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse()
  console.error(err)
  return c.json({ error: 'Something went wrong on our side. Try again in a moment.' }, 500)
})

await openCache()
const server = createAdaptorServer({ fetch: app.fetch, hostname: env.host })
// Room at the door for thousands who come in the same moment; the usual 511 turns the others away.
server.listen({ host: env.host, port: env.port, backlog: 4096 }, () => {
  console.log(
    `API listening on http://localhost:${env.port} (databases: ${env.mainDatabase ? 'main and credentials' : 'in this process'})`,
  )
  // run.mjs starts the chat server next.
  process.send?.('ready')
})

let minutes = 0
const housekeeping = setInterval(() => {
  // Photos sent to Support end on the minute; the rest is looked through every ten.
  cleanPhotos(minutes++ % 10 === 0).catch((e) => console.error('cleanPhotos failed', e))
  expireSupport().catch(() => console.error('Support expiry failed'))
  syncMailbox().catch(() => console.error('Inbox sync failed'))
  purgeTrash().catch(() => console.error('Trash cleanup failed'))
  expireUnpaid().catch((e) => console.error('expireUnpaid failed', e))
  releaseDue().catch((e) => console.error('releaseDue failed', e))
  pruneSessions().catch((e) => console.error('pruneSessions failed', e))
  if (minutes % 60 === 0) pruneGuests().catch((e) => console.error('pruneGuests failed', e))
  pruneCodes().catch((e) => console.error('pruneCodes failed', e))
}, 60_000)

/** Payments and payouts on the chain. It asks nothing while nobody is paying. */
let chainDown = false
const chain = setInterval(() => {
  watchChain().then(
    () => (chainDown = false),
    (e) => {
      if (!chainDown) console.error('Watching USDT payments failed, still trying:', (e as Error).message)
      chainDown = true
    },
  )
}, 5_000)

void checkMail()

async function shutdown() {
  clearInterval(housekeeping)
  clearInterval(chain)
  server.close()
  closeCache()
  await closeDb()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
process.on('disconnect', shutdown)
