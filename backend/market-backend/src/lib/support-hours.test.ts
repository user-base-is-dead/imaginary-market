import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_SUPPORT, supportStatus, within } from './support-hours.js'

const at = (utc: string) => new Date(`2026-12-24T${utc}:00Z`)

test('the schedule follows India time', () => {
  const auto = { ...DEFAULT_SUPPORT, mode: 'auto' as const }
  assert.equal(supportStatus(auto, at('02:29')).online, false) // 07:59 IST
  assert.equal(supportStatus(auto, at('02:30')).online, true) // 08:00 IST
  assert.equal(supportStatus(auto, at('15:29')).online, true) // 20:59 IST
  assert.equal(supportStatus(auto, at('15:30')).online, false) // 21:00 IST
})

test('hours can pass midnight', () => {
  assert.equal(within('23:00', '20:00', '02:00'), true)
  assert.equal(within('01:59', '20:00', '02:00'), true)
  assert.equal(within('02:00', '20:00', '02:00'), false)
})

test('manual mode ignores the clock and can hide the hours', () => {
  const manual = { ...DEFAULT_SUPPORT, online: true, showHours: false }
  assert.deepEqual(supportStatus(manual, at('20:00')), { online: true, showHours: false, hours: null })
})
