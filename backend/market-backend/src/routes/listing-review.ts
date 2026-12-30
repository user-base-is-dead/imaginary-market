import { adminAction } from '../lib/admin-action.js'
import { Hono } from 'hono'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '../db/client.js'
import { iso, rowsOf } from '../db/raw.js'
import { requireUser, requireAdmin, limit } from '../lib/auth.js'
import { body, fail, type AppEnv } from '../lib/http.js'
import { categoryExists } from '../lib/categories.js'

function uuid(value: string) {
  if (!z.uuid().safeParse(value).success) fail(404, 'Listing unavailable')
  return value
}
const note = z.string().trim().min(1).max(2000)
const decision = z.object({
  approve: z.boolean(),
  version: z.number().int(),
  message: z.string().trim().max(2000),
})
type Target = {
  owner_id: string
  title: string
  category: string
  review_version: number
  review_state: string
  status: string
  description: string
  store_status: string
}
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
async function target(tx: Tx, id: string, owner?: string) {
  const [p] = rowsOf<Target>(
    await tx.execute(sql`select p.*,s.owner_id,s.status as store_status from products p join stores s on s.id=p.store_id
    where p.id=${id} and not retired ${owner ? sql`and s.owner_id=${owner}` : sql``} for update of p`),
  )
  if (!p) fail(404, 'Listing unavailable')
  return p
}
async function add(tx: Tx, id: string, author: string, staff: boolean, message: string, p: Target, action = true) {
  await tx.execute(sql`insert into listing_messages(product_id,author,staff,message) values(${id},${author},${staff},${message})`)
  if (staff)
    await tx.execute(sql`insert into activity_log(recipient,actor,subject,target,detail,kind)
    values(${p.owner_id},${author},${p.title},${id},${'Listing review · ' + message},${action ? 'action' : 'activity'})`)
}
export function conversation(staff: boolean) {
  const actor = staff ? requireAdmin : requireUser
  return new Hono<AppEnv>()
    .get('/:id', async (c) => {
      const user = actor(c)
      const id = uuid(c.req.param('id'))
      const messages = await db.transaction(async (tx) => {
        await target(tx, id, staff ? undefined : user.id)
        return rowsOf(await tx.execute(sql`select id,staff,message,at from listing_messages where product_id=${id} order by id desc limit 100`)).reverse()
      })
      return c.json({ messages })
    })
    .post('/:id', async (c) => {
      const user = actor(c)
      limit('review-chat:' + user.id, 60, 60_000)
      const id = uuid(c.req.param('id'))
      const { message } = await body(c, z.object({ message: note }))
      await db.transaction(async (tx) => {
        const p = await target(tx, id, staff ? undefined : user.id)
        if (p.review_state === 'new') fail(409, 'Submit the listing first')
        await add(tx, id, user.id, staff, message, p)
      })
      return c.json({ ok: true })
    })
}

export const reviewAdmin = new Hono<AppEnv>()
  .route('/messages', conversation(true))
  .get('/', async (c) => {
    requireAdmin(c)
    const q = '%' + (c.req.query('q') ?? '').trim().slice(0, 100) + '%'
    const offset = Math.max(0, Number.parseInt(c.req.query('offset') ?? '0') || 0)
    const rows = rowsOf(
      await db.execute(sql`select p.id,p.title,p.category,p.brand,p.description,p.delivery,p.eta,p.region,p.platform,p.image,
      p.review_version,p.review_state,p.status,s.name as store,s.slug,u.username,
      (select json_agg(json_build_object('label',label,'price',price,'stock',stock) order by position) from variants where product_id=p.id and not archived) as options,
      (select staff from listing_messages where product_id=p.id order by id desc limit 1) as last_staff
      from products p join stores s on p.store_id=s.id join users u on s.owner_id=u.id
      where not retired and (p.review_state<>'new' or p.status='active') and concat_ws(' ',p.title,p.category,s.name,u.username,p.review_state) ilike ${q}
      order by (p.review_state='pending') desc,last_staff asc nulls last,p.updated_at desc,p.id limit 50 offset ${offset}`),
    )
    return c.json({ rows })
  })
  .post('/:id', async (c) => {
    const user = requireAdmin(c)
    const id = uuid(c.req.param('id'))
    const d = await body(c, decision)
    if (!d.approve && !d.message) fail(422, 'Tell the seller what needs to change')
    const [row] = rowsOf<{ category: string }>(await db.execute(sql`select category from products where id=${id}`))
    if (d.approve && (!row || !(await categoryExists(row.category)))) fail(422, 'Category no longer exists')
    await adminAction(user.id, async (tx) => {
      const p = await target(tx, id)
      if (p.review_version !== d.version || p.review_state !== 'pending' || p.status !== 'draft') fail(409, 'Listing changed. Refresh before deciding.')
      if (d.approve && (!p.description.trim() || p.store_status !== 'approved' || row.category !== p.category))
        fail(409, 'Check the store, description and category')
      await tx.execute(sql`update products set review_state=${d.approve ? 'approved' : 'changes'},review_version=review_version+1,
        status=${d.approve ? 'active' : 'draft'},updated_at=now() where id=${id}`)
      await add(tx, id, user.id, true, d.message || 'Approved and published', p, !d.approve)
    })
    return c.json({ ok: true })
  })
  .get('/activity', async (c) => {
    requireAdmin(c)
    const q = '%' + (c.req.query('q') ?? '').trim().slice(0, 100) + '%'
    const before = c.req.query('before')
    const rows = rowsOf(
      await db.execute(sql`select a.*,u.username,staff.username as moderator from activity_log a left join users staff on staff.id=a.actor left join users u on u.id=a.recipient
      where a.kind <> 'product_release' and concat_ws(' ',u.username,a.recipient,a.subject,a.detail,a.target) ilike ${q}
      ${before && /^\d+$/.test(before) ? sql`and a.id<${before}` : sql``} order by a.id desc limit 100`),
    )
    return c.json({ rows })
  })

// Existing account and store triggers also write legacy activity rows. Keep the
// same classification for reads and acknowledgements, including older history.
const section = sql`case
  when a.kind='product_release' then 'stores'
  when a.kind='action' or (a.recipient=a.target and (a.actor is not null or a.detail like '%Chat muted%' or a.detail like '%Account suspended%')) or a.detail like '%New store application message%'
    or a.detail like '%→ suspended%' or a.detail like '%→ rejected%' or a.detail like '%→ hidden%'
    then 'actions'
  else 'updates' end`

export const notices = new Hono<AppEnv>()
  .get('/', async (c) => {
    const user = requireUser(c)
    c.header('Cache-Control', 'private, no-store')
    const rows = rowsOf(await db.execute(sql`
      with inbox as (
        select a.*, ${section} as section from activity_log a where a.recipient=${user.id}
      ), ranked as (
        select *,row_number() over(partition by section order by id desc) as position from inbox
      )
      select a.id,a.kind,a.section,a.subject,a.detail,${iso('a.at')} as at,a.seen,a.target,
        case when s.owner_id=a.recipient and a.kind<>'product_release' then p.store_id end as store_id,
        own.id as own_store,
        coalesce(own.status='approved' and a.section='actions',false) as store_chat,
        case when a.kind='product_release' and p.status='active' and s.status='approved'
          and exists (select 1 from variants v where v.product_id=p.id and not v.archived)
          then p.slug end as product_slug
      from ranked a
      left join products p on p.id=a.target and not p.retired
      left join stores s on s.id=p.store_id
      left join stores own on own.id=a.target and own.owner_id=a.recipient and own.status<>'closed'
      where a.position <= 50 order by a.id desc`))
    return c.json({ rows })
  })
  .post('/', async (c) => {
    const user = requireUser(c)
    const input = await body(c, z.object({
      through: z.string().regex(/^\d{1,19}$/),
      section: z.enum(['actions', 'stores', 'updates']).optional(),
    }))
    await db.execute(sql`update activity_log a set seen=true where a.recipient=${user.id}
      and a.id<=${input.through} and not a.seen
      ${input.section ? sql`and (${section})=${input.section}` : sql``}`)
    return c.json({ ok: true })
  })
