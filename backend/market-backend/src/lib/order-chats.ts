import { and, eq, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { db, schema } from '../db/client.js'
import { iso, rowsOf } from '../db/raw.js'
import { makeOrderChat, writeInChat } from './chat-server.js'
import { fail } from './http.js'

/*
 * The chat of a bought item is a group with its buyer and its seller, among all their other chats. The team isn't listed in
 * it, but can read it and answer as "Imaginary Market", in the admin panel.
 */
const { users: U, orderItems: I, orders: O, stores: S } = schema

/** Messages are kept the way the chat server gets them. Bytes that aren't text become a question mark, not an error. */
const words = (base64: string | null) => (base64 ? Buffer.from(base64, 'base64').toString('utf8') : '')

/** What a paid item's chat needs to know, or null. */
async function dealOf(itemId: string) {
  const buyer = alias(U, 'buyer')
  const seller = alias(U, 'seller')
  const [row] = await db
    .select({ title: I.title, code: O.code, store: S.name, buyerId: O.buyerId, sellerId: S.ownerId, buyer: buyer.uid, seller: seller.uid })
    .from(I)
    .innerJoin(O, eq(O.id, I.orderId))
    .innerJoin(S, eq(S.id, I.storeId))
    .innerJoin(buyer, eq(buyer.id, O.buyerId))
    .innerJoin(seller, eq(seller.id, S.ownerId))
    .where(and(eq(I.id, itemId), eq(O.status, 'paid')))
  return row ?? null
}

const chatOf = async (itemId: string) =>
  rowsOf<{ id: string }>(await db.execute(sql`select chat_id::text as id from chat.rooms where order_item_id = ${itemId}`))[0]?.id ?? null

/** Which order a chat is about and where the person asking finds it. */
export async function orderOfChat(itemId: string, asker: string) {
  const deal = await dealOf(itemId)
  if (!deal || (asker !== deal.buyerId && asker !== deal.sellerId)) fail(404, 'Paid order item not found')
  const buyer = asker === deal.buyerId
  return { code: deal.code, side: buyer ? 'buyer' : 'seller', link: buyer ? '/orders/' + deal.code : '/sell/orders' }
}

/** The chat of a paid item. The first one to ask makes it, with buyer and seller already in. */
export async function orderChat(itemId: string, asker: string | 'staff') {
  const deal = await dealOf(itemId)
  if (!deal || (asker !== 'staff' && asker !== deal.buyerId && asker !== deal.sellerId)) fail(404, 'Paid order item not found')
  return (
    (await chatOf(itemId)) ??
    (await makeOrderChat({
      itemId,
      title: deal.title.length > 64 ? deal.title.slice(0, 63).trimEnd() + '…' : deal.title,
      about: `Order ${deal.code} from ${deal.store}. The Imaginary Market team can read this chat and answer in it.`,
      members: [...new Set([deal.buyer, deal.seller])],
    }))
  )
}

/** Puts words of the buyer into the chat, such as the reason of a dispute. */
export async function writeAsBuyer(itemId: string, buyerId: string, text: string) {
  const [me] = await db.select({ uid: U.uid }).from(U).where(eq(U.id, buyerId))
  await writeInChat(await orderChat(itemId, buyerId), text, me.uid)
}

/** Unread for one admin in the chat "r" of the outer query. A chat no admin has looked at counts as one. */
const adminUnread = (adminId: string) => sql`(
  select greatest(count(m.id)::int, case when seen.chat_id is null then 1 else 0 end)
  from (select 1) one
  left join chat.channel_reads seen on seen.chat_id = r.chat_id and seen.user_id = (select uid from users where id = ${adminId})
  left join chat.messages m on m.chat_id = r.chat_id and m.id > coalesce(seen.last_read_message_id, 0) and m.sender_id <> 0
  group by seen.chat_id)`
export const adminUnreadTotal = (adminId: string) => sql`(select coalesce(sum(${adminUnread(adminId)}), 0)::int from chat.rooms r where r.order_item_id is not null)`
/** Moves with every new message, so the admin panel knows when to load again. */
export const lastOrderMessage = sql`(select coalesce(extract(epoch from max(m.created_at)) * 1000, 0)::float8 from chat.messages m join chat.rooms r on r.chat_id = m.chat_id where r.order_item_id is not null)`

export interface AdminOrderChat {
  id: string
  code: string
  title: string
  mode: string
  itemId: string
  state: string | null
  status: string
  store: string
  slug: string
  buyer: string
  unread: number
  last: string | null
  updatedAt: string
}

/** Every order chat, for the admin panel, the latest first. */
export async function adminOrderChats(adminId: string) {
  const rows = rowsOf<AdminOrderChat>(
    await db.execute(sql`
      select r.chat_id::text as id, o.code, i.title, o.mode, i.id as "itemId", i.escrow as state, i.status, s.name as store, s.slug, b.username as buyer,
        ${adminUnread(adminId)} as unread, encode(l.ciphertext, 'base64') as last, ${iso('coalesce(l.created_at, c.created_at)')} as "updatedAt"
      from chat.rooms r
      join chat.chats c on c.id = r.chat_id
      join order_items i on i.id = r.order_item_id
      join orders o on o.id = i.order_id
      join stores s on s.id = i.store_id
      join users b on b.id = o.buyer_id
      left join lateral (select ciphertext, created_at from chat.messages m where m.chat_id = r.chat_id order by m.id desc limit 1) l on true
      order by coalesce(l.created_at, c.created_at) desc, r.chat_id desc
      limit 300`),
  )
  return rows.map((r) => ({ ...r, last: r.last === null ? null : words(r.last).slice(0, 120) }))
}

/** After a message, before one, or the latest 60. Everything up to now then counts as seen by this admin. */
export async function readOrderChat(itemId: string, adminId: string, { after, before }: { after?: string; before?: string }) {
  const chat = await chatOf(itemId)
  if (!chat) return []
  const where = after ? sql`and m.id > ${after}::bigint` : before ? sql`and m.id < ${before}::bigint` : sql``
  const rows = rowsOf<{ id: string; text: string | null; role: 'admin' | 'buyer' | 'seller'; user: string | null; photo: string | null; edited: boolean; createdAt: string }>(
    await db.execute(sql`
      select m.id::text as id, encode(m.ciphertext, 'base64') as text, m.edited_at is not null as edited, ${iso('m.created_at')} as "createdAt",
        case when m.sender_id = 0 then 'admin' when m.sender_id = b.uid then 'buyer' else 'seller' end as role,
        case when u.deleted_at is null then u.username end as "user", u.avatar as photo
      from chat.messages m
      join chat.rooms r on r.chat_id = m.chat_id
      join order_items i on i.id = r.order_item_id
      join orders o on o.id = i.order_id
      join users b on b.id = o.buyer_id
      left join users u on u.uid = m.sender_id
      where m.chat_id = ${chat}::bigint and m.deleted_at is null ${where}
      order by m.id ${after ? sql`asc` : sql`desc`}
      limit ${after ? 200 : 60}`),
  )
  if (!after || rows.length)
    await db.execute(sql`
      insert into chat.channel_reads (chat_id, user_id, last_read_message_id)
      select ${chat}::bigint, uid, coalesce((select max(id) from chat.messages where chat_id = ${chat}::bigint), 0) from users where id = ${adminId}
      on conflict (chat_id, user_id) do update set last_read_message_id = excluded.last_read_message_id`)
  return (after ? rows : rows.reverse()).map(({ text, ...m }) => ({ ...m, body: words(text) }))
}
