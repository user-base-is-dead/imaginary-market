import { useEffect, useLayoutEffect, useState } from 'react'
import { inWallet, pushState, replaceState } from '../chats/utils/history'

const home = { screen: 'home', list: 'active', walletId: null }

function readView() {
    return window.history.state?.walletView ?? home
}

function trailOf(view) {
    return window.history.state?.walletTrail?.map((item) => item ?? home) ?? (view.screen === 'home' ? [home] : [home, view])
}

let lastTrail = null

function saveView() {
    const { walletView, walletTrail } = window.history.state ?? {}
    lastTrail = walletTrail ?? null
    window.WalletHost?.saveView?.(JSON.stringify({ walletView, walletTrail }))
}

function reopenTrail() {
    if (window.history.state?.walletView || !lastTrail?.length) return false
    lastTrail.forEach((walletView, index, trail) => {
        const state = { walletView, walletTrail: trail.slice(0, index + 1) }
        if (index === 0) replaceState(state)
        else pushState(state)
    })
    return true
}

let pendingRoot = null

function settled(view) {
    const rest = { ...view }
    delete rest.sendDraft
    delete rest.swapPreset
    return rest
}

function setRoot(next) {
    replaceState({ walletView: next, walletTrail: [next] })
    saveView()
}

export function useWalletView(resume) {
    const [view, setView] = useState(readView)

    // Runs each time the wallet comes back on screen, not only the first time.
    useLayoutEffect(() => {
        if (resume) reopenTrail()
        const now = readView()
        setView((before) => JSON.stringify(before) === JSON.stringify(now) ? before : now)
    }, [])

    useEffect(() => {
        const handlePopState = () => {
            if (!inWallet()) return
            if (pendingRoot) {
                setRoot(pendingRoot)
                pendingRoot = null
            }
            setView(readView())
            saveView()
        }
        const escape = (event) => {
            if (event.key !== 'Escape' || event.repeat || event.defaultPrevented || document.querySelector('dialog[open], [aria-modal="true"], [role="menu"]')) return
            if ((window.history.state?.walletTrail?.length ?? 1) < 2) return
            event.preventDefault()
            window.history.back()
        }
        window.addEventListener('popstate', handlePopState)
        window.addEventListener('wallet-home', handlePopState)
        window.addEventListener('keydown', escape)
        saveView()
        return () => {
            window.removeEventListener('popstate', handlePopState)
            window.removeEventListener('wallet-home', handlePopState)
            window.removeEventListener('keydown', escape)
        }
    }, [])

    const open = (changes, keep) => {
        const trail = trailOf(view)
        if (keep) {
            const current = { ...view, ...keep }
            trail[trail.length - 1] = current
            replaceState({ walletView: current, walletTrail: trail })
        }
        const next = { ...settled(view), ...changes }
        const walletTrail = [...trail, next]
        pushState({ walletView: next, walletTrail })
        saveView()
        setView(next)
    }

    const replace = (changes) => {
        const next = { ...settled(view), ...changes }
        const walletTrail = [...trailOf(view).slice(0, -1), next]
        replaceState({ walletView: next, walletTrail })
        saveView()
        setView(next)
    }

    const root = (changes) => {
        const next = { ...home, ...changes }
        const steps = trailOf(view).length - 1
        if (steps > 0) {
            pendingRoot = next
            window.history.go(-steps)
            return
        }
        setRoot(next)
        setView(next)
    }

    const back = () => window.history.back()

    return { view, open, replace, root, back }
}
