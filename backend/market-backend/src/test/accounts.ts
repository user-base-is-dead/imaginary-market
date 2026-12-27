import type { Account } from '../lib/accounts.js'

type New = Parameters<typeof import('../lib/accounts.js').addAccount>[0]

/** Puts people into both databases, as signing up does. Imported late: the test says first where its databases are. */
export async function addAccounts(people: New[]) {
  const { addAccount } = await import('../lib/accounts.js')
  const made: Account[] = []
  for (const p of people) made.push(await addAccount(p))
  return made
}
