import { APP_PLATFORM, APP_VERSION, markUpdateRequired } from '../utils/appUpdate'

const UNAUTHORIZED = 4001
const UPDATE_REQUIRED = 4426
const MAX_DELAY = 15000
const KEEP_OPEN = 1000

const listeners = new Set()
let account = null
let socket = null
let ready = false
let stopped = false
let attempt = 0
let retry = null
let closing = null

function disconnect() {
    clearTimeout(retry)
    retry = null
    ready = false
    const open = socket
    socket = null
    open?.close()
}

function connect() {
    clearTimeout(retry)
    retry = null
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws'
    const current = new WebSocket(`${protocol}://${window.location.host}/v1/ws`)
    socket = current

    current.onopen = () => {
        current.send(JSON.stringify({ event: 'auth', data: { platform: APP_PLATFORM, version: APP_VERSION } }))
    }

    current.onmessage = (e) => {
        if (socket !== current) return
        let message
        try {
            message = JSON.parse(e.data)
        } catch {
            return
        }
        if (message.event === 'ready') {
            attempt = 0
            ready = true
            for (const listener of [...listeners]) listener.onReady?.()
            return
        }
        for (const listener of [...listeners]) listener.onEvent?.(message.event, message.data)
    }

    current.onclose = (e) => {
        if (socket !== current) return
        socket = null
        ready = false
        if (e.code === UPDATE_REQUIRED) {
            stopped = true
            markUpdateRequired()
            return
        }
        if (e.code === UNAUTHORIZED) {
            stopped = true
            for (const listener of [...listeners]) listener.onSignedOut?.()
            return
        }
        const delay = Math.min(MAX_DELAY, 1000 * 2 ** attempt)
        attempt += 1
        retry = setTimeout(connect, delay)
    }
}

function handleOnline() {
    if (socket || stopped || listeners.size === 0) return
    attempt = 0
    connect()
}

export function connectRealtime({ userId, ...listener }) {
    if (listeners.size === 0) window.addEventListener('online', handleOnline)
    listeners.add(listener)
    clearTimeout(closing)
    if (userId && account !== userId) {
        account = userId
        disconnect()
    }
    if (ready) queueMicrotask(() => { if (ready && listeners.has(listener)) listener.onReady?.() })
    else if (!socket && !retry) {
        stopped = false
        attempt = 0
        connect()
    }

    return {
        send(event, data) {
            if (ready) socket.send(JSON.stringify({ event, data }))
        },
        close() {
            if (!listeners.delete(listener) || listeners.size > 0) return
            window.removeEventListener('online', handleOnline)
            closing = setTimeout(() => {
                if (listeners.size === 0) disconnect()
            }, KEEP_OPEN)
        },
    }
}
