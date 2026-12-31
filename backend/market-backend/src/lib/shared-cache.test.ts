import assert from 'node:assert/strict'
import { createServer, type Socket } from 'node:net'
import test from 'node:test'
import { Hono } from 'hono'
import type { AppEnv } from './http.js'

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** As much of Redis as the cache uses: enough to see that it is really asked, and what happens when it goes away. */
async function smallRedis() {
  const kept = new Map<string, string>()
  const said: string[] = []
  const open = new Set<Socket>()
  const server = createServer((socket) => {
    open.add(socket)
    socket.on('error', () => undefined)
    let rest = ''
    const words = () => {
      const head = /^\*(\d+)\r\n/.exec(rest)
      if (!head) return null
      let at = head[0].length
      const list: string[] = []
      for (let i = 0; i < Number(head[1]); i++) {
        const size = /^\$(\d+)\r\n/.exec(rest.slice(at))
        if (!size || rest.length < at + size[0].length + Number(size[1]) + 2) return null
        at += size[0].length
        list.push(rest.slice(at, at + Number(size[1])))
        at += Number(size[1]) + 2
      }
      rest = rest.slice(at)
      return list
    }
    socket.on('data', (chunk) => {
      rest += chunk.toString('latin1')
      for (let list = words(); list; list = words()) {
        const [name, key, value] = list
        said.push(list.join(' '))
        const found = kept.get(key)
        if (name === 'GET') socket.write(found === undefined ? '$-1\r\n' : `$${found.length}\r\n${found}\r\n`, 'latin1')
        else {
          if (name === 'SET') kept.set(key, value)
          socket.write('+OK\r\n')
        }
      }
    })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as { port: number }
  const stop = async () => {
    for (const socket of open) socket.destroy()
    await new Promise((done) => server.close(done))
  }
  return { port, kept, said, stop }
}

test('answers for everybody are kept', async (t) => {
  const redis = await smallRedis()
  Object.assign(process.env, { NODE_ENV: 'test', REDIS_URL: `redis://127.0.0.1:${redis.port}` })
  const cache = await import('./shared-cache.js')
  const { changed, noticeChanges, watchChanges } = await import('./changes.js')
  cache.cacheAnswers(true)
  t.after(() => cache.closeCache())

  let asked = 0
  const site = new Hono<AppEnv>()
  site.use('*', async (c, next) => {
    const as = c.req.header('as')
    c.set('user', as ? ({ id: as } as never) : null)
    await next()
  })
  site.use('/api/*', noticeChanges)
  site.get('/api/list', cache.sameForAll((c) => !c.get('user')), async (c) => {
    asked++
    await sleep(10)
    const q = c.req.query('q') ?? ''
    return q === 'none' ? c.json({ error: 'No' }, 404) : c.json({ asked, q, as: c.get('user')?.id ?? null, text: 'कीमत ₹5' })
  })
  site.post('/api/things', (c) => c.json({ ok: true }))
  site.post('/api/refused', (c) => c.json({ error: 'No' }, 400))
  site.post('/api/wishlist/1', (c) => c.json({ ok: true }))
  const get = async (path: string, as = '') => {
    const res = await site.request(path, { headers: as ? { as } : {} })
    return { status: res.status, type: res.headers.get('content-type'), data: (await res.json()) as any }
  }
  const post = (path: string) => site.request(path, { method: 'POST' })

  const steps = async () => {
    cache.forgetAnswers()
    asked = 0
    const many = await Promise.all(Array.from({ length: 20 }, () => get('/api/list')))
    assert.equal(asked, 1, 'twenty at once are one question')
    assert.ok(many.every((r) => r.status === 200 && r.data.asked === 1 && r.type === 'application/json'))
    assert.equal((await get('/api/list')).data.text, 'कीमत ₹5')
    assert.equal(asked, 1)
    await get('/api/list?q=a&b=1')
    await get('/api/list?b=1&q=a')
    assert.equal(asked, 2, 'the order of the words in an address does not matter')
    assert.equal((await get('/api/list', 'anna')).data.as, 'anna')
    assert.equal((await get('/api/list')).data.as, null, 'what someone signed in got is never kept')
    assert.equal(asked, 3)
    const refused = await Promise.all([get('/api/list?q=none'), get('/api/list?q=none')])
    assert.deepEqual(refused.map((r) => [r.status, r.data.error]), [[404, 'No'], [404, 'No']])
    assert.equal(asked, 4)
    await get('/api/list?q=none')
    assert.equal(asked, 5, 'a refusal is not kept')
    await post('/api/refused')
    await post('/api/wishlist/1')
    await get('/api/list')
    assert.equal(asked, 5, 'nothing changed for others')
    await post('/api/things')
    await get('/api/list')
    assert.equal(asked, 6, 'a change makes everything old')
  }

  await t.test('in this process', steps)

  await t.test('in Redis', async () => {
    await cache.openCache()
    await sleep(400)
    await steps()
    assert.ok(redis.kept.size > 2 && [...redis.kept.keys()].every((k) => k.startsWith('im:a:')))
    assert.ok(redis.said.filter((s) => s.startsWith('SET')).every((s) => s.endsWith('EX 30')))
  })

  await t.test('Redis goes away', async () => {
    await redis.stop()
    await steps()
  })

  await t.test('open pages hear of a change once, however many come together', async () => {
    await sleep(4300)
    const heard: string[] = []
    const stop = watchChanges((data) => heard.push(data))
    for (let i = 0; i < 10; i++) changed()
    await sleep(400)
    assert.equal(heard.length, 1)
    for (let i = 0; i < 10; i++) changed()
    await sleep(400)
    assert.equal(heard.length, 1, 'the next one waits its turn')
    await sleep(2000)
    assert.equal(heard.length, 2)
    assert.notEqual(JSON.parse(heard[0]).at, JSON.parse(heard[1]).at)
    stop()
  })
})
