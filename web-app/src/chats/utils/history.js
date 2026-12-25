import { pushStep, replaceStep } from '../../lib/steps'
import { sectionOf } from '../../lib/sections'

export const pushState = pushStep
export const replaceState = replaceStep

export const inChats = () => sectionOf(window.location.pathname) === 'chats'

export const inWallet = () => Boolean(window.WalletHost) || sectionOf(window.location.pathname) === 'wallet'

export function keptState() {
    const { chatOpen, infoOpen, requestsOpen } = window.history.state ?? {}
    return {
        ...((chatOpen || infoOpen) && { chatOpen: true }),
        ...(requestsOpen && { requestsOpen: true }),
    }
}
