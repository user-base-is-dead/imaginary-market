import { adminAction } from '../lib/admin-action.js'
import { Hono } from 'hono'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '../db/client.js'
import { iso, rowsOf } from '../db/raw.js'
import { requireUser, requireAdmin } from '../lib/auth.js'
import { changed, closeTicket } from '../lib/tickets.js'
import { body, fail, type AppEnv } from '../lib/http.js'
import { categoryExists } from '../lib/categories.js'

function uuid(value: string) {
  if (!z.uuid().safeParse(value).success) fail(404, 'Listing unavailable')
  return value
}
const decision = z.object({
  approve: z.boolean(),
  version: z.number().int(),
  /** the reason; the seller sees it. It may be left out. */
  message: z.string().trim().max(500).default(''),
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
async function target(tx: Tx, id: string) {
  const [p] = rowsOf<Target>(
    await tx.execute(sql`select p.*,s.owner_id,s.status as store_status from products p join stores s on s.id=p.store_id
    where p.id=${id} and not retired for update of p`),
  )
  if (!p) fail(404, 'Listing unavailable')
  return p
}

export const reviewAdmin = new Hono<AppEnv>()
  /** What the ticket is about, as it stands now. */
  .get('/item/:id', async (c) => {
    requireAdmin(c)
    const [listing] = rowsOf(
      await db.execute(sql`select p.id,p.title,p.category,p.brand,p.description,p.delivery,p.eta,p.region,p.platform,p.image,p.images,
      p.review_version,p.review_state,p.status,s.name as store,s.slug,u.username,
      (select json_agg(json_build_object('label',label,'price',price,'stock',stock) order by position) from variants where product_id=p.id and not archived) as options
      from products p join stores s on p.store_id=s.id join users u on s.owner_id=u.id
      where not retired and p.id=${uuid(c.req.param('id'))}`),
    )
    return c.json({ listing: listing ?? null })
  })
  .post('/:id', async (c) => {
    const user = requireAdmin(c)
    const id = uuid(c.req.param('id'))
    const d = await body(c, decision)
    const [row] = rowsOf<{ category: string }>(await db.execute(sql`select category from products where id=${id}`))
    if (d.approve && (!row || !(await categoryExists(row.category)))) fail(422, 'Category no longer exists')
    const ticket = await adminAction(user.id, async (tx) => {
      const p = await target(tx, id)
      if (p.review_version !== d.version || p.review_state !== 'pending' || p.status !== 'draft') fail(409, 'Listing changed. Refresh before deciding.')
      if (d.approve && (!p.description.trim() || p.store_status !== 'approved' || row.category !== p.category))
        fail(409, 'Check the store, description and category')
      await tx.execute(sql`update products set review_state=${d.approve ? 'approved' : 'changes'},review_version=review_version+1,
        status=${d.approve ? 'active' : 'draft'},updated_at=now() where id=${id}`)
      const said = d.message || (d.approve ? 'Approved and published' : 'Declined')
      await tx.execute(sql`insert into activity_log(recipient,actor,subject,target,detail,kind)
        values(${p.owner_id},${user.id},${p.title},${id},${'Listing review · ' + said},${d.approve ? 'activity' : 'action'})`)
      return closeTicket(tx, 'listing', id, d.approve ? 'approved' : 'declined', d.message)
    })
    changed(ticket)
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
