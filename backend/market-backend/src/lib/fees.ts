import { z } from 'zod'
import type { BuyMode } from '../db/schema.js'

/*
 * Fees. Each percentage is the TOTAL taken from a sale and is split in half:
 * a 4% fee adds 2% to what the buyer pays and takes 2% from what the seller gets.
 */
const pct = z.number().min(0).max(30).multipleOf(0.1)
export const feesSchema = z.object({
  /** marketplace fee on every order, direct or escrow */
  marketPct: pct,
  /** extra fee for holding the money, on escrow orders only */
  escrowPct: pct,
  /** hours after delivery when held money goes to the seller by itself */
  releaseHours: z.number().int().min(1).max(720),
})
export type Fees = z.infer<typeof feesSchema>
export const DEFAULT_FEES: Fees = { marketPct: 4, escrowPct: 2, releaseHours: 72 }

/** One side's share in whole rupees. Both sides always pay the same amount. */
const half = (amount: number, percent: number) => Math.round((amount * percent) / 200)

export function feesFor(amount: number, mode: BuyMode, f: Fees) {
  return { fee: half(amount, f.marketPct), escrowFee: mode === 'escrow' ? half(amount, f.escrowPct) : 0 }
}
