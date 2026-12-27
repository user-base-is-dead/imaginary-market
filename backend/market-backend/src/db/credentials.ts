import { sql } from 'drizzle-orm'
import { bigint, boolean, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'

/*
 * The credentials database: how people sign in, and where they are signed in. Nothing else belongs here, and nothing of this
 * is in the main database. The two can't point at each other, so lib/accounts.ts keeps them in step.
 */
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
export type SessionKind = 'shop' | 'admin'

export const accounts = pgTable('accounts', {
  /** the same id and number as in "users" of the main database */
  id: uuid('id').primaryKey(),
  uid: bigint('uid', { mode: 'number' }).notNull().unique(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  /** set once the owner types the code we emailed them; null until then */
  emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
  createdAt: createdAt(),
})

/** The one live email-verification code per account. Only its hash is stored. */
export const emailCodes = pgTable('email_codes', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => accounts.id, { onDelete: 'cascade' }),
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
      .references(() => accounts.id, { onDelete: 'cascade' }),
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
      .references(() => accounts.id, { onDelete: 'cascade' }),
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
