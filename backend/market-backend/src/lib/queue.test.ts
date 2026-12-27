import assert from 'node:assert/strict'
import test from 'node:test'
import { queue } from './queue.js'

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms))

test('never more at once than there is room for, and quick work goes first', async () => {
  const run = queue(2)
  let now = 0, most = 0
  const order: string[] = []
  const job = (name: string) => async () => {
    most = Math.max(most, ++now)
    await tick()
    now--
    order.push(name)
  }
  await Promise.all([run(job('a')), run(job('b')), run(job('slow')), run(job('slow')), run(job('quick'), { quick: true }), run(job('quick'), { quick: true })])
  assert.equal(most, 2)
  assert.deepEqual(order, ['a', 'b', 'quick', 'quick', 'slow', 'slow'])
})

test('a failure gives its place back, too big gets in alone, and waiting ends', async () => {
  const run = queue(1, 30)
  await assert.rejects(run(async () => { throw Error('x') }), /x/)
  assert.equal(await run(async () => 'in', { size: 9 }), 'in')
  const long = run(() => tick(80))
  await assert.rejects(run(async () => 'never'), (e: { status?: number }) => e.status === 503)
  await long
  assert.equal(await run(async () => 'again'), 'again')
})
