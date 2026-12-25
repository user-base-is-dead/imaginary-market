import { sql } from 'drizzle-orm'
import { db } from '../db/client.js'
import { iso, rowsOf } from '../db/raw.js'
import { roomChanged } from './chat-server.js'
import { fail } from './http.js'

/*
 * Groups and channels people made, as far as this server has to do with them: the admin's list, closing one, and taking an
 * account that is deleted out of its chats.
 */
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

export interface AdminRoom {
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

/** Every group and channel: who runs it and how busy it is. What is said inside stays with its members. */
export async function adminRoomList() {
  return rowsOf<AdminRoom>(
    await db.execute(sql`
      select r.chat_id::text as id, c.type as kind, r.title as name, r.username, u.username as owner, r.closed_at is not null as closed,
        (select count(*)::int from chat.chat_members m where m.chat_id = r.chat_id and m.status = 'active') as people,
        said.n as messages, ${iso('coalesce(said.last, c.created_at)')} as "updatedAt"
      from chat.rooms r
      join chat.chats c on c.id = r.chat_id
      left join chat.chat_members o on o.chat_id = r.chat_id and o.role = 'owner'
      left join users u on u.uid = o.user_id
      left join lateral (
        select count(*)::int as n, max(m.created_at) as last from chat.messages m
        where m.chat_id in (select r.chat_id union select rc.chat_id from chat.room_channels rc where rc.room_id = r.chat_id)
      ) said on true
      where r.order_item_id is null
      order by coalesce(said.last, c.created_at) desc, r.chat_id desc
      limit 300`),
  )
}

/** In a closed group or channel nobody can write. What was said stays readable for its members. */
export async function closeRoom(id: string, closed: boolean) {
  const gone = !/^\d{1,19}$/.test(id) || BigInt(id) > 9223372036854775807n
  const [room] = gone
    ? []
    : rowsOf<{ id: string }>(
        await db.execute(sql`update chat.rooms set closed_at = ${closed ? sql`coalesce(closed_at, now())` : sql`null`} where chat_id = ${id}::bigint and order_item_id is null returning chat_id::text as id`),
      )
  if (!room) fail(404, 'Group not found')
  roomChanged(room.id)
}

/**
 * Takes an account out of its chats before it is deleted. A private chat without a word goes; others stay for the other
 * side. A group goes on under someone else in it, or ends with its last person. Answers which groups to tell, and whether
 * something of the account has to stay: chats others still have, messages it wrote, or a wallet.
 */
export async function leaveChats(tx: Tx, uid: number) {
  const rooms = rowsOf<{ id: string }>(await tx.execute(sql`select r.chat_id::text as id from chat.chat_members m join chat.rooms r on r.chat_id = m.chat_id where m.user_id = ${uid}`)).map((r) => r.id)
  await tx.execute(sql`
    delete from chat.chats c where c.id in (select chat_id from chat.dm_pairs where user_low = ${uid} or user_high = ${uid})
      and not exists (select 1 from chat.messages m where m.chat_id = c.id)`)
  // Whoever helped to run it comes first, then the highest role, then who is there the longest.
  await tx.execute(sql`
    update chat.chat_members cm set role = 'owner' from (
      select distinct on (o.chat_id) m.chat_id, m.user_id from chat.chat_members o
      join chat.rooms r on r.chat_id = o.chat_id
      join chat.chat_members m on m.chat_id = o.chat_id and m.user_id <> ${uid} and m.status = 'active'
      where o.user_id = ${uid} and o.role = 'owner'
      order by o.chat_id, m.role = 'admin' desc,
        (select min(rr.position) from chat.member_roles mr join chat.room_roles rr on rr.id = mr.role_id where mr.room_id = o.chat_id and mr.user_id = m.user_id) nulls last,
        m.joined_at, m.user_id
    ) heir where cm.chat_id = heir.chat_id and cm.user_id = heir.user_id`)
  const empty = sql`(
    select r.chat_id from chat.rooms r join chat.chat_members o on o.chat_id = r.chat_id and o.user_id = ${uid} and o.role = 'owner'
    where not exists (select 1 from chat.chat_members m where m.chat_id = r.chat_id and m.user_id <> ${uid} and m.status = 'active'))`
  await tx.execute(sql`delete from chat.chats where id in (select chat_id from chat.room_channels where chat_id <> room_id and room_id in ${empty})`)
  await tx.execute(sql`delete from chat.chats where id in ${empty}`)
  await tx.execute(sql`delete from chat.chat_members cm using chat.rooms r where r.chat_id = cm.chat_id and cm.user_id = ${uid}`)
  await tx.execute(sql`delete from chat.member_roles where user_id = ${uid}`)
  await tx.execute(sql`delete from chat.channel_overrides where target_type = 'member' and target_id = ${uid}`)
  await tx.execute(sql`delete from chat.media m where m.owner_id = ${uid} and not exists (select 1 from chat.rooms r where r.photo_id = m.id)`)
  const [{ stays }] = rowsOf<{ stays: boolean }>(
    await tx.execute(sql`select exists (select 1 from chat.dm_pairs where user_low = ${uid} or user_high = ${uid})
      or exists (select 1 from chat.messages where sender_id = ${uid})
      or exists (select 1 from chat.post_comments where user_id = ${uid})
      or exists (select 1 from chat.media where owner_id = ${uid})
      or exists (select 1 from wallet.wallets where user_id = ${uid})
      or exists (select 1 from wallet.wallet_keyrings where user_id = ${uid})
      or exists (select 1 from wallet.wallet_access where user_id = ${uid})
      or exists (select 1 from wallet.wallet_orders where user_id = ${uid})
      or exists (select 1 from wallet.wallet_contacts where user_id = ${uid}) as stays`),
  )
  return { rooms, stays }
}
