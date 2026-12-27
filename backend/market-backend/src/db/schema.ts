import { sql } from 'drizzle-orm'
import { bigint, bigserial, boolean, doublePrecision, index, integer, jsonb, pgTable, primaryKey, serial, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'

const id = () => uuid('id').primaryKey().defaultRandom()
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
/** A photo in a chat message. It is gone after a day: `photo` is emptied then, `photoUntil` stays and says there was one. */
const chatPhoto = () => ({ photo: text('photo'), photoUntil: timestamp('photo_until', { withTimezone: true }) })

export type Role = 'buyer' | 'admin'
export type SessionKind = 'shop' | 'admin'
export type Delivery = 'instant' | 'manual'
export type ProductStatus = 'draft' | 'active' | 'hidden'
export type OrderStatus = 'pending_payment' | 'paid' | 'cancelled'
export type ItemStatus = 'pending' | 'to_deliver' | 'delivered' | 'cancelled'
export type PlayerIdSpec = { label: string; servers?: string[] }
/** A store starts as an application; it opens once an admin approves it. */
export type StoreStatus = 'pending' | 'approved' | 'rejected' | 'suspended' | 'closed'
/** Badges an admin can give a store, next to the verified tick, most important first. */
export const BADGES = ['official', 'premium', 'best'] as const
export type StoreBadge = (typeof BADGES)[number]
/** Direct: the seller is paid at once. Escrow: the money is held until the buyer confirms. */
export type BuyMode = 'direct' | 'escrow'
export type EscrowState = 'held' | 'disputed' | 'released' | 'refunded'

export const users = pgTable('users', {
  id: id(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  /** the public handle that tells accounts apart: 3-20 lowercase letters, digits or underscores */
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').$type<Role>().notNull().default('buyer'),
  /** set once the owner types the code we emailed them; null until then */
  emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
  /** pictures the owner uploaded: a small square one and a wide background */
  avatar: text('avatar'),
  cover: text('cover'),
  /** the same person in chats and wallets, where everyone is a number */
  uid: bigint('uid', { mode: 'number' }).notNull().unique().default(sql`(floor(random() * 9007199254740990) + 1)::bigint`),
  bio: text('bio').notNull().default(''),
  /** whether others may see when this person was last here */
  showLastSeen: boolean('show_last_seen').notNull().default(true),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  /** an admin took away writing in chats, groups and channels */
  muted: boolean('muted').notNull().default(false),
  /** set while an admin keeps this account out; the reason is shown at sign-in */
  suspendedAt: timestamp('suspended_at', { withTimezone: true }),
  suspendReason: text('suspend_reason').notNull().default(''),
  /** set when the owner deleted the account but past orders still point at it; the row then holds no personal data */
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: createdAt(),
})

/** The one live email-verification code per account. Only its hash is stored. */
export const emailCodes = pgTable('email_codes', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  codeHash: text('code_hash').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  /** wrong guesses against this code; it is thrown away after a few */
  attempts: integer('attempts').notNull().default(0),
  sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
})

export const sessions = pgTable(
  'sessions',
  {
    /** sha-256 of the cookie token; the token itself is never stored */
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** 'shop' for the storefront; 'admin' for the admin panel, which has its own sign-in and cookie */
    kind: text('kind').$type<SessionKind>().notNull().default('shop'),
    /** browser and system at sign-in; an admin session only works on the same ones */
    device: text('device').notNull().default(''),
    /** the same sign-in in the chat server, and where the app's notifications for it go */
    deviceId: bigint('device_id', { mode: 'number' }).notNull().unique().default(sql`(floor(random() * 9007199254740990) + 1)::bigint`),
    pushToken: text('push_token'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
)

/** Every place each session was used from. Rows outlive the session, as the list of earlier sign-ins. */
export const signInPlaces = pgTable(
  'sign_in_places',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sessionId: text('session_id').notNull(),
    kind: text('kind').$type<SessionKind>().notNull().default('shop'),
    /** region, kind of network and device: a new one makes a new row */
    spot: text('spot').notNull(),
    /** the browser's own random mark */
    device: text('device').notNull(),
    browser: text('browser').notNull().default(''),
    system: text('system').notNull().default(''),
    type: text('type').$type<'computer' | 'phone' | 'tablet'>().notNull().default('computer'),
    ip: text('ip').notNull().default(''),
    country: text('country').notNull().default(''),
    region: text('region').notNull().default(''),
    city: text('city').notNull().default(''),
    network: text('network').notNull().default(''),
    local: boolean('local').notNull().default(false),
    vpn: text('vpn').$type<'' | 'network' | 'clock'>().notNull().default(''),
    firstAt: timestamp('first_at', { withTimezone: true }).notNull().defaultNow(),
    seenAt: timestamp('seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('sign_in_places_spot_uq').on(t.sessionId, t.spot), index('sign_in_places_user_idx').on(t.userId, t.seenAt)],
)

export const stores = pgTable('stores', {
  id: id(),
  ownerId: uuid('owner_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  allowContact: boolean('allow_contact').notNull().default(false),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  about: text('about').notNull().default(''),
  /** the store's own pictures, apart from its owner's */
  logo: text('logo'),
  cover: text('cover'),
  /** where the seller is, asked in the application. Buyers see the country; the rest is for admins. */
  country: text('country').notNull().default(''),
  region: text('region').notNull().default(''),
  city: text('city').notNull().default(''),
  /** the tick: an admin checked that the seller is genuine. Being approved doesn't give it. */
  verified: boolean('verified').notNull().default(false),
  badges: jsonb('badges').$type<StoreBadge[]>().notNull().default([]),
  /** stores made before applications existed count as approved */
  status: text('status').$type<StoreStatus>().notNull().default('approved'),
  /** what the applicant wrote to the admin: what they'll sell, where they sell today */
  application: text('application').notNull().default(''),
  applicationMessages: jsonb('application_messages')
    .$type<{ by: 'admin' | 'seller'; text: string; at: string }[]>()
    .notNull()
    .default([]),
  /** the admin's reason, shown to the seller when it is rejected or suspended */
  reviewNote: text('review_note').notNull().default(''),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  /** the same moment as the owner's own suspension when the account was suspended with its stores */
  suspendedAt: timestamp('suspended_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index('stores_owner_idx').on(t.ownerId, t.status)])

/** Buyers following stores: their products come first in the Following tab. */
export const storeFollows = pgTable(
  'store_follows',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.storeId] }), index('store_follows_store_idx').on(t.storeId)],
)

/** The shop's departments. Admins create them; nothing is built in. */
export const categories = pgTable('categories', {
  /** the address part: /c/<id> */
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** shorter label for chips and the category bar */
  short: text('short').notNull(),
  blurb: text('blurb').notNull().default(''),
  /** one of the drawn icons the shop knows (see ICONS in lib/categories.ts) */
  icon: text('icon').notNull().default('box'),
  /** background colour behind product images, #rrggbb */
  tint: text('tint').notNull().default('#64748b'),
  position: integer('position').notNull().default(0),
  createdAt: createdAt(),
})

/** Sellers can't make categories. They ask for one here; an admin creates it for everyone or says why not. */
export const categoryRequests = pgTable(
  'category_requests',
  {
    id: id(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id').notNull().references(() => stores.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** why the category is needed, what goes in it, how it is sourced and delivered */
    reason: text('reason').notNull(),
    sells: text('sells').notNull(),
    process: text('process').notNull(),
    links: text('links').notNull().default(''),
    status: text('status').$type<'pending' | 'approved' | 'declined'>().notNull().default('pending'),
    /** the admin's reason, shown to the seller when it is declined */
    note: text('note').notNull().default(''),
    categoryId: text('category_id'),
    /** the support chat an admin opened about this request */
    threadId: uuid('thread_id').references(() => supportThreads.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('category_requests_status_idx').on(t.status, t.createdAt), index('category_requests_store_idx').on(t.storeId)],
)

export const products = pgTable(
  'products',
  {
    id: id(),
    slug: text('slug').notNull().unique(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    category: text('category').notNull(),
    title: text('title').notNull(),
    brand: text('brand').notNull(),
    region: text('region').notNull().default('India'),
    platform: text('platform'),
    delivery: text('delivery').$type<Delivery>().notNull(),
    eta: text('eta').notNull(),
    variantLabel: text('variant_label').notNull().default('Option'),
    description: text('description').notNull().default(''),
    highlights: jsonb('highlights').$type<string[]>().notNull().default([]),
    redeem: jsonb('redeem').$type<string[]>().notNull().default([]),
    specs: jsonb('specs').$type<[string, string][]>().notNull().default([]),
    playerId: jsonb('player_id').$type<PlayerIdSpec | null>(),
    image: text('image'),
    status: text('status').$type<ProductStatus>().notNull().default('draft'),
    /** cached from variants when the product is saved */
    basePrice: integer('base_price').notNull().default(0),
    minPrice: integer('min_price').notNull().default(0),
    bestOff: integer('best_off').notNull().default(0),
    /** cached from reviews and paid orders */
    ratingSum: integer('rating_sum').notNull().default(0),
    ratingCount: integer('rating_count').notNull().default(0),
    soldCount: integer('sold_count').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('products_store_idx').on(t.storeId), index('products_cat_idx').on(t.category, t.status)],
)

export const variants = pgTable(
  'variants',
  {
    id: id(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    label: text('label').notNull(),
    price: integer('price').notNull(),
    mrp: integer('mrp').notNull(),
    stock: integer('stock').notNull().default(0),
    /** variants that orders point at are archived instead of deleted */
    archived: boolean('archived').notNull().default(false),
  },
  (t) => [index('variants_product_idx').on(t.productId)],
)

export const cartItems = pgTable(
  'cart_items',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    variantId: uuid('variant_id')
      .notNull()
      .references(() => variants.id, { onDelete: 'cascade' }),
    playerId: text('player_id').notNull().default(''),
    qty: integer('qty').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.variantId, t.playerId] })],
)

export const wishlist = pgTable(
  'wishlist',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.productId] })],
)

export const orders = pgTable(
  'orders',
  {
    id: id(),
    code: text('code').notNull().unique(),
    buyerId: uuid('buyer_id')
      .notNull()
      .references(() => users.id),
    status: text('status').$type<OrderStatus>().notNull().default('pending_payment'),
    /** what the buyer pays: the items plus the buyer's half of the fees */
    total: integer('total').notNull(),
    mode: text('mode').$type<BuyMode>().notNull().default('direct'),
    /** escrow: what the buyer wants checked before the money is released */
    checkNote: text('check_note').notNull().default(''),
    paymentRef: text('payment_ref'),
    /** the currency the shopper was viewing prices in; the order itself is always charged in INR */
    currency: text('currency').notNull().default('INR'),
    /** made by the cart, so that asking twice (a lost answer, a double press) makes one order */
    requestKey: uuid('request_key'),
    /** cancelled because time ran out, not by a person: money that still comes may bring it back */
    expired: boolean('expired').notNull().default(false),
    createdAt: createdAt(),
    paidAt: timestamp('paid_at', { withTimezone: true }),
  },
  (t) => [index('orders_buyer_idx').on(t.buyerId), uniqueIndex('orders_request_idx').on(t.buyerId, t.requestKey)],
)

export const orderItems = pgTable(
  'order_items',
  {
    id: id(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    variantId: uuid('variant_id')
      .notNull()
      .references(() => variants.id),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    /** copies taken at purchase time, so later edits don't change past orders */
    title: text('title').notNull(),
    variantLabel: text('variant_label').notNull(),
    price: integer('price').notNull(),
    mrp: integer('mrp').notNull(),
    qty: integer('qty').notNull(),
    playerId: text('player_id'),
    status: text('status').$type<ItemStatus>().notNull().default('pending'),
    /** what the seller handed over: a code, a link or instructions */
    deliveryNote: text('delivery_note'),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    /** Fees in rupees for EACH side: the buyer pays this much on top and the seller gives up the same. */
    fee: integer('fee').notNull().default(0),
    escrowFee: integer('escrow_fee').notNull().default(0),
    /** null for direct orders and orders that aren't paid yet */
    escrow: text('escrow').$type<EscrowState>(),
    /** when held money goes to the seller by itself, counted from delivery */
    releaseAt: timestamp('release_at', { withTimezone: true }),
    disputeReason: text('dispute_reason'),
    /** what the admin wrote when settling a dispute */
    settleNote: text('settle_note'),
    settledAt: timestamp('settled_at', { withTimezone: true }),
  },
  (t) => [index('order_items_order_idx').on(t.orderId), index('order_items_store_idx').on(t.storeId, t.status)],
)

export const reviews = pgTable(
  'reviews',
  {
    id: id(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    rating: integer('rating').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull().default(''),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('reviews_one_per_buyer').on(t.productId, t.userId), index('reviews_product_idx').on(t.productId, sql`${t.createdAt} desc`)],
)

/** A like or dislike between buyer and seller after a deal. One per item and side. */
export const feedback = pgTable(
  'feedback',
  {
    id: id(),
    itemId: uuid('item_id')
      .notNull()
      .references(() => orderItems.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    targetId: uuid('target_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** the role of the person who RECEIVES it */
    side: text('side').$type<'seller' | 'buyer'>().notNull(),
    positive: boolean('positive').notNull(),
    body: text('body').notNull().default(''),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('feedback_one_per_side').on(t.itemId, t.side), index('feedback_target_idx').on(t.targetId, t.side, sql`${t.createdAt} desc`)],
)

export const rateSettings = pgTable('rate_settings', {
  id: integer('id').primaryKey(),
  paused: boolean('paused').notNull(),
  message: text('message').notNull(),
})

export const mailbox = pgTable('admin_mail', {
  id:id(), remote:text('remote').unique(), messageId:text('message_id'), parent:text('parent'),
  sender:text('sender').notNull(), recipient:text('recipient').notNull(), subject:text('subject').notNull(),
  body:text('body').notNull(), sent:boolean('sent').notNull().default(false),
  seen:boolean('seen').notNull().default(false), starred:boolean('starred').notNull().default(false),
  archived:boolean('archived').notNull().default(false), deleted:timestamp('deleted',{withTimezone:true}), createdAt:createdAt(),
},t=>[
  index('mail_by_time').on(t.createdAt.desc(), t.id),
  index('mail_unread').on(t.id).where(sql`not ${t.seen} and not ${t.sent} and ${t.deleted} is null and not ${t.archived}`),
])
export const mailPolicy = pgTable('mail_policy', {
  id: integer('id').primaryKey(),
  /** legacy: the first version stored whole days; `hours` replaces it */
  days: integer('days').notNull().default(0),
  /** any message older than this (from when it was sent or received) is deleted for good, here and on the mail server; 0 = never */
  hours: integer('hours').notNull().default(0),
})
export const mailImports = pgTable('mail_imports',{remote:text('remote').primaryKey()})
/**
 * One row per visitor per hour they were on the site. The visitor id is a random
 * cookie value, nothing about the person, so "visitors" counts browsers, not accounts.
 */
export const visits = pgTable(
  'visits',
  {
    visitor: text('visitor').notNull(),
    hour: timestamp('hour', { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.visitor, t.hour] }), index('visits_hour_idx').on(t.hour)],
)

/* ------------------------------- Live support ------------------------------- */

/** One conversation between a visitor (signed in, or a guest by cookie) and the admins. */
export const supportThreads = pgTable(
  'support_threads',
  {
    id: id(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    /** sha-256 of a guest's cookie token, for visitors who aren't signed in */
    guestKey: text('guest_key'),
    guestName: text('guest_name').notNull().default(''),
    status: text('status').$type<'pending' | 'open' | 'closed'>().notNull().default('pending'),
    subject: text('subject').notNull().default('Support request'),
    contactEmail: text('contact_email').notNull().default(''),
    phone: text('phone').notNull().default(''),
    previousId: uuid('previous_id'),
    closeReason: text('close_reason').notNull().default(''),
    /** the name support uses in this chat; every new chat gets its own */
    agentName: text('agent_name').notNull().default(''),
    adminUnread: integer('admin_unread').notNull().default(0),
    userUnread: integer('user_unread').notNull().default(0),
    lastAt: timestamp('last_at', { withTimezone: true }).notNull().defaultNow(),
    /** when it was last closed, for ordering the Closed list (newest first) */
    closedAt: timestamp('closed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  // A shopper may keep several chats open at once, one per problem.
  (t) => [
    index('support_threads_user_idx').on(t.userId, t.lastAt),
    index('support_threads_guest_idx').on(t.guestKey, t.lastAt),
    index('support_threads_last_idx').on(t.lastAt),
  ],
)

export const supportMessages = pgTable(
  'support_messages',
  {
    id: serial('id').primaryKey(),
    threadId: uuid('thread_id')
      .notNull()
      .references(() => supportThreads.id, { onDelete: 'cascade' }),
    fromAdmin: boolean('from_admin').notNull().default(false),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    /** the support name the reply was sent under */
    agentName: text('agent_name').notNull().default(''),
    body: text('body').notNull(),
    ...chatPhoto(),
    createdAt: createdAt(),
  },
  (t) => [index('support_messages_thread_idx').on(t.threadId, t.id)],
)

/* ------------------------------- Site settings ------------------------------ */

/** Small admin-managed settings stored as JSON: the home page layout, chat rules and so on. */
export const siteSettings = pgTable('site_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

/* ------------------------------ USDT payments ------------------------------ */
/*
 * Buyers pay USDT straight to the marketplace's own wallet; an admin then forwards
 * each seller's share. Amounts are whole millionths of a USDT ("units"), so nothing is rounded twice.
 */

/** waiting: nothing seen yet. review: money came, but not the exact amount. late: it came after the order was cancelled. */
export type PaymentState = 'waiting' | 'review' | 'paid' | 'late'
/** Why the last transaction a buyer pasted did not count. */
export type PaymentNote = '' | 'missing' | 'wrong' | 'old' | 'other' | 'dismissed'

export const payments = pgTable('usdt_payments', {
  id: id(),
  orderId: uuid('order_id')
    .notNull()
    .unique()
    .references(() => orders.id, { onDelete: 'cascade' }),
  /** Every order gets an amount of its own, and that is how a transfer is matched to it. */
  units: bigint('units', { mode: 'number' }).notNull().unique(),
  /** rupees for one USDT when the amount was set */
  rate: doublePrecision('rate').notNull(),
  /** where this buyer was told to send it */
  address: text('address').notNull(),
  /** the chain's height at that moment; older transfers can't be for this order */
  fromBlock: bigint('from_block', { mode: 'number' }).notNull(),
  state: text('state').$type<PaymentState>().notNull().default('waiting'),
  /** a transaction the buyer pasted that is still being checked */
  claim: text('claim'),
  claimedAt: timestamp('claimed_at', { withTimezone: true }),
  note: text('note').$type<PaymentNote>().notNull().default(''),
  /** the transfer that counted */
  txHash: text('tx_hash'),
  sender: text('sender'),
  received: bigint('received', { mode: 'number' }),
  createdAt: createdAt(),
  doneAt: timestamp('done_at', { withTimezone: true }),
}, (t) => [index('usdt_payments_tx_idx').on(t.txHash)])

/**
 * counted: it is the payment of its order. extra: the order had its money already, so it goes back to the buyer.
 * unknown: nobody can tell whose it is, an admin decides. ours: the admin said it is no buyer's money.
 */
export type ReceivedState = 'counted' | 'extra' | 'unknown' | 'ours'

/** Every USDT transfer that arrived where buyers pay. Each one counts once, whatever happens. */
export const received = pgTable(
  'usdt_received',
  {
    id: id(),
    txHash: text('tx_hash').notNull(),
    /** its place in the block; -1 for payments from before this list */
    logIndex: integer('log_index').notNull(),
    sender: text('sender').notNull(),
    address: text('address').notNull(),
    units: bigint('units', { mode: 'number' }).notNull(),
    state: text('state').$type<ReceivedState>().notNull(),
    /** whose it is; on an unknown one, the order whose buyer once said so */
    paymentId: uuid('payment_id').references(() => payments.id, { onDelete: 'set null' }),
    seenAt: timestamp('seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('usdt_received_transfer').on(t.txHash, t.logIndex), index('usdt_received_state_idx').on(t.state)],
)

/** due: owed. sending: the admin's wallet was asked to pay. sent: seen on the chain. */
export type PayoutState = 'due' | 'sending' | 'sent'

/** Money that has to leave the marketplace's wallet: a seller's share, or a refund. */
export const payouts = pgTable(
  'payouts',
  {
    id: id(),
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => payments.id),
    /** null when a whole payment goes back because it came too late */
    itemId: uuid('item_id')
      .unique()
      .references(() => orderItems.id),
    /** set when this sends back one transfer that came on top of a paid order */
    receivedId: uuid('received_id')
      .unique()
      .references(() => received.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    kind: text('kind').$type<'seller' | 'refund'>().notNull(),
    /** what is owed, before the network fee */
    units: bigint('units', { mode: 'number' }).notNull(),
    /** the network fee, taken off the receiver's money when sending starts */
    gas: bigint('gas', { mode: 'number' }).notNull().default(0),
    inr: integer('inr'),
    state: text('state').$type<PayoutState>().notNull().default('due'),
    /** copied when sending starts, so a wallet changed halfway doesn't matter */
    toAddress: text('to_address'),
    fromAddress: text('from_address'),
    startBlock: bigint('start_block', { mode: 'number' }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    txHash: text('tx_hash').unique(),
    /** the network fee in BNB (as text, in wei) and whether someone else paid it */
    feeWei: text('fee_wei'),
    sponsored: boolean('sponsored').notNull().default(false),
    failed: boolean('failed').notNull().default(false),
    sentBy: uuid('sent_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
  },
  (t) => [index('payouts_state_idx').on(t.state, t.createdAt), uniqueIndex('payouts_late_idx').on(t.paymentId).where(sql`${t.itemId} is null and ${t.receivedId} is null`)],
)

/** Where each person wants their USDT: sales and refunds. */
export const payoutWallets = pgTable('payout_wallets', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  address: text('address').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

/* ------------------------------ The site's own wallet ----------------------------- */

/**
 * Transfers the site signed itself. A row is written before the transfer goes out, and only that
 * same signed transfer is ever sent again, so a crash or a retry can't pay twice.
 *   pending -> done | failed (it ran and moved nothing) | dead (it can never run any more)
 */
export const walletSends = pgTable(
  'wallet_sends',
  {
    id: id(),
    /** null when the admin moved money out */
    payoutId: uuid('payout_id').references(() => payouts.id),
    fromAddress: text('from_address').notNull(),
    toAddress: text('to_address').notNull(),
    units: bigint('units', { mode: 'number' }).notNull(),
    nonce: integer('nonce').notNull(),
    raw: text('raw').notNull(),
    hash: text('hash').notNull().unique(),
    state: text('state').$type<'pending' | 'done' | 'failed' | 'dead'>().notNull().default('pending'),
    /** what the network took, in BNB (as text, in wei); a failed transfer costs too */
    feeWei: text('fee_wei'),
    sentBy: uuid('sent_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('wallet_sends_nonce').on(t.fromAddress, t.nonce).where(sql`${t.state} <> 'dead'`)],
)

/* ----------------------------------- Photos ---------------------------------- */

/**
 * Every picture this site has stored, so the admin can see whose it is and what is no longer used.
 * Where a picture is shown isn't kept here: that is looked up, so it can't go out of date.
 */
export const photos = pgTable(
  'photos',
  {
    /** the 32 letters and digits in its address */
    name: text('name').primaryKey(),
    url: text('url').notNull(),
    /** what it was uploaded as; empty when it was only found in the storage */
    kind: text('kind').$type<'' | 'product' | 'avatar' | 'cover' | 'banner' | 'chat'>().notNull().default(''),
    /** with its small copy */
    bytes: integer('bytes').notNull().default(0),
    /** who uploaded it; null for guests, deleted accounts and pictures that were only found */
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    /** chat photos: when it is removed by itself */
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    /** removing it failed; it is tried again from then on */
    retryAt: timestamp('retry_at', { withTimezone: true }),
  },
  (t) => [index('photos_expiry_idx').on(t.expiresAt).where(sql`${t.expiresAt} is not null`), index('photos_time_idx').on(t.createdAt)],
)

/* --------------------------------- The app -------------------------------- */

/** The Android app and the site: versions that are too old are asked to update. */
export const appPlatforms = pgTable('app_platforms', {
  platform: text('platform').$type<'android' | 'web'>().primaryKey(),
  minVersion: integer('min_version').notNull().default(0),
  blockedVersions: integer('blocked_versions').array().notNull().default([]),
  flags: jsonb('flags').notNull().default({}),
})

export const appReleases = pgTable('app_releases', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  platform: text('platform')
    .$type<'android' | 'web'>()
    .notNull()
    .references(() => appPlatforms.platform),
  versionCode: integer('version_code').notNull(),
  versionName: text('version_name').notNull(),
  notes: text('notes').notNull().default(''),
  downloadUrl: text('download_url').notNull().default(''),
  playUrl: text('play_url').notNull().default(''),
  createdAt: createdAt(),
})

/*
 * Chats, groups, channels and wallets have their own tables in the schemas "chat" and "wallet" (see migration 0023).
 * The chat server writes them; what this server needs from them is asked for in lib/order-chats.ts and lib/chat-rooms.ts.
 */
