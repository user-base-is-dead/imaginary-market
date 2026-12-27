import { and, eq, isNull, inArray, sql } from 'drizzle-orm'
import { db, schema } from '../db/client.js'
import { bnbPrice } from './bsc.js'
import { currentRates } from './rate-settings.js'
import { owed } from './site-wallet.js'

const { payments: P, received: R, payouts: T, walletSends: X } = schema

/** What one BNB costs in USDT right now, or null when a price can't be read. */
async function bnbInUsdt() {
  const [inr, rates] = await Promise.all([bnbPrice(), currentRates().catch(() => null)])
  return inr && rates && 'inrPerUnit' in rates && rates.inrPerUnit.USDT > 0 ? inr / rates.inrPerUnit.USDT : null
}

/**
 * The marketplace's books, in USDT. Everything that came in is either gone, owed, still
 * undecided, or ours:
 *
 *   received = payouts (sent and open) + held for unfinished orders + fees
 *
 * Receivers pay their network fee in USDT, which stays in the wallet; the network itself is
 * paid in BNB. So the two are counted apart, and the admin changes USDT into BNB by hand.
 */
export async function moneyBook() {
  const [[got], [twice], [out], [taken], [site], [phone], debt, bnbUsdt] = await Promise.all([
    db.select({ n: sql<number>`coalesce(sum(${P.received}) filter (where ${P.state} in ('paid', 'late')), 0)::float8` }).from(P),
    db.select({ n: sql<number>`coalesce(sum(${R.units}), 0)::float8` }).from(R).where(eq(R.state, 'extra')),
    db
      .select({
        all: sql<number>`coalesce(sum(${T.units}), 0)::float8`,
        sent: sql<number>`coalesce(sum(${T.units} - ${T.gas}) filter (where ${T.state} = 'sent'), 0)::float8`,
        gas: sql<number>`coalesce(sum(${T.gas}) filter (where ${T.state} = 'sent'), 0)::float8`,
      })
      .from(T),
    db
      .select({ n: sql<number>`coalesce(sum(${X.units}), 0)::float8` })
      .from(X)
      .where(and(isNull(X.payoutId), inArray(X.state, ['pending', 'done']))),
    // the site's own transfers, also the ones that failed and the ones that took money out
    db.select({ wei: sql<string>`coalesce(sum(${X.feeWei}::numeric), 0)::text` }).from(X),
    // and what was sent from the admin's phone
    db
      .select({ wei: sql<string>`coalesce(sum(${T.feeWei}::numeric), 0)::text` })
      .from(T)
      .where(and(eq(T.state, 'sent'), eq(T.sponsored, false), sql`not exists (select 1 from ${X} where ${X.hash} = ${T.txHash})`)),
    owed(),
    bnbInUsdt(),
  ])
  const usdt = (units: number) => Math.round(units) / 1e6
  const came = got.n + twice.n
  const fees = came - out.all - debt.held
  const gasBnb = (Number(site.wei) + Number(phone.wei)) / 1e18
  const gasUsdt = gasBnb === 0 ? 0 : bnbUsdt && gasBnb * bnbUsdt
  return {
    received: usdt(came),
    /** what has left for sellers and buyers, and what the admin took out */
    sent: usdt(out.sent),
    taken: usdt(taken.n),
    left: usdt(came - out.sent - taken.n),
    /** of what is left: owed right now, held for orders that aren't finished, and the marketplace's own */
    due: usdt(debt.due),
    held: usdt(debt.held),
    yours: usdt(fees + out.gas - taken.n),
    /** the marketplace's fees from finished orders */
    fees: usdt(fees),
    /** taken off receivers for the network, in USDT */
    gasKept: usdt(out.gas),
    /** paid to the network, in BNB and at today's price */
    gasBnb,
    gasUsdt,
    /** what stays once the network is paid; null while the price is unknown */
    profit: gasUsdt === null ? null : usdt(fees + out.gas) - gasUsdt,
    bnbUsdt,
  }
}
