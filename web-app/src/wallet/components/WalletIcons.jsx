import Icon from '../../components/Icon'

const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }

export function SendOutIcon() {
    return <Icon name="sendOut" size={22} />
}

export function ReceiveIcon() {
    return <Icon name="receive" size={22} />
}

export function SwapIcon() {
    return <Icon name="swap" size={22} />
}

export function ShieldIcon() {
    return <Icon name="shieldCheck" size={22} />
}

export function KeyIcon() {
    return <Icon name="key" size={22} />
}

export function RestoreIcon() {
    return <Icon name="undo" size={22} />
}

export function HistoryIcon() {
    return <Icon name="history" size={22} />
}

export function WalletIcon() {
    return <Icon name="wallet" size={22} />
}

export function AllNetworksIcon() {
    return <Icon name="globe" size={22} />
}

export function MoreNetworksIcon() {
    return <svg width="22" height="22" viewBox="0 0 24 24" {...line} strokeWidth="2.6"><path d="M6 12h.01M12 12h.01M18 12h.01" /></svg>
}
