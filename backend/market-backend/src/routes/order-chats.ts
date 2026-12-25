import { Hono } from 'hono'
import { z } from 'zod'
import { limit, requireAdmin } from '../lib/auth.js'
import { writeInChat } from '../lib/chat-server.js'
import { body, fail, type AppEnv } from '../lib/http.js'
import { adminOrderChats as list, orderChat, readOrderChat } from '../lib/order-chats.js'

const item = (v: string) => {
  if (!z.uuid().safeParse(v).success) fail(404, 'Chat not found')
  return v
}
/** A message's number. They are too long for a JavaScript number, so they stay text. */
const message = z.string().regex(/^\d{1,18}$/).optional().catch(undefined)

/** The admin side of order chats: /api/admin/order-chats. The id is the bought item's. */
export const adminOrderChats = new Hono<AppEnv>()
  .use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })
  .get('/', async (c) => c.json({ chats: await list(requireAdmin(c).id) }))
  .get('/:item', async (c) => {
    const { after, before } = z.object({ after: message, before: message }).parse(c.req.query())
    return c.json({ messages: await readOrderChat(item(c.req.param('item')), requireAdmin(c).id, { after, before }) })
  })
  .post('/:item', async (c) => {
    const admin = requireAdmin(c)
    const { text } = await body(c, z.object({ text: z.string().trim().min(1, 'Type a message').max(4000, 'Keep it under 4000 characters') }))
    limit('order-chat:' + admin.id, 60, 60_000)
    return c.json({ id: await writeInChat(await orderChat(item(c.req.param('item')), 'staff'), text) }, 201)
  })
