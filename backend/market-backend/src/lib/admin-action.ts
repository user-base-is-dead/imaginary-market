import { sql } from 'drizzle-orm'
import { db } from '../db/client.js'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** Attribute triggered events to the panel user, scoped to just this transaction. */
export async function adminAction<T>(actor: string, run: (tx: Tx) => Promise<T>) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('market.actor',${actor},true)`)
    return run(tx)
  })
}
