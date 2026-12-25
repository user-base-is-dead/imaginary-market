/*
 * Shop times show in the viewer's own time zone. Privacy browsers report UTC instead of
 * the real one; then India time is used and clock times say so. UTC is never shown.
 */

const HIDDEN = ['UTC', 'GMT', 'UCT', 'Zulu', 'Universal', 'Etc/UTC', 'Etc/GMT', 'Etc/UCT', 'Etc/Unknown']
const INDIA = 'Asia/Kolkata'

function detect() {
  try {
    const found = Intl.DateTimeFormat().resolvedOptions().timeZone
    return found && !HIDDEN.includes(found) ? found : null
  } catch {
    return null
  }
}

const own = detect()
/** The time zone to format with. */
export const zone = own ?? INDIA
/** Goes after a clock time when the viewer's zone is unknown. */
export const zoneMark = own ? '' : ' IST'

/** "YYYY-MM-DD" of a moment in a zone. */
const dayIn = (timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
const day = dayIn(zone)
const indiaDay = dayIn(INDIA)
const time = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

export const sameDay = (a: string | number | Date, b: string | number | Date) => day.format(new Date(a)) === day.format(new Date(b))

/** An India clock time such as "08:30", today, as "HH:MM" in `zone`. */
export const fromIndia = (hhmm: string) => time.format(new Date(`${indiaDay.format(new Date())}T${hhmm}:00+05:30`))
