import { fail } from './http.js'

/**
 * Lets only so much happen at once; the rest waits its turn, first come first served. `quick` work goes before the other.
 * What is still waiting after `patience` gets an answer instead of a page that loads for ever.
 */
export function queue(room: number, patience = 25_000) {
  type Waiting = { size: number; start: () => void }
  const lines: [Waiting[], Waiting[]] = [[], []]
  let used = 0
  const next = () => {
    for (const line of lines)
      while (line.length) {
        // Something bigger than all the room still gets in, alone.
        if (used > 0 && used + line[0].size > room) return
        const w = line.shift()!
        used += w.size
        w.start()
      }
  }
  return async function run<T>(work: () => Promise<T>, { size = 1, quick = false } = {}): Promise<T> {
    const line = lines[quick ? 0 : 1]
    const inside = await new Promise<boolean>((resolve) => {
      const waiting: Waiting = { size, start: () => (clearTimeout(timer), resolve(true)) }
      const timer = setTimeout(() => {
        const at = line.indexOf(waiting)
        if (at < 0) return
        line.splice(at, 1)
        resolve(false)
        next()
      }, patience)
      line.push(waiting)
      next()
    })
    if (!inside) fail(503, 'Many photos are arriving right now. Try again in a moment.')
    try {
      return await work()
    } finally {
      used -= size
      next()
    }
  }
}
