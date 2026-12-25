import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { sql } from 'drizzle-orm'
import { rowsOf } from '../db/raw.js'

/*
 * Stands in for the chat server (written in C++) in tests: writes down what it is told, makes the chat of an order and keeps
 * what is written in it, with the same tables. Start it before anything else is imported: it sets where the chats are.
 */
export async function pretendChatServer() {
  const heard: { path: string; body: any }[] = []
  let next = 1000
  const id = () => String(++next)
  const http = createServer(async (req, res) => {
    const say = (status: number, data?: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(data && JSON.stringify(data))
    if (req.headers['x-internal-key'] !== process.env.IM_INTERNAL_KEY) return say(404, {})
    let text = ''
    for await (const part of req) text += part
    const body = JSON.parse(text || '{}')
    const path = req.url!.replace('/internal', '')
    heard.push({ path, body })
    const { db } = await import('../db/client.js')
    const room = /^\/rooms\/(\d+)\/messages$/.exec(path)?.[1]
    if (path === '/orders') {
      const chat = id()
      await db.execute(sql`insert into chat.chats (id, type) values (${chat}, 'group')`)
      await db.execute(sql`insert into chat.rooms (chat_id, title, about, is_public, invite_code, order_item_id) values (${chat}, ${body.title}, ${body.about}, false, ${'code-' + chat}, ${body.itemId})`)
      for (const user of body.members) await db.execute(sql`insert into chat.chat_members (chat_id, user_id) values (${chat}, ${user})`)
      return say(200, { chatId: chat })
    }
    if (room) return say(201, { id: await write(room, Buffer.from(body.ciphertext, 'base64').toString(), body.sender ?? '0') })
    say(204)
  })
  await new Promise<void>((done) => http.listen(0, '127.0.0.1', done))
  Object.assign(process.env, { IM_CHAT_URL: `http://127.0.0.1:${(http.address() as AddressInfo).port}`, IM_INTERNAL_KEY: 'test-only-key-0123456789-0123456789' })

  /** Someone writes in a chat. Without a sender it is the team. */
  async function write(chat: string, text: string, sender: string | number = 0) {
    const { db } = await import('../db/client.js')
    const message = id()
    await db.execute(sql`insert into chat.messages (chat_id, id, sender_id, sender_device_id, ciphertext) values (${chat}, ${message}, ${sender}, 0, decode(${Buffer.from(text).toString('base64')}, 'base64'))`)
    return message
  }

  /** A group or channel. The first of its people runs it. */
  async function room(title: string, people: number[], { kind = 'group', username = null as string | null, photo = null as string | null } = {}) {
    const { db } = await import('../db/client.js')
    const chat = id()
    await db.execute(sql`insert into chat.chats (id, type) values (${chat}, ${kind})`)
    const picture = photo && id()
    if (picture) await db.execute(sql`insert into chat.media (id, owner_id, storage_key, size) values (${picture}, ${people[0]}, ${photo}, 1)`)
    await db.execute(sql`insert into chat.rooms (chat_id, title, username, is_public, invite_code, photo_id) values (${chat}, ${title}, ${username}, ${username !== null}, ${'code-' + chat}, ${picture})`)
    for (const [i, user] of people.entries()) await db.execute(sql`insert into chat.chat_members (chat_id, user_id, role) values (${chat}, ${user}, ${i ? 'member' : 'owner'})`)
    return chat
  }

  /** A private chat of two. */
  async function dm(a: number, b: number) {
    const { db } = await import('../db/client.js')
    const chat = id()
    await db.execute(sql`insert into chat.chats (id, type) values (${chat}, 'dm')`)
    for (const user of [a, b]) await db.execute(sql`insert into chat.chat_members (chat_id, user_id) values (${chat}, ${user})`)
    await db.execute(sql`insert into chat.dm_pairs (user_low, user_high, chat_id) values (${Math.min(a, b)}, ${Math.max(a, b)}, ${chat})`)
    return chat
  }

  const rows = async <T>(q: ReturnType<typeof sql>) => {
    const { db } = await import('../db/client.js')
    return rowsOf<T>(await db.execute(q))
  }
  return { heard, write, room, dm, rows, close: () => http.close() }
}
