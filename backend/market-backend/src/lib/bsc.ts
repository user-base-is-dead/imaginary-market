import { keccak_256 } from '@noble/hashes/sha3.js'
import { env } from '../env.js'

/*
 * Talks to BNB Smart Chain through public nodes: did a USDT transfer arrive, what does
 * sending one cost. It never signs anything; site-wallet.ts does that.
 */

export const CHAIN_ID = 56
/** Tether's token on BNB Smart Chain (BEP20, 18 decimals). */
export const USDT = '0x55d398326f99059fF775485246999027B3197955'
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
/** The public nodes only answer for about the last 10,000 blocks (over an hour). */
export const LOOKBACK = 9000

/** The node understood the request and refused it, so asking another one won't help. */
export class ChainRefused extends Error {}

export async function rpc<T>(method: string, params: unknown[], nodes = env.bscRpc): Promise<T> {
  let last: unknown
  for (const node of nodes) {
    try {
      const res = await fetch(node, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(6000),
      })
      const answer = (await res.json()) as { result?: T; error?: { code: number; message: string } }
      if (answer.error) {
        if (answer.error.code === 3 || /revert|exceeds balance/i.test(answer.error.message)) throw new ChainRefused(answer.error.message)
        throw new Error(answer.error.message)
      }
      return answer.result as T
    } catch (e) {
      if (e instanceof ChainRefused) throw e
      last = e
    }
  }
  throw last ?? new Error('No BNB Smart Chain node is set')
}

/** Asks every node, for answers where one that lags behind would mislead us. Throws unless at least two (or all there are) answer. */
export async function everyNode<T>(method: string, params: unknown[]): Promise<T[]> {
  const asked = await Promise.allSettled(env.bscRpc.map((node) => rpc<T>(method, params, [node])))
  const answers = asked.flatMap((a) => (a.status === 'fulfilled' ? [a.value] : []))
  if (answers.length < Math.min(2, env.bscRpc.length)) throw new Error('Too few BNB Smart Chain nodes answered')
  return answers
}

/** Does every job, also after one that failed, and only then says what went wrong first. */
export async function eachAlone(jobs: (() => Promise<unknown>)[]) {
  const failed: unknown[] = []
  for (const job of jobs) await job().catch((e) => failed.push(e))
  if (failed.length) throw failed[0]
}

/* -------------------------------- Addresses ------------------------------- */

/** The EIP-55 spelling: the capital letters are a checksum. */
function checksum(address: string) {
  const plain = address.slice(2).toLowerCase()
  const hash = Buffer.from(keccak_256(new TextEncoder().encode(plain))).toString('hex')
  return '0x' + [...plain].map((ch, i) => (parseInt(hash[i], 16) >= 8 ? ch.toUpperCase() : ch)).join('')
}

/** Returns the address spelled properly, or null when it can't be one or was mistyped. */
export function parseAddress(text: string) {
  const address = text.trim()
  if (!/^0x[0-9a-fA-F]{40}$/.test(address) || /^0x0{40}$/i.test(address)) return null
  const good = checksum(address)
  const mixed = /[a-f]/.test(address.slice(2)) && /[A-F]/.test(address.slice(2))
  // USDT sent to the token's own contract is lost
  return (mixed && good !== address) || good === USDT ? null : good
}

/* --------------------------------- Amounts -------------------------------- */

/** One unit is a millionth of a USDT; the token itself counts in 18 decimals. */
const WEI = 10n ** 12n
/** 5179437 -> "5.179437" */
export const amountText = (units: number) => (units / 1e6).toFixed(6).replace(/0{1,4}$/, '')

const hex = (n: number | bigint) => '0x' + n.toString(16)
const word = (address: string) => address.slice(2).toLowerCase().padStart(64, '0')
/** The call an admin's wallet signs: transfer(to, amount) on the USDT contract. */
export const transferData = (to: string, units: number) => '0xa9059cbb' + word(to) + (BigInt(units) * WEI).toString(16).padStart(64, '0')

/* -------------------------------- Transfers ------------------------------- */

export interface Transfer {
  hash: string
  /** its place among everything that happened in the block: one transaction can hold several transfers */
  log: number
  from: string
  to: string
  units: number
  /** false when the amount has more decimals than we use, so it can't be one of ours */
  whole: boolean
}
interface Log {
  address: string
  topics: string[]
  data: string
  transactionHash: string
  logIndex: string
  removed?: boolean
}

function parse(log: Log): Transfer | null {
  if (log.removed || log.address.toLowerCase() !== USDT.toLowerCase() || log.topics[0] !== TRANSFER || log.topics.length !== 3) return null
  const wei = BigInt(log.data)
  const units = wei / WEI
  return {
    hash: log.transactionHash.toLowerCase(),
    log: Number(log.logIndex),
    from: checksum('0x' + log.topics[1].slice(26)),
    to: checksum('0x' + log.topics[2].slice(26)),
    units: Number(units > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : units),
    whole: wei % WEI === 0n,
  }
}

/** The newest block that can no longer be undone. Only money in it counts. */
export async function finalBlock() {
  try {
    const block = await rpc<{ number: string } | null>('eth_getBlockByNumber', ['finalized', false])
    if (block) return Number(block.number)
  } catch {
    /* fall through: a node without the tag */
  }
  return Number(await rpc<string>('eth_blockNumber', [])) - 20
}

/** USDT transfers in a range of blocks, by sender and/or receiver. */
export async function transfers(range: { from: number; to: number }, who: { from?: string[]; to?: string[] }) {
  const topics = [TRANSFER, who.from?.map((a) => '0x' + word(a)) ?? null, who.to?.map((a) => '0x' + word(a)) ?? null]
  const logs = await rpc<Log[]>('eth_getLogs', [{ address: USDT, fromBlock: hex(range.from), toBlock: hex(range.to), topics }])
  return logs.map(parse).filter((t) => t !== null)
}

/** Everything about one transaction, or null while the chain doesn't have it yet. */
export async function transaction(hash: string) {
  const r = await rpc<{ status: string; blockNumber: string; from: string; gasUsed: string; effectiveGasPrice?: string; logs: Log[] } | null>('eth_getTransactionReceipt', [hash])
  if (!r) return null
  return {
    block: Number(r.blockNumber),
    ok: Number(r.status) === 1,
    sender: checksum(r.from),
    feeWei: BigInt(r.gasUsed) * BigInt(r.effectiveGasPrice ?? 0),
    transfers: r.logs.map(parse).filter((t) => t !== null),
  }
}

export async function blockTime(block: number) {
  const b = await rpc<{ timestamp: string } | null>('eth_getBlockByNumber', [hex(block), false])
  if (!b) throw new Error('Block not found')
  return Number(b.timestamp) * 1000
}

/* ---------------------------------- Costs --------------------------------- */

/** Rupees for one BNB, for showing network fees. Null when the price can't be read. */
let bnb: { at: number; inr: number | null } = { at: 0, inr: null }
export async function bnbPrice() {
  if (Date.now() - bnb.at < 60_000) return bnb.inr
  bnb = { at: Date.now(), inr: bnb.inr }
  try {
    const res = await fetch('https://api.coinbase.com/v2/exchange-rates?currency=BNB', { signal: AbortSignal.timeout(3500) })
    const inr = Number(((await res.json()) as { data?: { rates?: { INR?: string } } }).data?.rates?.INR)
    bnb.inr = Number.isFinite(inr) && inr > 0 ? inr : null
  } catch {
    bnb.inr = null
  }
  return bnb.inr
}

const gasPrice = async () => BigInt(await rpc<string>('eth_gasPrice', []))

export async function balances(address: string) {
  const [wei, usdt] = await Promise.all([
    rpc<string>('eth_getBalance', [address, 'latest']),
    rpc<string>('eth_call', [{ to: USDT, data: '0x70a08231' + word(address) }, 'latest']),
  ])
  return { bnb: Number(BigInt(wei)) / 1e18, units: Number(BigInt(usdt) / WEI) }
}

/** What sending this transfer would cost right now, in BNB. */
export async function transferFee(from: string, to: string, units: number) {
  const price = await gasPrice()
  try {
    const gas = BigInt(await rpc<string>('eth_estimateGas', [{ from, to: USDT, data: transferData(to, units) }]))
    return { bnb: Number(gas * price) / 1e18, possible: true, gas, price }
  } catch (e) {
    if (!(e instanceof ChainRefused)) throw e
    // Refused, most often because the wallet doesn't hold enough USDT. A first transfer to a new wallet uses about this much.
    return { bnb: Number(60_000n * price) / 1e18, possible: false, gas: 60_000n, price }
  }
}
