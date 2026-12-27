import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import { and, desc, eq, isNull, ne, sql } from 'drizzle-orm'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { keccak256, type Hex } from 'viem'
import { db, schema } from '../db/client.js'
import { env } from '../env.js'
import { amountText, balances, CHAIN_ID, everyNode, finalBlock, rpc, transaction, transferData, transferFee, USDT } from './bsc.js'
import { fail } from './http.js'

/*
 * The site's own wallet on BNB Smart Chain. The server makes the key and signs with it, so an
 * admin sends money with one press and no wallet app. The key is stored locked with WALLET_SECRET,
 * which lives in the server's environment and not in the database: one is useless without the other.
 */
const { walletSends: X, payouts: T, siteSettings: ST } = schema
const KEY = 'site-wallet'

/* ---------------------------------- The key --------------------------------- */

const lockKey = () => {
  if (env.walletSecret.length < 32) fail(503, 'Set WALLET_SECRET in backend/.env (32 or more random characters) and restart the API')
  return scryptSync(env.walletSecret, 'imaginary site wallet', 32)
}
function lock(text: string, address: string) {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', lockKey(), iv).setAAD(Buffer.from(address))
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()])
  return [iv, c.getAuthTag(), data].map((b) => b.toString('base64')).join('.')
}
function unlock(sealed: string, address: string) {
  const [iv, tag, data] = sealed.split('.').map((s) => Buffer.from(s, 'base64'))
  const d = createDecipheriv('aes-256-gcm', lockKey(), iv).setAAD(Buffer.from(address)).setAuthTag(tag)
  try {
    return Buffer.concat([d.update(data), d.final()]).toString('utf8') as Hex
  } catch {
    fail(503, 'The site’s wallet can’t be opened: WALLET_SECRET isn’t the one it was made with')
  }
}

interface Saved {
  address: string
  sealed: string
}
async function saved() {
  const [row] = await db.select({ value: ST.value }).from(ST).where(eq(ST.key, KEY))
  return (row?.value as Saved | undefined) ?? null
}
export const siteAddress = async () => (await saved())?.address ?? null

/** Makes the wallet, once. An existing one is never replaced: its key is the only way to its money. */
export async function createSiteWallet() {
  const key = generatePrivateKey()
  const { address } = privateKeyToAccount(key)
  const [made] = await db
    .insert(ST)
    .values({ key: KEY, value: { address, sealed: lock(key, address) } satisfies Saved, updatedAt: new Date() })
    .onConflictDoNothing()
    .returning({ key: ST.key })
  if (!made) fail(409, 'The site already has its own wallet')
  return address
}

/** The private key itself, for the admin's backup. */
export async function siteKey() {
  const w = await saved()
  if (!w) fail(404, 'The site has no wallet of its own yet')
  return unlock(w.sealed, w.address)
}

/* ---------------------------------- Sending --------------------------------- */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
const pendingOf = (from: string) => db.select().from(X).where(and(eq(X.fromAddress, from), eq(X.state, 'pending')))
const broadcast = (raw: string) => rpc<string>('eth_sendRawTransaction', [raw])

let line: Promise<unknown> = Promise.resolve()
/** One transfer at a time: each needs the number after the one before it. */
function inLine<R>(job: () => Promise<R>): Promise<R> {
  const mine = line.then(job, job)
  line = mine.catch(() => undefined)
  return mine
}

/**
 * Signs a transfer, writes it down together with `alongside`, and only then sends it out.
 * Whatever happens after that, checkSends() sends the same signed transfer again until it lands.
 */
export function sendFromSite(p: { to: string; units: number; adminId: string; payoutId?: string }, alongside?: (tx: Tx, hash: string) => Promise<unknown>) {
  return inLine(async () => {
    const w = await saved()
    if (!w) fail(409, 'Set up the site’s own wallet first')
    const from = w.address
    const account = privateKeyToAccount(unlock(w.sealed, from))
    const waiting = await pendingOf(from)
    const [have, fee, count, [{ last }]] = await Promise.all([
      balances(from),
      transferFee(from, p.to, p.units),
      rpc<string>('eth_getTransactionCount', [from, 'latest']),
      db
        .select({ last: sql<number | null>`max(${X.nonce})` })
        .from(X)
        .where(and(eq(X.fromAddress, from), ne(X.state, 'dead'))),
    ]).catch(() => fail(503, 'BNB Smart Chain isn’t answering. Nothing was sent. Try again in a minute.'))
    const free = have.units - waiting.reduce((n, s) => n + s.units, 0)
    if (free < p.units) fail(409, `The site’s wallet has ₮${amountText(Math.max(0, free))} free, and this needs ₮${amountText(p.units)}. Add USDT to it first.`)
    // The same fifth that comes off the receiver's money, so the fee is never more than what was taken.
    const gasPrice = (fee.price * 12n) / 10n
    const gas = (fee.gas * 13n) / 10n
    const most = Number(gas * gasPrice) / 1e18
    if (have.bnb < most * (waiting.length + 1)) fail(409, `The site’s wallet needs a little BNB for the network fee: at least ${(most * (waiting.length + 1)).toFixed(7)} BNB. Add some first.`)
    if (!fee.possible) fail(409, 'The network refused this transfer. Nothing was sent.')
    const nonce = Math.max(Number(count), last === null ? 0 : Number(last) + 1)
    const raw = await account.signTransaction({ type: 'legacy', chainId: CHAIN_ID, nonce, gas, gasPrice, to: USDT as Hex, value: 0n, data: transferData(p.to, p.units) as Hex })
    const hash = keccak256(raw)
    await db.transaction(async (tx) => {
      await alongside?.(tx, hash)
      await tx.insert(X).values({ payoutId: p.payoutId, fromAddress: from, toAddress: p.to, units: p.units, nonce, raw, hash, sentBy: p.adminId })
    })
    await broadcast(raw).catch(() => undefined) // checkSends tries again
    return hash
  })
}

export async function isSiteSend(hash: string) {
  const [row] = await db.select({ id: X.id }).from(X).where(eq(X.hash, hash))
  return Boolean(row)
}

/** True when the chain has moved past this transfer without it, on every node we ask, so it can never run. */
async function isDead(s: typeof X.$inferSelect) {
  if (Date.now() - s.createdAt.getTime() < 3 * 60_000) return false
  const counts = await everyNode<string>('eth_getTransactionCount', [s.fromAddress, 'finalized'])
  if (!counts.every((n) => Number(n) > s.nonce)) return false
  // asked after the count: a node that is past this number would know the transfer if it had run
  return (await everyNode('eth_getTransactionReceipt', [s.hash])).every((r) => r === null)
}

/** Follows the site's own transfers until the chain has them for good. */
export async function checkSends() {
  const rows = await db.select().from(X).where(eq(X.state, 'pending')).orderBy(X.nonce)
  if (!rows.length) return
  const top = await finalBlock()
  for (const s of rows) {
    const tx = await transaction(s.hash)
    if (tx) {
      if (tx.block <= top) await db.update(X).set({ state: tx.ok ? 'done' : 'failed', feeWei: String(tx.feeWei) }).where(eq(X.id, s.id))
      continue
    }
    if (await isDead(s)) {
      // Another transfer took its number (the key was used in another app). The money never left, so it is owed again.
      await db.transaction(async (t) => {
        await t.update(X).set({ state: 'dead' }).where(eq(X.id, s.id))
        await t
          .update(T)
          .set({ state: 'due', gas: 0, txHash: null, toAddress: null, fromAddress: null, failed: true })
          .where(and(eq(T.txHash, s.hash), eq(T.state, 'sending')))
      })
      continue
    }
    await broadcast(s.raw).catch(() => undefined) // "already known" is fine; anything else is tried again
  }
}

/* ------------------------------- What is in it ------------------------------- */

const { payments: P, received: R, orders: O, orderItems: I } = schema

/**
 * The USDT that belongs to someone else: payouts that haven't left, and the most any
 * undecided item could still cost us (a full refund).
 */
export async function owed() {
  const [a] = await db.select({ n: sql<number>`coalesce(sum(${T.units}), 0)::float8` }).from(T).where(ne(T.state, 'sent'))
  const [b] = await db
    .select({ n: sql<number>`coalesce(sum(ceil(${P.units}::numeric * (${I.price} * ${I.qty} + ${I.fee} + ${I.escrowFee}) / ${O.total})), 0)::float8` })
    .from(P)
    .innerJoin(O, eq(O.id, P.orderId))
    .innerJoin(I, eq(I.orderId, O.id))
    .where(and(eq(P.state, 'paid'), sql`${O.total} > 0`, sql`not exists (select 1 from ${T} where ${T.itemId} = ${I.id})`))
  const [c] = await db.select({ n: sql<number>`coalesce(sum(${P.received}), 0)::float8` }).from(P).where(eq(P.state, 'review'))
  // Money nobody can place yet may be a buyer's, so it isn't free to take.
  const [d] = await db.select({ n: sql<number>`coalesce(sum(${R.units}), 0)::float8` }).from(R).where(eq(R.state, 'unknown'))
  return { due: a.n, held: b.n, review: c.n, unknown: d.n }
}

export async function siteWallet() {
  const address = await siteAddress()
  if (!address) return null
  const [b, debt, waiting] = await Promise.all([balances(address), owed(), pendingOf(address)])
  const moving = waiting.filter((s) => !s.payoutId).reduce((n, s) => n + s.units, 0)
  return { address, units: b.units, bnb: b.bnb, free: Math.max(0, b.units - debt.due - debt.held - debt.review - debt.unknown - moving) }
}

/** The admin takes the marketplace's own share out. Money owed to buyers and sellers stays. */
export async function takeOut(to: string, units: number, adminId: string) {
  const w = await siteWallet().catch(() => fail(503, 'BNB Smart Chain isn’t answering. Nothing was sent. Try again in a minute.'))
  if (!w) fail(409, 'Set up the site’s own wallet first')
  if (to === w.address) fail(422, 'That is this same wallet. Enter another address.')
  if (units > w.free) fail(409, `Only ₮${amountText(w.free)} is yours to take. The rest belongs to buyers and sellers.`)
  return sendFromSite({ to, units, adminId })
}

/** The last times money was taken out. */
export async function lastTaken() {
  const rows = await db
    .select()
    .from(X)
    .where(isNull(X.payoutId))
    .orderBy(desc(X.createdAt))
    .limit(5)
  return rows.map((s) => ({ id: s.id, amount: amountText(s.units), to: s.toAddress, hash: s.hash, state: s.state, at: s.createdAt.toISOString() }))
}
