export function dayKey(ms) {
    return new Date(ms).toDateString()
}

export function dayLabel(ms) {
    const day = new Date(ms)
    const today = new Date()
    if (day.toDateString() === today.toDateString()) return 'Today'
    const yesterday = new Date(today)
    yesterday.setDate(today.getDate() - 1)
    if (day.toDateString() === yesterday.toDateString()) return 'Yesterday'
    const sameYear = day.getFullYear() === today.getFullYear()
    return day.toLocaleDateString([], sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' })
}

/** For a list of chats: the time today, then the day, then the date. */
export function shortWhen(ms) {
    const day = new Date(ms)
    const midnight = new Date().setHours(0, 0, 0, 0)
    const days = Math.round((midnight - new Date(ms).setHours(0, 0, 0, 0)) / 86400000)
    if (days <= 0) return `${pad(day.getHours())}:${pad(day.getMinutes())}`
    if (days === 1) return 'Yesterday'
    if (days < 7) return day.toLocaleDateString('en-GB', { weekday: 'short' })
    if (day.getFullYear() === new Date().getFullYear()) return day.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
    return `${pad(day.getDate())}/${pad(day.getMonth() + 1)}/${String(day.getFullYear()).slice(2)}`
}

const pad = (value) => String(value).padStart(2, '0')

export function dateTime(ms) {
    const day = new Date(ms)
    return `${pad(day.getDate())}/${pad(day.getMonth() + 1)}/${String(day.getFullYear()).slice(2)} ${pad(day.getHours())}:${pad(day.getMinutes())}`
}
