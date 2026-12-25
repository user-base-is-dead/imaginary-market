import { getSetting, setSetting } from '../lib/settings.js'
import { Hono } from 'hono'
import { and, desc, eq, inArray, isNotNull, lt, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from '../db/client.js'
import { env } from '../env.js'
import { requireAdmin, limit } from '../lib/auth.js'
import { body, fail, type AppEnv } from '../lib/http.js'
import { sendStaffMail } from '../lib/mail.js'
import { settle } from '../lib/orders.js'
import { adminOrderChats } from './order-chats.js'

const { mailbox: M, mailPolicy: P, mailImports: K, orders: O, orderItems: I, stores: S, users: U } = schema
const uuid = (id: string) => {
  if (!z.uuid().safeParse(id).success) fail(404, 'Not found')
  return id
}
const host = process.env.IMAP_HOST
const user = process.env.IMAP_USER || env.smtp?.user
const pass = process.env.IMAP_PASS || env.smtp?.pass
const imapReady = () => Boolean(host && user && pass)

/* ------------------------------ Trash cleanup ------------------------------ */

/**
 * Hours any message (Inbox, Sent, Archive, Starred or Trash) is kept, counted from
 * when it was sent or received; older ones are deleted for good. 0 = never.
 */
const retention = async () => (await db.select({ hours: P.hours }).from(P).where(eq(P.id, 1)))[0]?.hours ?? 0
const MAX_HOURS = 24 * 365

/** What the last automatic cleanup did, for the Retention panel. */
let lastCleanup: { at: string; removed: number; error: string | null } | null = null

async function openImap() {
  const { ImapFlow } = await import('imapflow')
  const imap = new ImapFlow({
    host: host!,
    port: Number(process.env.IMAP_PORT || 993),
    secure: true,
    auth: { user: user!, pass: pass! },
    logger: false,
    disableAutoIdle: true,
    socketTimeout: 30000,
  })
  imap.on('error', () => {})
  await imap.connect()
  return imap
}

/**
 * Deletes synced messages from the INBOX on the mail server (flag + expunge, so
 * they don't land in the server's own Trash). Returns the remote keys that are
 * gone there: deleted now, or no longer present.
 */
async function deleteOnServer(remotes: string[]) {
  const gone = new Set<string>()
  const mine = remotes.filter((r) => r.startsWith(`${host}:${user}:`))
  // Keys from another server or account can't be reached; treat them as local only.
  for (const r of remotes) if (!mine.includes(r)) gone.add(r)
  if (!mine.length) return gone
  const imap = await openImap()
  try {
    const box = await imap.mailboxOpen('INBOX')
    const byValidity = new Map<string, { uid: number; key: string }[]>()
    for (const key of mine) {
      const parts = key.split(':')
      const uid = Number(parts.at(-1))
      const validity = parts.at(-2)!
      byValidity.set(validity, [...(byValidity.get(validity) ?? []), { uid, key }])
    }
    for (const [validity, list] of byValidity) {
      // A different UIDVALIDITY means the server renumbered the mailbox: those UIDs point elsewhere now.
      if (validity !== String(box.uidValidity)) {
        list.forEach((m) => gone.add(m.key))
        continue
      }
      await imap.messageDelete(list.map((m) => m.uid).join(','), { uid: true })
      list.forEach((m) => gone.add(m.key))
    }
  } finally {
    await imap.logout().catch(() => imap.close())
  }
  return gone
}

/** Deletes trashed messages for good: on the mail server first, then here. Returns how many went. */
async function destroy(rows: { id: string; remote: string | null }[]) {
  const remotes = rows.map((r) => r.remote).filter((r): r is string => Boolean(r))
  const gone = remotes.length && imapReady() ? await deleteOnServer(remotes) : new Set(remotes)
  const ids = rows.filter((r) => !r.remote || gone.has(r.remote)).map((r) => r.id)
  if (ids.length) await db.delete(M).where(inArray(M.id, ids))
  return ids.length
}

let purging = false
export async function purgeTrash() {
  if (purging) return
  purging = true
  try {
    const hours = await retention()
    if (!hours) return
    const due = await db
      .select({ id: M.id, remote: M.remote })
      .from(M)
      .where(lt(M.createdAt, new Date(Date.now() - hours * 3_600_000)))
      .limit(500)
    if (!due.length) return
    try {
      lastCleanup = { at: new Date().toISOString(), removed: await destroy(due), error: null }
    } catch (e) {
      // Kept in Trash and retried next minute, so nothing is left on the server by mistake.
      lastCleanup = { at: new Date().toISOString(), removed: 0, error: 'Could not reach the mail server. Retrying every minute.' }
      throw e
    }
  } finally {
    purging = false
  }
}

let syncing = false
const syncPolicy = () => getSetting('mail-sync', { enabled: false })
let lastSync: { at: string; ok: boolean } | null = null
export async function syncMailbox() {
  if (imapReady() && !syncing && (await syncPolicy()).enabled) await sync()
}
async function sync() {
  if (!host || !user || !pass) fail(503, 'Configure IMAP first')
  if (syncing) fail(409, 'Sync already running')
  syncing = true
  try {
    const { ImapFlow } = await import('imapflow')
    const { simpleParser } = await import('mailparser')
    const imap = new ImapFlow({
      host,
      port: Number(process.env.IMAP_PORT || 993),
      secure: true,
      auth: { user, pass },
      logger: false,
      disableAutoIdle: true,
      socketTimeout: 30000,
    })
    imap.on('error', () => {})
    try {
      await imap.connect()
      const box = await imap.mailboxOpen('INBOX', { readOnly: true })
      let imported = 0,
        skipped = 0
      const list = box.exists ? await imap.fetchAll(Math.max(1, box.exists - 49) + ':*', { uid: true, size: true }) : []
      for (const msg of list) {
        const remote = [host, user, box.uidValidity, msg.uid].join(':')
        if ((await db.select().from(K).where(eq(K.remote, remote))).length) continue
        if (!msg.size || msg.size > 2000000) {
          skipped++
          continue
        }
        const content = await imap.fetchOne(String(msg.uid), { source: true }, { uid: true })
        if (!content || !content.source) continue
        const parsed = await simpleParser(content.source, { skipImageLinks: true, skipTextToHtml: true })
        const sender = parsed.from?.value[0]?.address
        if (!sender) {
          skipped++
          continue
        }
        await db.transaction(async (tx) => {
          if (!(await tx.insert(K).values({ remote }).onConflictDoNothing().returning()).length) return
          await tx.insert(M).values({
            remote,
            sender,
            recipient: user,
            body: (parsed.text || 'No text content').slice(0, 30000),
            subject: (parsed.subject || '(No subject)').slice(0, 250),
            messageId: parsed.messageId,
            parent: parsed.inReplyTo,
            createdAt: parsed.date || new Date(),
          })
          imported++
        })
      }
      lastSync = { at: new Date().toISOString(), ok: true }
      return { imported, skipped }
    } finally {
      imap.close()
    }
  } catch {
    lastSync = { at: new Date().toISOString(), ok: false }
    fail(503, 'Inbox sync failed. Check IMAP credentials and connection.')
  } finally {
    syncing = false
  }
}

export const workspace = new Hono<AppEnv>()
  .get('/mail', async (c) => {
    const rows = await db
      .select({
        id: M.id,
        sender: M.sender,
        recipient: M.recipient,
        subject: M.subject,
        seen: M.seen,
        starred: M.starred,
        sent: M.sent,
        archived: M.archived,
        deleted: M.deleted,
        createdAt: M.createdAt,
      })
      .from(M)
      .orderBy(desc(M.createdAt), M.id)
    return c.json({
      rows,
      autoSync: (await syncPolicy()).enabled,
      lastSync,
      hours: await retention(),
      lastCleanup,
      smtp: !!env.smtp,
      imap: imapReady(),
      from: env.smtp?.from || '',
    })
  })
  .get('/mail/:id', async (c) => {
    const [mail] = await db
      .select({ body: M.body })
      .from(M)
      .where(eq(M.id, uuid(c.req.param('id'))))
    if (!mail) fail(404, 'Message unavailable')
    return c.json(mail)
  })
  .post('/mail/sync', async (c) => {
    limit('sync:' + requireAdmin(c).id, 6, 60000)
    return c.json(await sync())
  })
  .post('/mail/auto-sync', async (c) => {
    const { enabled } = await body(c, z.object({ enabled: z.boolean() }))
    if (enabled && !imapReady()) fail(503, 'Configure IMAP first')
    return c.json(await setSetting('mail-sync', { enabled }))
  })
  .post('/mail/bulk', async (c) => {
    const { ids, action } = await body(
      c,
      z.object({ ids: z.array(z.uuid()).min(1).max(100), action: z.enum(['read', 'unread', 'trash', 'restore', 'archive']) }),
    )
    const fields =
      action === 'archive'
        ? { archived: true }
        : action === 'trash' || action === 'restore'
          ? { deleted: action === 'trash' ? new Date() : null }
          : { seen: action === 'read' }
    const result = await db.update(M).set(fields).where(inArray(M.id, ids)).returning({ id: M.id })
    return c.json({ updated: result.length })
  })
  .post('/mail/policy', async (c) => {
    const { hours } = await body(c, z.object({ hours: z.number().int().min(0).max(MAX_HOURS) }))
    await db.insert(P).values({ id: 1, hours }).onConflictDoUpdate({ target: P.id, set: { hours } })
    // Apply it straight away instead of waiting for the next minute.
    await purgeTrash().catch(() => {})
    return c.json({ hours, lastCleanup })
  })
  /** Delete messages in Trash for good right now: all of them, or the ids given. */
  .post('/mail/trash/delete', async (c) => {
    limit('purge:' + requireAdmin(c).id, 20, 60000)
    const { ids } = await body(c, z.object({ ids: z.array(z.uuid()).max(500).optional() }))
    const rows = await db
      .select({ id: M.id, remote: M.remote })
      .from(M)
      .where(
        and(isNotNull(M.deleted), ids ? inArray(M.id, ids.length ? ids : ['00000000-0000-0000-0000-000000000000']) : undefined),
      )
    if (!rows.length) return c.json({ removed: 0 })
    let removed: number
    try {
      removed = await destroy(rows)
    } catch {
      fail(503, 'Could not reach the mail server, so nothing was deleted. Try again.')
    }
    return c.json({ removed })
  })
  .post('/mail/send', async (c) => {
    limit('mail:' + requireAdmin(c).id, 20, 60000)
    const input = await body(
      c,
      z.object({
        to: z.email().max(254),
        subject: z
          .string()
          .trim()
          .min(1)
          .max(300)
          .regex(/^[^\r\n]+$/),
        text: z.string().trim().min(1).max(30000),
        reply: z.uuid().optional(),
      }),
    )
    if (!env.smtp) fail(503, 'SMTP is not configured')
    const parent = input.reply ? (await db.select().from(M).where(eq(M.id, input.reply)))[0] : undefined
    if (input.reply && (!parent || parent.sent || parent.sender !== input.to)) fail(422, 'Invalid reply recipient')
    const ref = parent?.messageId?.match(/^<[^<>\s]+>$/)?.[0]
    let messageId: string
    try {
      messageId = await sendStaffMail(input.to, input.subject, input.text, ref)
    } catch {
      fail(503, 'SMTP did not confirm delivery. Check the mailbox before retrying.')
    }
    try {
      await db.insert(M).values({
        sender: env.smtp.from,
        recipient: input.to,
        subject: input.subject,
        body: input.text,
        sent: true,
        seen: true,
        parent: ref,
        messageId,
      })
    } catch {
      fail(503, 'SMTP accepted the message but saving the sent copy failed. Do not resend.')
    }
    return c.json({ ok: true })
  })
  .post('/mail/:id', async (c) => {
    const { deleted, ...fields } = await body(
      c,
      z
        .object({
          deleted: z.boolean().optional(),
          seen: z.boolean().optional(),
          starred: z.boolean().optional(),
          archived: z.boolean().optional(),
        })
        .refine((x) => Object.keys(x).length > 0),
    )
    const result = await db
      .update(M)
      .set({ ...fields, ...(deleted === undefined ? {} : { deleted: deleted ? new Date() : null }) })
      .where(eq(M.id, uuid(c.req.param('id'))))
      .returning({ id: M.id })
    if (!result.length) fail(404, 'Message unavailable')
    return c.json({ ok: true })
  })
  .get('/escrow', async (c) => {
    const rows = await db
      .select({
        id: I.id,
        code: O.code,
        title: I.title,
        store: S.name,
        status: I.status,
        total: sql<number>`${I.qty}*${I.price}`,
        checkNote: O.checkNote,
        buyer: U.username,
        /** both sides together */
        fees: sql<number>`2*(${I.fee}+${I.escrowFee})`,
        buyerPaid: sql<number>`${I.qty}*${I.price}+${I.fee}+${I.escrowFee}`,
        payout: sql<number>`${I.qty}*${I.price}-${I.fee}-${I.escrowFee}`,
        escrow: I.escrow,
        releaseAt: I.releaseAt,
        disputeReason: I.disputeReason,
        settleNote: I.settleNote,
        settledAt: I.settledAt,
        deliveryNote: I.deliveryNote,
        paidAt: O.paidAt,
        count: sql<number>`(select count(*)::int from chat.messages cm join chat.rooms cr on cr.chat_id = cm.chat_id where cr.order_item_id = ${I.id})`,
      })
      .from(I)
      .innerJoin(O, eq(O.id, I.orderId))
      .innerJoin(S, eq(S.id, I.storeId))
      .innerJoin(U, eq(U.id, O.buyerId))
      // direct buys have nothing to decide; they are under Orders
      .where(and(eq(O.status, 'paid'), eq(O.mode, 'escrow')))
      .orderBy(sql`(${I.escrow} is not distinct from 'disputed') desc`, sql`coalesce((select max(cm.created_at) from chat.messages cm join chat.rooms cr on cr.chat_id = cm.chat_id where cr.order_item_id = ${I.id}), ${O.paidAt}) desc`)
    return c.json({ rows })
  })
  /** The admin's decision on held money: to the seller, or back to the buyer. Both sides see the note. */
  .post('/escrow/:id/settle', async (c) => {
    const { decision, note } = await body(
      c,
      z.object({ decision: z.enum(['release', 'refund']), note: z.string().trim().min(5, 'Explain the decision; buyer and seller both see it').max(1000) }),
    )
    if (!(await settle(uuid(c.req.param('id')), ['held', 'disputed'], decision === 'release' ? 'released' : 'refunded', note))) fail(409, 'This payment is already settled')
    return c.json({ ok: true })
  })
workspace.route('/order-chats', adminOrderChats)
