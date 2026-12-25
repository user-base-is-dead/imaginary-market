import { z } from 'zod'

/*
 * When support shows as online. Either an admin switches it by hand, or it
 * follows a daily schedule. The service hours can be shown to shoppers in both cases.
 * All times are India time, which has no daylight saving.
 */
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 08:00')
export const supportSchema = z
  .object({
    mode: z.enum(['manual', 'auto']),
    /** used in manual mode */
    online: z.boolean(),
    from: clock,
    to: clock,
    /** when replies start each day, e.g. half an hour after opening */
    repliesFrom: clock,
    showHours: z.boolean(),
  })
  .refine((v) => v.from !== v.to, { message: 'Opening and closing time can’t be the same', path: ['to'] })
  .refine((v) => within(v.repliesFrom, v.from, v.to), { message: 'Replies must start between opening and closing time', path: ['repliesFrom'] })
export type SupportSettings = z.infer<typeof supportSchema>
export const DEFAULT_SUPPORT: SupportSettings = { mode: 'manual', online: false, from: '08:00', to: '21:00', repliesFrom: '08:30', showHours: true }

/** from is included, to is not. Works for hours that pass midnight, like 20:00 to 02:00. */
export function within(at: string, from: string, to: string) {
  return from < to ? at >= from && at < to : at >= from || at < to
}

const indiaClock = (now: Date) => new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(11, 16)

export function supportStatus(s: SupportSettings, now = new Date()) {
  const online = s.mode === 'auto' ? within(indiaClock(now), s.from, s.to) : s.online
  // A schedule is a promise about when to expect a reply, so away messages may always use it.
  const hours = s.showHours || s.mode === 'auto' ? { from: s.from, to: s.to, repliesFrom: s.repliesFrom } : null
  return { online, showHours: s.showHours, hours }
}
