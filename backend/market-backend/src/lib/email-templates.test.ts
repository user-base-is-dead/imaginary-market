import assert from 'node:assert/strict'
import test from 'node:test'
import { verificationEmail } from './email-templates.js'

test('both email formats use the stored expiry, including the IST date rollover', () => {
  const mail = verificationEmail({
    name: '<Aarav>', code: '001234', minutes: 10, expiresAt: new Date('2026-12-31T18:30:09Z'),
  })
  for (const content of [mail.html, mail.text]) {
    assert.match(content, /12:00:09 AM IST/)
    assert.match(content, /1 Jan 2027/)
    assert.match(content, /10 minutes/)
    assert.equal(content.split('001234').length, 2)
  }
  assert.match(mail.html, /&lt;Aarav&gt;/)
  assert.doesNotMatch(mail.subject, /001234/)
})
