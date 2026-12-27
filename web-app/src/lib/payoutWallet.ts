import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { profileApi } from '../api'
import { useStore } from '../state/store'
import { ME_CHANGED } from './leaving'

/*
 * Where my USDT goes: sales and refunds. One copy for the whole page, so the profile, the cart, an order and the Seller
 * Center always show the same address. Saving it on another device arrives as news about my account (ME_CHANGED).
 */
let owner = ''
/** undefined while loading, null when none is saved */
let address: string | null | undefined
let asked = 0
const listeners = new Set<() => void>()
const show = (next: typeof address) => {
  address = next
  listeners.forEach((f) => f())
}

function load() {
  const n = ++asked
  profileApi.wallet().then(
    (r) => n === asked && show(r.address),
    // Without an answer the address would stay a grey bar, so it is asked for again.
    () => window.setTimeout(() => n === asked && listeners.size > 0 && load(), 5000),
  )
}

if (typeof window !== 'undefined') window.addEventListener(ME_CHANGED, () => listeners.size > 0 && owner && load())

const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}

export function useMyWallet() {
  const id = useStore().me?.user?.id ?? ''
  const saved = useSyncExternalStore(subscribe, () => (owner === id ? address : undefined), () => undefined)
  useEffect(() => {
    if (!id || (owner === id && address !== undefined)) return
    if (owner !== id) address = undefined
    owner = id
    load()
  }, [id])
  const save = useCallback(async (next: string, password: string) => {
    const r = await profileApi.saveWallet(next, password)
    asked++
    show(r.address)
  }, [])
  return [saved, save] as const
}

export const shortAddress = (a: string) => a.slice(0, 6) + '…' + a.slice(-4)
