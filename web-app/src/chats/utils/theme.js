const KEY = 'im.theme'
const DARK = 'im.dark'
const STYLE_KEY = 'im.style'
const DEFAULT_CHOICE = 'light'
const DEFAULT_STYLE = 'warm'
const choices = ['system', 'dark', 'light']
const styles = ['warm', 'slate']

const darkQuery = typeof window === 'undefined' ? null : window.matchMedia('(prefers-color-scheme: dark)')

export function getThemeChoice() {
    try {
        const saved = localStorage.getItem(KEY)
        return choices.includes(saved) ? saved : DEFAULT_CHOICE
    } catch {
        return DEFAULT_CHOICE
    }
}

export function getStyleChoice() {
    try {
        const saved = localStorage.getItem(STYLE_KEY)
        return styles.includes(saved) ? saved : DEFAULT_STYLE
    } catch {
        return DEFAULT_STYLE
    }
}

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

function applyTheme(choice, style = getStyleChoice()) {
    const dark = !window.location.pathname.startsWith('/admin') && (choice === 'dark' || (choice === 'system' && systemDark()))
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.documentElement.dataset.style = styles.includes(style) ? style : DEFAULT_STYLE
    const darkChrome = document.documentElement.dataset.style === 'slate' ? '#161820' : '#0b0f1a'
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? darkChrome : '#e2eafb')
    listeners.forEach((listener) => listener())
}

function save(key, value) {
    try {
        localStorage.setItem(key, value)
    } catch {
        return
    }
}

export function setThemeChoice(choice) {
    save(KEY, choice)
    applyTheme(choice)
    window.MarketHost?.postMessage(JSON.stringify({ event: 'theme', choice }))
}

export function setStyleChoice(style) {
    const next = styles.includes(style) ? style : DEFAULT_STYLE
    save(STYLE_KEY, next)
    applyTheme(getThemeChoice(), next)
    window.MarketHost?.postMessage(JSON.stringify({ event: 'style', style: next }))
}

export function showTheme(choice, dark, style) {
    save(KEY, choice)
    save(DARK, dark ? '1' : '0')
    if (styles.includes(style)) save(STYLE_KEY, style)
    applyTheme(choice, styles.includes(style) ? style : getStyleChoice())
}

export function showStyle(style) {
    if (!styles.includes(style)) return
    save(STYLE_KEY, style)
    applyTheme(getThemeChoice(), style)
}

export function initTheme() {
    applyTheme(getThemeChoice(), getStyleChoice())
    darkQuery.addEventListener('change', () => {
        if (getThemeChoice() === 'system') applyTheme('system')
    })
    window.addEventListener('storage', (e) => {
        if (e.key === KEY || e.key === STYLE_KEY || e.key === null) applyTheme(getThemeChoice(), getStyleChoice())
    })
}
