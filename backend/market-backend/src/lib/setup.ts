import { sql } from 'drizzle-orm'
import { db, schema } from '../db/client.js'
import { env } from '../env.js'
import { balances } from './bsc.js'
import { getSettings } from './rate-settings.js'
import { getSetting } from './settings.js'
import { siteAddress } from './site-wallet.js'
import { getPay } from './usdt.js'

/** Which wallet's key the admin has opened for a backup. */
export const KEY_SEEN = 'site-wallet-key-seen'
/** Enough BNB for about twenty transfers. */
const LOW_BNB = 0.00005

/** The wallet's BNB as last seen. Looked up in the background, so a slow chain never holds up the page. */
let fuel: { address: string; bnb: number | null; at: number } = { address: '', bnb: null, at: 0 }
function knownBnb(address: string) {
  if (fuel.address !== address || Date.now() - fuel.at > 60_000) {
    fuel = { address, bnb: fuel.address === address ? fuel.bnb : null, at: Date.now() }
    void balances(address).then((b) => {
      if (fuel.address === address) fuel.bnb = b.bnb
    }, () => undefined)
  }
  return fuel.bnb
}

export type SetupStep =
  | 'pay-wallet'
  | 'pay-off'
  | 'rates-paused'
  | 'categories'
  | 'mail'
  | 'key-backup'
  | 'bnb-none'
  | 'bnb-low'
  | 'wallet-secret'
  | 'site-wallet'
  | 'wallets-apart'
  | 'fees'
  | 'support-hours'
  | 'photo-storage'
  | 'backup-password'

/**
 * What the admin still has to set up, most urgent first. Nothing is filled in for them: a new
 * site starts empty, and `must` marks the steps the shop can't work without.
 */
export async function setupSteps(): Promise<{ id: SetupStep; must: boolean }[]> {
  const T = schema.siteSettings
  const [pay, site, rates, seen, rows, [cats]] = await Promise.all([
    getPay(),
    siteAddress(),
    getSettings(),
    getSetting(KEY_SEEN, { address: '' }),
    db.select({ key: T.key }).from(T),
    db.select({ n: sql<number>`count(*)::int` }).from(schema.categories),
  ])
  const saved = new Set(rows.map((r) => r.key))
  // null while the chain hasn't answered yet; then this step is simply not judged
  const bnb = site ? knownBnb(site) : null
  const steps: [SetupStep, boolean, boolean][] = [
    ['pay-wallet', true, !pay.address],
    ['pay-off', true, Boolean(pay.address) && !pay.on],
    ['rates-paused', true, rates.paused],
    ['categories', true, cats.n === 0],
    ['mail', true, !env.smtp],
    ['key-backup', true, Boolean(site) && seen.address !== site],
    ['bnb-none', true, bnb === 0],
    ['bnb-low', false, bnb !== null && bnb > 0 && bnb < LOW_BNB],
    ['wallet-secret', false, !site && env.walletSecret.length < 32],
    ['site-wallet', false, !site && env.walletSecret.length >= 32],
    ['wallets-apart', false, Boolean(site && pay.address && site !== pay.address)],
    ['fees', false, !saved.has('fees')],
    ['support-hours', false, !saved.has('support')],
    ['photo-storage', false, !env.cloudinary],
    ['backup-password', false, (process.env.BACKUP_PASSWORD ?? '').trim().length < 16],
  ]
  return steps.filter(([, , open]) => open).map(([id, must]) => ({ id, must }))
}
