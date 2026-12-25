const KEY = 'im.theme'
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

function applyTheme(choice) {
    const dark = choice === 'dark' || (choice === 'system' && darkQuery.matches)
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}

export function setThemeChoice(choice) {
    applyTheme(choice)
    try {
        localStorage.setItem(KEY, choice)
    } catch {
        return
    }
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
