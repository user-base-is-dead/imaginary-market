// Set the embedded shop's scale before first paint, including older WebViews without the bridge.
if (window.MarketHost || navigator.userAgent.includes('ImaginaryMarketApp/')) {
  document.documentElement.dataset.androidApp = ''
  document.querySelector('meta[name="viewport"]')?.setAttribute(
    'content',
    'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no'
  )
}

// Light or dark before the first paint; src/chats/utils/theme.js takes over from here. The admin panel is always light.
try {
  const choice = localStorage.getItem('im.theme')
  const style = localStorage.getItem('im.style') === 'slate' ? 'slate' : 'warm'
  const system = window.MarketHost ? localStorage.getItem('im.dark') === '1' : matchMedia('(prefers-color-scheme: dark)').matches
  const dark = !location.pathname.startsWith('/admin') && (choice === 'dark' || (choice === 'system' && system))
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.documentElement.dataset.style = style
} catch {
  // storage blocked: light
}
