import { useEffect, useState } from 'react'

/*
 * Talks to a wallet installed in this browser (Trust Wallet's extension, or the browser
 * inside the Trust Wallet app). We only ask it to send; the owner approves in the wallet
 * itself, and no key or recovery phrase ever comes near this site.
 */

interface Provider {
  request: (r: { method: string; params?: unknown[] }) => Promise<unknown>
}
export interface Wallet {
  id: string
  name: string
  provider: Provider
}

const BSC = '0x38'
const TRUST = 'com.trustwallet.app'
/** The USDT token on BNB Smart Chain, the way Trust Wallet names it in links. */
const TRUST_ASSET = 'c20000714_t0x55d398326f99059fF775485246999027B3197955'

/** Opens Trust Wallet's send screen with the address and the exact amount filled in. */
export const trustLink = (address: string, amount: string) => `https://link.trustwallet.com/send?asset=${TRUST_ASSET}&address=${address}&amount=${amount}`
export const txLink = (hash: string) => `https://bscscan.com/tx/${hash}`
export const addressLink = (address: string) => `https://bscscan.com/address/${address}`
export const shortAddress = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`

type Injected = Window & { trustwallet?: { ethereum?: Provider } & Partial<Provider>; ethereum?: Provider & { isTrust?: boolean } }

/** The best wallet in this browser: Trust Wallet when it is there. undefined while looking. */
export function useWallet() {
  const [wallet, setWallet] = useState<Wallet | null | undefined>(undefined)
  useEffect(() => {
    const found = new Map<string, Wallet>()
    const pick = () => setWallet(found.get(TRUST) ?? [...found.values()][0] ?? null)
    // EIP-6963: every installed wallet introduces itself
    const meet = (e: Event) => {
      const { info, provider } = (e as CustomEvent<{ info: { rdns: string; name: string }; provider: Provider }>).detail
      found.set(info.rdns, { id: info.rdns, name: info.name, provider })
      pick()
    }
    window.addEventListener('eip6963:announceProvider', meet)
    window.dispatchEvent(new Event('eip6963:requestProvider'))
    const late = window.setTimeout(() => {
      if (!found.size) {
        const w = window as Injected
        const trust = w.trustwallet?.ethereum ?? (w.trustwallet?.request ? (w.trustwallet as Provider) : undefined)
        if (trust || w.ethereum?.isTrust) found.set(TRUST, { id: TRUST, name: 'Trust Wallet', provider: trust ?? w.ethereum! })
        else if (w.ethereum) found.set('injected', { id: 'injected', name: 'Browser wallet', provider: w.ethereum })
      }
      pick()
    }, 400)
    return () => {
      window.removeEventListener('eip6963:announceProvider', meet)
      window.clearTimeout(late)
    }
  }, [])
  return wallet
}

/** The person closed the wallet's window or pressed Reject, so nothing was sent. */
export const isRejected = (e: unknown) => (e as { code?: number })?.code === 4001

/** Asks which account to use. */
export async function connect(w: Wallet) {
  const [account] = (await w.provider.request({ method: 'eth_requestAccounts' })) as string[]
  if (!account) throw new Error('Your wallet didn’t share an account')
  return account
}

/** Every step before the transfer itself. If this fails, nothing was sent. */
export async function prepare(w: Wallet) {
  const from = await connect(w)
  try {
    await w.provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: BSC }] })
  } catch (e) {
    if ((e as { code?: number }).code !== 4902) throw e
    await w.provider.request({
      method: 'wallet_addEthereumChain',
      params: [{ chainId: BSC, chainName: 'BNB Smart Chain', nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 }, rpcUrls: ['https://bsc-dataseed.bnbchain.org'], blockExplorerUrls: ['https://bscscan.com'] }],
    })
  }
  // Another network could have a different contract at the same address.
  if (Number(await w.provider.request({ method: 'eth_chainId' })) !== 56) throw new Error('Switch your wallet to BNB Smart Chain, then try again')
  return from
}

/** Opens the wallet's own confirmation and returns the transaction ID. */
export const sendCall = (w: Wallet, from: string, contract: string, data: string) =>
  w.provider.request({ method: 'eth_sendTransaction', params: [{ from, to: contract, data, value: '0x0' }] }) as Promise<string>

/** transfer(to, amount) for the USDT contract; amount like "5.179437". */
export function transferData(to: string, amount: string) {
  const [whole, part = ''] = amount.split('.')
  const wei = BigInt(whole + part.padEnd(18, '0'))
  return '0xa9059cbb' + to.slice(2).toLowerCase().padStart(64, '0') + wei.toString(16).padStart(64, '0')
}
