import type { Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { ZodType } from 'zod'
import type { User } from './auth.js'

export type AppEnv = { Variables: { user: User | null; admin: User | null } }

export function fail(status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 422 | 429 | 503, message: string): never {
  throw new HTTPException(status, { res: Response.json({ error: message }, { status }) })
}

/** Parses the JSON body with a zod schema; answers 422 with the first problem. */
export async function body<T>(c: Context, schema: ZodType<T>): Promise<T> {
  let raw: unknown
  try {
    raw = await c.req.json()
  } catch {
    fail(400, 'Request body must be JSON')
  }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const where = issue.path.length ? `${issue.path.join('.')}: ` : ''
    fail(422, `${where}${issue.message}`)
  }
  return parsed.data
}

export function slugify(s: string) {
  return (
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'item'
  )
}

export const offPct = (price: number, mrp: number) => (mrp > price ? Math.round((1 - price / mrp) * 100) : 0)
