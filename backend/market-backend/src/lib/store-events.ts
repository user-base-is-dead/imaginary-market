type Listener<T> = (data: T) => void

const userWatchers = new Map<string, Set<Listener<string>>>()
const adminWatchers = new Set<Listener<string>>()

export function watchStoreUser(userId: string, fn: Listener<string>) {
  const set = userWatchers.get(userId) ?? new Set()
  userWatchers.set(userId, set.add(fn))
  return () => {
    set.delete(fn)
    if (!set.size) userWatchers.delete(userId)
  }
}

export function notifyStoreUser(userId: string, payload: Record<string, unknown>) {
  const set = userWatchers.get(userId)
  if (!set?.size) return
  const data = JSON.stringify(payload)
  for (const fn of set) fn(data)
}

export function watchAdminEvents(fn: Listener<string>) {
  adminWatchers.add(fn)
  return () => adminWatchers.delete(fn)
}

export function notifyAdminEvents(kind: string) {
  if (!adminWatchers.size) return
  const data = JSON.stringify({ kind, at: Date.now() })
  for (const fn of adminWatchers) fn(data)
}
