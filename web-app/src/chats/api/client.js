import { APP_PLATFORM, APP_VERSION, markUpdateRequired } from '../utils/appUpdate'

export class ApiError extends Error {
    constructor(status, code, message) {
        super(message)
        this.status = status
        this.code = code
    }
}

let signedOut = () => {}

export function onSignedOut(handler) {
    signedOut = handler
}

function timezone() {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''
    } catch {
        return ''
    }
}

export async function authorized(path, { method = 'GET', body, raw, onResponse, signal } = {}) {
    const headers = { 'X-App-Platform': APP_PLATFORM, 'X-App-Version': APP_VERSION }
    const zone = timezone()
    if (zone) headers['X-Timezone'] = zone
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    if (raw) headers['Content-Type'] = raw.type || 'application/octet-stream'

    let response
    try {
        response = await fetch(`/v1${path}`, {
            method,
            headers,
            signal,
            credentials: 'same-origin',
            body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
        })
    } catch {
        if (signal?.aborted) throw new ApiError(0, 'timeout', 'The server took too long to respond.')
        throw new ApiError(0, 'network', 'Cannot reach the server. Check your connection.')
    }

    if (response.ok) onResponse?.()
    if (response.status === 426) markUpdateRequired()
    if (response.status === 204) return null
    const data = await response.json().catch(() => null)
    if (!response.ok) {
        const code = data?.error?.code ?? 'unknown'
        if (response.status === 401 && code === 'unauthorized') signedOut()
        throw new ApiError(response.status, code, data?.error?.message ?? 'Something went wrong')
    }
    return data
}
