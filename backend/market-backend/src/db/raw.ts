import { sql } from 'drizzle-orm'

/** The rows of a hand-written query. PGlite answers { rows }, the postgres driver answers the array itself. */
export const rowsOf = <T>(r: unknown) => ((r as { rows?: T[] }).rows ?? r) as T[]

/** A time as pages get it. Hand-written queries give dates in whatever form the driver likes. */
export const iso = (column: string) => sql.raw(`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`)
