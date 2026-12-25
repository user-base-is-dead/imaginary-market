import { useEffect, useSyncExternalStore } from 'react'
import { authorized } from './client'
import { connectRealtime } from './realtime'
import { inChats } from '../utils/history'

const WAIT = 250
const READING_WAIT = 900
const quiet = new Set(['typing', 'presence', 'app.version'])

const watchers = new Set()
let count = 0
let timer = null

function show(next) {
    if (next === count) return
    count = next
    watchers.forEach((watcher) => watcher())
}

function load() {
    timer = null
    authorized('/unread').then(({ unread }) => show(unread)).catch(() => {})
}

function refresh() {
    if (timer) return
    timer = setTimeout(load, inChats() && document.visibilityState === 'visible' ? READING_WAIT : WAIT)
}

export function useUnreadFeed(userId, onSignedOut) {
    useEffect(() => {
        if (!userId) return
        const connection = connectRealtime({
            userId,
            onReady: refresh,
            onEvent: (event) => { if (!quiet.has(event) && !event.startsWith('wallet.') && !event.startsWith('post.')) refresh() },
            onSignedOut,
        })
        return () => {
            connection.close()
            clearTimeout(timer)
            timer = null
            show(0)
        }
    }, [userId, onSignedOut])
}

function subscribe(watcher) {
    watchers.add(watcher)
    return () => watchers.delete(watcher)
}

/** In the Android app the app itself counts, and tells the page. */
export const setUnread = show

export function useUnread() {
    return useSyncExternalStore(subscribe, () => count, () => 0)
}
