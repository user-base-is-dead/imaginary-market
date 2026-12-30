/* Shapes the API returns. They mirror backend/src/lib/catalog.ts and backend/src/lib/orders.ts. */

/** A category's address name (/c/<id>). Categories are created by admins. */
export type CategoryId = string

/** The drawn icons a category can use. Must match ICONS in backend/src/lib/categories.ts. */
export const CATEGORY_ICONS = ['box', 'gift-cards', 'top-ups', 'accounts', 'game-keys', 'subscriptions', 'items', 'software', 'services', 'creative'] as const
export type CategoryIconName = (typeof CATEGORY_ICONS)[number]

export interface Category {
  id: CategoryId
  name: string
  short: string
  blurb: string
  icon: CategoryIconName
  tint: string
}

export type AdminCategory = Category & { position: number; listings: number; live: number }
export interface AdminCategories {
  categories: AdminCategory[]
  /** listings whose category id has no category (never created, or removed) */
  orphans: { id: string; listings: number; live: number }[]
}

/** INR per unit of each display currency, with a Unix timestamp in milliseconds. */
export interface ExchangeRates {
  inrPerUnit: { INR: 1; USD: number; USDT: number; CNY?: number }
  asOf: number
  source: 'Coinbase' | 'CoinGecko'
  stale: boolean
}

export interface Variant {
  id: string
  label: string
  price: number
  mrp: number
  stock: number
}

export interface StoreRef {
  id: string
  name: string
  slug: string
  verified: boolean
  badges: StoreBadge[]
}

export type Delivery = 'instant' | 'manual'
export type ProductStatus = 'draft' | 'active' | 'hidden'

export interface Product {
  id: string
  slug: string
  title: string
  brand: string
  category: CategoryId
  image: string | null
  variantLabel: string
  variants: Variant[]
  rating: number
  ratingCount: number
  sold: number
  bestOff: number
  delivery: Delivery
  eta: string
  region: string
  platform: string | null
  highlights: string[]
  description: string
  redeem: string[]
  specs: [string, string][]
  reviewState?: 'new' | 'pending' | 'changes' | 'approved'
  /** the seller's own list only: the support ticket about its latest approval */
  ticket?: TicketInfo | null
  status: ProductStatus
  isNew: boolean
  createdAt: string
  store: StoreRef
}

export interface TicketInfo {
  id: string
  status: 'pending' | 'open' | 'closed'
  /** how the approval ended; empty while open, or closed without a decision */
  outcome: '' | 'approved' | 'declined'
  closeReason: string
}

export type SortKey = 'relevance' | 'popular' | 'price-asc' | 'price-desc' | 'newest' | 'discount' | 'rating'

export interface Facet {
  name: string
  count: number
}

/** A listing hit: `vi` is the option to show (the one that fits the price filter). */
export interface Hit {
  product: Product
  vi: number
}

export interface ProductPage {
  items: Hit[]
  total: number
  page: number
  pages: number
  facets: { brands: Facet[]; regions: Facet[]; instant: number; priceMax: number; priceMin: number; listings: number }
  /** the words searched for instead, when what was typed was misspelt */
  corrected: string | null
  /** shown under a search with few matches: close to it, or only popular when nothing is */
  similar: { kind: 'similar' | 'popular'; items: Hit[] } | null
}

export interface Suggestions {
  products: Product[]
  stores: StoreHit[]
  users: UserHit[]
  similar: { kind: 'similar' | 'popular'; products: Product[] } | null
  corrected: string | null
}

export interface Review {
  id: string
  rating: number
  title: string
  body: string
  author: string
  createdAt: string
}

export interface ProductDetail {
  product: Product
  reviews: Review[]
  /** counts for 5★ down to 1★ */
  breakdown: number[]
  related: Product[]
  review: { mine: { rating: number; title: string; body: string } | null; canReview: boolean }
}

export interface HomeData {
  /** newest from the stores the shopper follows; empty when signed out */
  following: Product[]
  /** the most bought */
  popular: Product[]
  deals: Product[]
  newest: Product[]
  topups: Product[]
  categories: Record<CategoryId, Product[]>
  budgets: { max: number; count: number }[]
}

export interface User {
  id: string
  email: string
  name: string
  /** the public handle that tells accounts apart */
  username: string
  role: 'buyer' | 'admin'
  /** bought without an account: `email` is the contact they gave */
  guest: boolean
  /** false until the owner types the code emailed at sign-up */
  emailVerified: boolean
  /** an admin turned off chat for this account */
  muted: boolean
  avatar?: string | null
  cover?: string | null
}

/** A store starts as an application; it opens once an admin approves it. */
/** Direct pays the seller at once. Escrow holds the money until the buyer confirms. */
export type BuyMode = 'direct' | 'escrow'
export type EscrowState = 'held' | 'disputed' | 'released' | 'refunded'

/** Percentages are the total of both sides; buyer and seller each pay half. */
export interface Fees {
  marketPct: number
  escrowPct: number
  releaseHours: number
}

export interface CategoryRequest {
  id: string
  name: string
  reason: string
  sells: string
  process: string
  links: string
  status: 'pending' | 'approved' | 'declined'
  note: string
  categoryId: string | null
  threadId: string | null
  reviewedAt: string | null
  createdAt: string
}
export type CategoryRequestInput = Pick<CategoryRequest, 'name' | 'reason' | 'sells' | 'process' | 'links'>
export type AdminCategoryRequest = CategoryRequest & {
  store: { name: string; slug: string; verified: boolean }
  owner?: { username: string; name: string; email: string }
}

export interface SupportSettings {
  mode: 'manual' | 'auto'
  online: boolean
  from: string
  to: string
  repliesFrom: string
  showHours: boolean
}
export interface SupportStatus {
  online: boolean
  showHours: boolean
  hours: { from: string; to: string; repliesFrom: string } | null
}

export type StoreStatus = 'pending' | 'approved' | 'rejected' | 'suspended'
/** Badges an admin gives a store, next to the verified tick. */
export type StoreBadge = 'admin' | 'official' | 'premium' | 'best'
/** One line of a store's chat with the admins. `event`: something that happened to the store, not a message. */
export interface StoreEntry {
  by: 'admin' | 'seller' | 'event'
  text: string
  at: string
  /** `appeal` and `kept` are messages too: the seller's appeal, and the answer that the suspension stays */
  kind?: 'appeal' | 'kept' | 'approved' | 'rejected' | 'suspended' | 'reopened' | 'answered' | 'again'
}

export interface MyStore {
  allowContact: boolean
  /** the store's whole chat with the admins */
  applicationMessages: StoreEntry[]
  id: string
  name: string
  slug: string
  about: string
  logo: string | null
  cover: string | null
  verified: boolean
  badges: StoreBadge[]
  status: StoreStatus
  application: string
  /** two-letter country; empty for stores from before this was asked */
  country: string
  region: string
  city: string
  /** why an admin turned the application down, or suspended the store */
  reviewNote: string
}

/** What the search box looks through. */
export type SearchScope = 'all' | 'products' | 'stores' | 'users'

/** A store in search results. */
export interface StoreHit {
  id: string
  name: string
  slug: string
  about: string
  logo: string | null
  verified: boolean
  badges: StoreBadge[]
  live: number
  sold: number
  reviews: number
  rating: number
  createdAt: string
}

/** A person in search results: only their public username. */
export interface UserHit {
  username: string
  avatar: string | null
  createdAt: string
  store: { name: string; slug: string; verified: boolean; badges: StoreBadge[] } | null
}

/** Likes and dislikes, kept apart for the two roles a person can have in a deal. */
export interface FeedbackCount { up: number; down: number }
export interface FeedbackTotals { seller: FeedbackCount; buyer: FeedbackCount }
export type FeedbackSide = 'seller' | 'buyer'

/** One rating someone left after a finished deal. `side` is the role of the person who RECEIVED it. */
export interface FeedbackEntry {
  id: string
  side: FeedbackSide
  positive: boolean
  body: string
  /** the author's username; null when that account was deleted */
  by: string | null
  /** the product, shown only on feedback a seller received */
  title: string | null
  createdAt: string
}

/** Feedback on one order item, as the person looking at it sees it. */
export interface ItemFeedback {
  /** the deal is finished, so it can be rated (or the rating changed) */
  canRate: boolean
  mine: { positive: boolean; body: string } | null
}

/** One side of my own trading. Items, not orders; amounts in rupees. */
export interface DealTotals {
  /** finished deals: delivered, and any escrow released */
  count: number
  /** buying: what I paid, fees included. selling: what I received, after fees */
  amount: number
  /** paid but not finished yet */
  open: number
  disputed: number
}
export interface TradeSummary {
  bought: DealTotals
  sold: DealTotals
  feedback: FeedbackTotals
}

export interface AdminFeedback extends FeedbackEntry {
  /** username of the person it is about */
  about: string | null
}

export interface PublicUser extends UserHit {
  cover: string | null
  stores: Pick<MyStore, 'name' | 'slug' | 'logo' | 'verified' | 'badges' | 'allowContact'>[]
  /** finished deals only */
  stats: { reviews: number; bought: number; sold: number }
  feedback: FeedbackTotals
}

/** A store as buyers see it on its own page. */
export interface PublicStore {
  /** owner: the owner's public username */
  store: { id: string; name: string; slug: string; about: string; logo: string | null; cover: string | null; verified: boolean; badges: StoreBadge[]; country: string; status: StoreStatus; createdAt: string; owner: string | null; allowContact: boolean }
  following: boolean
  stats: { followers: number; live: number; sold: number; delivered: number; reviews: number; rating: number }
}

/* ------------------------------ Live support ------------------------------ */

/** A photo in a message. Without an address it has expired, or was removed before that. */
export interface ChatImage {
  url: string | null
  until: string
}
/** The usernames written in a message that really exist. */
export type Tags = Record<string, 'user' | 'store'>
export interface ChatName {
  name: string
  kind: 'user' | 'store'
  photo: string | null
  /** a store's own name */
  title: string
}

export interface SupportMessage {
  id: number
  fromAdmin: boolean
  /** may be empty when there is a photo */
  body: string
  image: ChatImage | null
  tags?: Tags
  createdAt: string
  /** the admin's first name, on their replies */
  author: string | null
}

export interface SupportThreadRow {
  id: string
  status: 'open' | 'closed'
  unread: number
  lastAt: string
  who: string
  name: string | null
  email: string | null
  guest: boolean
  last: string
  lastFromAdmin: boolean
}

/* ------------------------------- Home layout ------------------------------- */

export const SECTION_IDS = ['hero', 'following', 'popular', 'deals', 'budgets', 'topups', 'categories', 'newest'] as const
export type SectionId = (typeof SECTION_IDS)[number]

export type Device = 'desktop' | 'tablet' | 'mobile'
export type CardArea = 'following'|'popular'|'deals'|'topups'|'categories'|'newest'|'category'|'search'|'dealsPage'|'popularPage'|'followingPage'|'store'|'product'|'wishlist'
export type Crop = { focusX: number; focusY: number; zoom: number }
export type CardFormat = Crop & { width: number; height: number; gap: number; radius: number }
export type Viewport = { height?: number; cards?: Partial<Record<CardArea,CardFormat>>; photos?: Record<string,Crop> }

export interface BannerSlide {
  crops?: Partial<Record<Device,Crop>>
  id: string
  image: string
  title: string
  body: string
  cta: string
  link: string
  tone: 'dark' | 'light'
  focusX: number
  focusY: number
  zoom: number
  visible: boolean
}

export interface HomeLayout {
  devices?: Partial<Record<Device,Viewport>>
  bannerHeight: number
  /** empty: the shop has no banner */
  slides: BannerSlide[]
  sections: { id: SectionId; visible: boolean; title: string }[]
  shelfSize: number
}

export interface Me {
  user: User | null
  store: MyStore | null
  stores?: MyStore[]
}

export interface CartLine {
  variantId: string
  qty: number
}

export interface LookupItem {
  variantId: string
  product: Product
  variant: Variant | null
  available: boolean
}

export type OrderStatus = 'pending_payment' | 'paid' | 'cancelled'
export type ItemStatus = 'pending' | 'to_deliver' | 'delivered' | 'cancelled'

export interface OrderItem {
  id: string
  slug: string
  image: string | null
  category: CategoryId
  title: string
  variantLabel: string
  price: number
  mrp: number
  qty: number
  status: ItemStatus
  store: string
  deliveryNote: string | null
  deliveredAt: string | null
  /** null on direct orders and before payment */
  escrow: EscrowState | null
  releaseAt: string | null
  disputeReason: string | null
  settleNote: string | null
  /** the store owner's public username; null when the account was deleted */
  seller: string | null
  feedback: ItemFeedback
  /** a USDT refund for this item */
  payout: Transfer | null
}

export interface Order {
  code: string
  status: OrderStatus
  mode: BuyMode
  checkNote: string
  subtotal: number
  fees: number
  escrowFees: number
  total: number
  createdAt: string
  paidAt: string | null
  payBy: string | null
  items: OrderItem[]
}

export interface SellerOrderItem {
  id: string
  code: string
  title: string
  variantLabel: string
  qty: number
  price: number
  status: ItemStatus
  deliveryNote: string | null
  deliveredAt: string | null
  paidAt: string | null
  buyer: string
  buyerEmail: string
  /** the buyer's public username; null when the account was deleted */
  buyerUsername: string | null
  feedback: ItemFeedback
  mode: BuyMode
  checkNote: string
  fee: number
  payout: number
  escrow: EscrowState | null
  releaseAt: string | null
  disputeReason: string | null
  settleNote: string | null
  /** the USDT sent on to the seller */
  transfer: Transfer | null
}

/** What a seller sends to create or update a listing. */
export interface ProductInput {
  title: string
  brand: string
  category: CategoryId
  region: string
  platform: string | null
  delivery: Delivery
  eta: string
  variantLabel: string
  description: string
  highlights: string[]
  redeem: string[]
  specs: [string, string][]
  image: string | null
  /** `stockWas` is the stock the seller was looking at: only their own change counts, not units reserved meanwhile */
  variants: { id?: string; label: string; price: number; mrp: number; stock: number; stockWas?: number; entries?: string[] }[]
}

export interface AdminStore {
  applicationMessages: StoreEntry[]
  /** the seller wrote last in the store's chat */
  waiting: boolean
  about: string
  id: string
  name: string
  slug: string
  verified: boolean
  badges: StoreBadge[]
  status: StoreStatus
  application: string
  reviewNote: string
  createdAt: string
  country: string
  region: string
  city: string
  /** units sold over its whole life */
  sold: number
  owner: string
  ownerUsername: string
  ownerEmail: string
  listings: number
  followers: number
}

export type AdminOrder = Order & { buyer: string }

/** What an admin has done about someone's account. */
export interface Moderation {
  admin: boolean
  muted: boolean
  suspended: boolean
  reason: string
  /** paid orders they are part of that aren't finished */
  openOrders: number
  /** they have a profile picture or a background */
  photos: boolean
}

export interface ModGroup {
  id: string
  kind: 'group' | 'channel'
  name: string
  /** the public ones have a link with this name */
  username: string | null
  owner: string | null
  people: number
  messages: number
  updatedAt: string
  closed: boolean
}

export interface AdminUser {
  id: string
  name: string
  username?: string
  avatar?: string | null
  email: string
  role: 'buyer' | 'admin'
  emailVerified: boolean
  createdAt: string
  muted?: boolean
  suspended?: boolean
  storeId?: string | null
  store?: string | null
  orders?: number
  spent?: number
}

/** One thing the admin still has to set up. `must`: the shop can't work without it. */
export interface SetupTask {
  id:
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
    | 'backup-password'
  must: boolean
}

export interface AdminOverview {
  setup: SetupTask[]
  visitors: number
  users: { n: number; unverified: number; newThisWeek: number }
  stores: { n: number; suspended: number }
  products: { n: number; active: number; hidden: number }
  orders: { n: number; paid: number; pending: number; revenue: number; revenueWeek: number }
  recentOrders: AdminOrder[]
  recentUsers: AdminUser[]
}

type CatalogGroup = { category: CategoryId; storeId: string }
export interface Insights {
  today: string
  catalog: (CatalogGroup & { listings: number; active: number; hidden: number; soldOut: number; units: number; options: number; reviews: number; stars: number })[]
  sales: (CatalogGroup & { sold: number; pending: number; revenue: number })[]
  days: { day: string; orders: number; revenue: number }[]
}

export type SeriesPoint = { key: string; revenue: number; orders: number; accounts: number; stores: number; visitors: number }
export type Bucket = '5m' | '15m' | 'hour' | 'day'
export interface Series {
  bucket: Bucket
  points: SeriesPoint[]
  /** distinct browsers over the whole window; not the sum of the points */
  visitors: number
  currencies: { currency: string; revenue: number; orders: number }[]
  since: string | null
}

export type AdminReview =Review & CatalogGroup & { product: string; store: string }

/* ------------------------------ USDT payments ------------------------------ */

/** An order's payment on BNB Smart Chain. Amounts are USDT, written out: "5.179437". */
export interface UsdtPayment {
  state: 'waiting' | 'review' | 'paid' | 'late'
  /** false once nothing may be sent any more */
  open: boolean
  order: OrderStatus
  /** paid more than once: what goes back, and the transfer once it was sent */
  extras: { amount: string; txHash: string | null }[]
  amount: string
  address: string
  contract: string
  inr: number
  rate: number
  checking: boolean
  /** why the last pasted transaction didn't count */
  note: '' | 'missing' | 'wrong' | 'old' | 'other' | 'dismissed'
  txHash: string | null
  received: string | null
  /** the transfer that sent a canceled order's money back */
  refundTx: string | null
}

/** One item's money on its way to a seller, or back to a buyer. */
export interface Transfer {
  kind: 'seller' | 'refund'
  state: 'due' | 'sending' | 'sent'
  amount: string
  /** the network fee taken off it; null until sending starts */
  gas: string | null
  txHash: string | null
}

export interface AdminPayout {
  id: string
  code: string
  /** the wallet it left from, once it is on its way */
  from: string | null
  /** null when a whole late payment goes back */
  title: string | null
  mode: BuyMode
  store: string | null
  user: string
  kind: Transfer['kind']
  /** a second payment for an order that was paid already */
  twice: boolean
  state: Transfer['state']
  amount: string
  gas: string | null
  inr: number | null
  to: string | null
  walletChangedAt: string | null
  txHash: string | null
  failed: boolean
  feeBnb: number | null
  sponsored: boolean
  createdAt: string
  startedAt: string | null
  sentAt: string | null
}

export interface AdminPayment {
  id: string
  code: string
  buyer: string
  inr: number
  state: UsdtPayment['state']
  amount: string
  received: string | null
  txHash: string | null
  at: string
}

/** A group about one bought item, in the admin panel. */
/** The chat about one bought item, in the admin panel. */
export interface AdminOrderChat {
  id: string
  itemId: string
  code: string
  title: string
  mode: BuyMode
  state: 'held' | 'disputed' | 'released' | 'refunded' | null
  store: string
  buyer: string
  unread: number
  last: string | null
  updatedAt: string
}
export interface OrderChatMessage {
  /** too long for a number, so it stays text */
  id: string
  body: string
  role: 'admin' | 'buyer' | 'seller'
  /** null once the account is deleted */
  user: string | null
  photo: string | null
  edited: boolean
  createdAt: string
}

export interface PaymentBook {
  settings: { on: boolean; address: string }
  /** the site's own wallet, which sends by itself; null until it is made */
  site: string | null
  /** the last times you took money out of it */
  taken: { id: string; amount: string; to: string; hash: string; state: 'pending' | 'done' | 'failed' | 'dead'; at: string }[]
  contract: string
  /** the books, in USDT unless it says BNB */
  money: {
    received: number
    sent: number
    taken: number
    left: number
    /** what is left is made of these three */
    due: number
    held: number
    yours: number
    fees: number
    /** taken off receivers for the network, and what the network really took */
    gasKept: number
    gasBnb: number
    /** null while the price of BNB is unknown, and so is the profit */
    gasUsdt: number | null
    profit: number | null
    bnbUsdt: number | null
  }
  payouts: AdminPayout[]
  payments: AdminPayment[]
  strays: StrayPayment[]
  /** a time the chain couldn't be read for, because the site was off too long */
  missed: { from: string; to: string } | null
}

/** Money that arrived and matches no order. */
export interface StrayPayment {
  id: string
  amount: string
  from: string
  txHash: string
  at: string
  /** an order whose buyer once named this transfer */
  code: string | null
}

/* ------------------------------ Stored photos ------------------------------ */

export type PhotoGroup = 'all' | 'unused' | 'chat' | 'product' | 'people' | 'home'
export interface StoredPhoto {
  name: string
  url: string | null
  /** what it was uploaded as; empty when it was only found in the storage */
  kind: '' | 'product' | 'avatar' | 'cover' | 'banner' | 'chat'
  bytes: number
  by: string | null
  createdAt: string
  expiresAt: string | null
  /** new: uploaded within the hour and not saved anywhere yet */
  state: 'used' | 'new' | 'unused'
  /** removing it failed; the site tries again by itself */
  stuck: boolean
  uses: { place: 'profile' | 'profile-cover' | 'store' | 'store-cover' | 'product' | 'home' | 'room' | 'support'; title: string | null; link: string | null; owner: string | null }[]
  more: number
}
export interface PhotoPage {
  photos: StoredPhoto[]
  more: boolean
  totals: Record<PhotoGroup, { n: number; bytes: number }>
  storage: { checkedAt: string | null }
  database: { bytes: number }
}
