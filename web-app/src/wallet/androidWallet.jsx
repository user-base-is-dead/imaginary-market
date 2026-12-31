import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '../styles/coins.css'
import '../chats/index.css'
import '../styles/ambient.css'
import '../styles/site-chats.css'
import './androidWallet.css'
import '../styles/interactions.css'
import { usePullRefresh } from '../chats/utils/usePullRefresh'
import PullIndicator from '../chats/components/PullIndicator/PullIndicator'
import '../chats/App.css'
import { WalletErrorBoundary } from './pages/WalletLoadError'
import WalletPage from './pages/WalletPage'

document.documentElement.classList.add('capp', 'androidWallet')
document.documentElement.style.setProperty('--app-bottom', (Number(window.WalletHost.bottomInset?.()) || 0) + 'px')
document.documentElement.style.setProperty('--app-top', (Number(window.WalletHost.topInset?.()) || 0) + 'px')
document.documentElement.style.setProperty('--app-nav', (Number(window.WalletHost.navStrip?.()) || 0) + 'px')
let themeTimer
window.walletTheme = (choice, theme, style) => {
    const root = document.documentElement
    root.dataset.themeChoice = choice
    if (style) {
        root.dataset.styleChoice = style
        root.dataset.style = style
    } else if (!root.dataset.style) {
        root.dataset.style = 'warm'
    }
    if (root.dataset.theme !== theme) {
        root.dataset.themeAnimating = ''
        root.dataset.theme = theme
        clearTimeout(themeTimer)
        themeTimer = setTimeout(() => delete root.dataset.themeAnimating, 240)
    }
    window.dispatchEvent(new Event('wallet-theme'))
}
window.walletTheme(window.WalletHost.themeChoice(), window.WalletHost.dark() ? 'dark' : 'light', window.WalletHost.styleChoice?.() ?? 'warm')

try {
    const saved = JSON.parse(window.WalletHost.view?.() || 'null')
    if (saved?.walletView) {
        const trail = saved.walletTrail?.length ? saved.walletTrail : [null, saved.walletView]
        trail.forEach((walletView, index) => {
            const state = { walletView, walletTrail: trail.slice(0, index + 1) }
            if (index === 0) history.replaceState(state, '')
            else history.pushState(state, '')
        })
    }
} catch {
    history.replaceState(null, '')
}
let wasShown = window.WalletHost.visible?.() !== false
window.addEventListener('wallet-visibility', () => {
    const shown = window.WalletHost.visible?.() !== false
    if (shown && !wasShown && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const page = document.querySelector('main > :first-child')
        const parts = page ? [...page.children].slice(0, 8) : []
        parts.forEach((part, index) => part.animate(
            [{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }],
            { duration: 360, delay: index * 45, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' },
        ))
    }
    wasShown = shown
})
let over = false
new MutationObserver(() => {
    const next = Boolean(document.querySelector('dialog[open], [data-over]:not([data-closing])'))
    if (next === over) return
    over = next
    window.WalletHost.over?.(over)
}).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'data-closing'] })
document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href]')
    if (link) {
        event.preventDefault()
        window.WalletHost.explorer(link.href)
    }
}, true)
export function AndroidWallet() {
    const { refreshing, distance } = usePullRefresh('wallet')
    return <>
        <PullIndicator refreshing={refreshing} distance={distance} top="var(--app-top, 0px)" />
        <WalletErrorBoundary onError={() => window.WalletHost?.ready?.()}>{attempt => <WalletPage key={attempt} />}</WalletErrorBoundary>
    </>
}

createRoot(document.getElementById('root')).render(<AndroidWallet />)
