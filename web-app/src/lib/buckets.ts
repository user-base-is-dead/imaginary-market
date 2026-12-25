/* Which tab an order belongs in. Every order lands in exactly one, so the lists never mix. */
import type { Order, OrderItem, SellerOrderItem } from '../api/types'

export type BuyerBucket = 'unpaid' | 'active' | 'completed' | 'disputed' | 'cancelled'
export type SellerBucket = 'deliver' | 'waiting' | 'completed' | 'disputed' | 'cancelled'

type Line = Pick<OrderItem, 'status' | 'escrow'>

/** Delivered, and no money still held or returned. */
const finished = (i: Line) => i.status === 'delivered' && (i.escrow === null || i.escrow === 'released')
const dead = (i: Line) => i.status === 'cancelled' || i.escrow === 'refunded'

/** A buyer sees whole orders. The first rule that matches wins. */
export function buyerBucket(order: { status: Order['status']; items: Line[] }): BuyerBucket {
  if (order.status === 'pending_payment') return 'unpaid'
  if (order.items.some((i) => i.escrow === 'disputed')) return 'disputed'
  if (order.status === 'cancelled' || order.items.every(dead)) return 'cancelled'
  if (order.items.every((i) => finished(i) || dead(i))) return 'completed'
  return 'active'
}

/** A seller sees single items. */
export function sellerBucket(item: Pick<SellerOrderItem, 'status' | 'escrow'>): SellerBucket {
  if (item.escrow === 'disputed') return 'disputed'
  if (dead(item)) return 'cancelled'
  if (item.status === 'to_deliver') return 'deliver'
  if (finished(item)) return 'completed'
  return 'waiting' // delivered, money still held
}
