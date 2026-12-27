const KEY = 'im.theme'
const DARK = 'im.dark'
const DEFAULT_CHOICE = 'light'
const choices = ['system', 'dark', 'light']

const darkQuery = typeof window === 'undefined' ? null : window.matchMedia('(prefers-color-scheme: dark)')

export function getThemeChoice() {
    try {
        const saved = localStorage.getItem(KEY)
        return choices.includes(saved) ? saved : DEFAULT_CHOICE
    } catch {
        return DEFAULT_CHOICE
    }
}

// In the Android app the phone's own setting comes from the app: see showTheme.
function systemDark() {
    if (!window.MarketHost) return darkQuery.matches
    try {
        return localStorage.getItem(DARK) === '1'
    } catch {
        return false
    }
}

const listeners = new Set()
export function onThemeChoice(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
}

function applyTheme(choice) {
    // The admin panel is always light.
    const dark = !window.location.pathname.startsWith('/admin') && (choice === 'dark' || (choice === 'system' && systemDark()))
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#282725' : '#ffffff')
    listeners.forEach((listener) => listener())
}

function save(choice) {
    try {
        localStorage.setItem(KEY, choice)
    } catch {
        return
    }
}

export function setThemeChoice(choice) {
    save(choice)
    applyTheme(choice)
    window.MarketHost?.postMessage(JSON.stringify({ event: 'theme', choice }))
}

/** The Android app says which theme it has. */
export function showTheme(choice, dark) {
    save(choice)
    try {
        localStorage.setItem(DARK, dark ? '1' : '0')
    } catch {
        // storage blocked
    }
    applyTheme(choice)
}

export function initTheme() {
    applyTheme(getThemeChoice())
    darkQuery.addEventListener('change', () => {
        if (getThemeChoice() === 'system') applyTheme('system')
    })
    window.addEventListener('storage', (e) => {
        if (e.key === KEY || e.key === null) applyTheme(getThemeChoice())
    })
}
