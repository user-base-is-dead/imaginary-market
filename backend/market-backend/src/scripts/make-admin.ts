/*
 * Gives an existing account admin rights:
 *   npm run make-admin -- you@example.com
 * Sign up on the site first. With the built-in database (PGlite), stop the API
 * server before running this: only one process can open that database at a time.
 */
import { eq } from 'drizzle-orm'

const email = process.argv[2]?.trim().toLowerCase()
if (!email) {
  console.error('Usage: npm run make-admin -- <email>')
  process.exit(1)
}

let client: typeof import('../db/client.js')
try {
  client = await import('../db/client.js')
} catch (e) {
  console.error((e as Error).message)
  process.exit(1)
}
const { db, schema, closeDb } = client
const [user] = await db.update(schema.users).set({ role: 'admin' }).where(eq(schema.users.email, email)).returning({ email: schema.users.email })
await closeDb()
if (!user) {
  console.error(`No account with the email ${email}. Sign up on the site first.`)
  process.exit(1)
}
console.log(`${user.email} is now an admin.`)
