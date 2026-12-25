let host = null

export function overlayHost() {
    if (window.WalletHost) return document.body
    if (!host) {
        host = document.createElement('div')
        host.className = 'capp capp--over'
        document.body.append(host)
    }
    return host
}
