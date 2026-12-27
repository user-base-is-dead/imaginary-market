// Light or dark before the first paint; src/chats/utils/theme.js takes over from here. The admin panel is always light.
try {
  const choice = localStorage.getItem('im.theme')
  const system = window.MarketHost ? localStorage.getItem('im.dark') === '1' : matchMedia('(prefers-color-scheme: dark)').matches
  const dark = !location.pathname.startsWith('/admin') && (choice === 'dark' || (choice === 'system' && system))
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
} catch {
  // storage blocked: light
}
