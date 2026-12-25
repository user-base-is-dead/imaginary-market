/* What each step of this tab's history shows. The router numbers the steps itself; chats and the wallet add steps of their
   own (an open chat, an open coin), so they keep the numbers going with these. Nothing here needs the router: the wallet
   also runs alone inside the Android app. */
const TRAIL = 'im-trail'

export function readTrail(): (string | null)[] {
  try {
    return JSON.parse(sessionStorage.getItem(TRAIL) ?? '[]')
  } catch {
    return []
  }
}

/** The step we are on in this tab. The router keeps it, also over a reload. */
export const step = (): number => window.history.state?.idx ?? 0

export function saveTrail(trail: (string | null)[]) {
  try {
    sessionStorage.setItem(TRAIL, JSON.stringify(trail))
  } catch {
    /* storage blocked: Back goes one step at a time */
  }
}

export function noteStep(page: string, fresh = false) {
  const trail = fresh ? [] : readTrail()
  trail[step()] = page
  saveTrail(trail)
}

type State = Record<string, unknown> | null

/** A new step at the same address. */
export function pushStep(state: State) {
  const idx: number | undefined = window.history.state?.idx
  if (idx === undefined) return window.history.pushState({ ...state }, '')
  window.history.pushState({ ...state, usr: null, key: Math.random().toString(36).slice(2, 10), idx: idx + 1 }, '')
  noteStep(window.location.pathname)
}

/** Other contents for the step we are on. */
export function replaceStep(state: State) {
  const { usr, key, idx } = window.history.state ?? {}
  window.history.replaceState(idx === undefined ? state : { ...state, usr, key, idx }, '')
}
