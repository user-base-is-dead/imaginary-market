import assert from 'node:assert/strict'
import { test } from 'node:test'
import { feesFor } from './fees.js'

const f = { marketPct: 2, escrowPct: 5, releaseHours: 72 }

test('each side pays half of the total percentage', () => {
  assert.deepEqual(feesFor(1000, 'direct', f), { fee: 10, escrowFee: 0 })
  assert.deepEqual(feesFor(1000, 'escrow', f), { fee: 10, escrowFee: 25 })
})
test('small amounts round to whole rupees', () => {
  assert.deepEqual(feesFor(40, 'direct', f), { fee: 0, escrowFee: 0 })
})
