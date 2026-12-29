import { createCipheriv, createDecipheriv, createHmac, randomBytes, scryptSync } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { db } from '../db/client.js'
import { rowsOf } from '../db/raw.js'
import { env } from '../env.js'
import { fail } from './http.js'
import { DEFAULT_FEES } from './fees.js'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
let derived: Buffer | undefined
function key() {
  if (env.walletSecret.length < 32) fail(503, 'Instant delivery requires a configured server secret')
  return (derived ??= scryptSync(env.walletSecret, 'imaginary-market/delivery/v1', 32))
}

export async function deposit(tx: Tx, variant: string, entries: string[]) {
  if (!entries.length) return
  const values = entries.map((text) => {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key(), iv)
    cipher.setAAD(Buffer.from(variant))
    const payload = Buffer.concat([iv, cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64')
    const fingerprint = createHmac('sha256', key()).update('unit:').update(text).digest('hex')
    return sql`(${variant}, ${fingerprint}, ${payload})`
  })
  const saved = rowsOf(
    await tx.execute(sql`insert into delivery_units (variant_id,fingerprint,payload)
    values ${sql.join(values, sql`,`)} on conflict do nothing returning id`),
  )
  if (saved.length !== values.length) fail(409, 'Each instant delivery must be unique. Check for repeated or previously uploaded entries.')
}

// Runs inside the payment transaction. Reserving stock during checkout does not disclose a unit.
export async function fulfill(tx: Tx, item: { id: string; variantId: string; qty: number }) {
  const units = rowsOf<{ id: string }>(
    await tx.execute(sql`select id from delivery_units
    where variant_id=${item.variantId} and item_id is null order by id limit ${item.qty} for update`),
  )
  if (units.length !== item.qty) return // legacy/manual stock stays in the seller delivery queue
  await tx.execute(
    sql`update delivery_units set item_id=${item.id} where id in (${sql.join(
      units.map((u) => sql`${u.id}`),
      sql`,`,
    )})`,
  )
  await tx.execute(sql`update order_items set status='delivered', delivered_at=now(),
    release_at=case when escrow='held' then now()+coalesce((select (value->>'releaseHours')::int from site_settings where key='fees'),${DEFAULT_FEES.releaseHours})*interval '1 hour' end
    where id=${item.id}`)
}

export async function deliveries(ids: string[]) {
  const result = new Map<string, string[]>()
  if (!ids.length) return result
  const rows = rowsOf<{ item_id: string; variant_id: string; payload: string }>(
    await db.execute(sql`select item_id,variant_id,payload from delivery_units
    where item_id in (${sql.join(
      ids.map((id) => sql`${id}`),
      sql`,`,
    )}) order by id`),
  )
  for (const row of rows) {
    const data = Buffer.from(row.payload, 'base64')
    const cipher = createDecipheriv('aes-256-gcm', key(), data.subarray(0, 12))
    cipher.setAAD(Buffer.from(row.variant_id))
    cipher.setAuthTag(data.subarray(-16))
    const text = Buffer.concat([cipher.update(data.subarray(12, -16)), cipher.final()]).toString()
    const list = result.get(row.item_id) ?? []
    list.push(text)
    result.set(row.item_id, list)
  }
  return result
}
