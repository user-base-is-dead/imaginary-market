import '@fontsource-variable/noto-sans-devanagari'
import { StrictMode, lazy } from 'react'
import { Initial } from './admin/seed'
import { createRoot, hydrateRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import '@fontsource-variable/jetbrains-mono'
import './styles/tokens.css'
import './styles/coins.css'
import './styles/ambient.css'
import './styles/base.css'
import './styles/interactions.css'
import './styles/dark.css'
import './styles/site-chats.css'
import App from './App'
import { LocaleProvider } from './state/locale'
import { StoreProvider } from './state/store'

import { initTheme } from './chats/utils/theme.js'
import { hoverLabels } from './lib/hoverLabel'
import { loadCategories, setCategories } from './lib/categories'

hoverLabels()

const root = document.getElementById('root')!
const catalog = document.getElementById('shop-catalog')
if (catalog) {
  const { layout, categories } = JSON.parse(catalog.textContent || '{}')
  window.initialLayout = layout
  setCategories(categories)
  catalog.remove()
}
const payload = document.getElementById('initial-admin')
const seed = payload ? JSON.parse(payload.textContent || '{}') : undefined
payload?.remove()
// The server-rendered admin page brings the categories along; elsewhere they are fetched before the first paint.
if (seed?.categories) setCategories(seed.categories)
// Light or dark, set before anything is drawn.
if (!seed) initTheme()
const AdminApp = seed ? (await import('./admin/AdminApp')).default : lazy(() => import('./admin/AdminApp'))
const tree = (
  <StrictMode>
    <BrowserRouter>
      <Initial.Provider value={seed}>
        <LocaleProvider>
          <StoreProvider>
            <App AdminApp={AdminApp} />
          </StoreProvider>
        </LocaleProvider>
      </Initial.Provider>
    </BrowserRouter>
  </StrictMode>
)
if (seed) hydrateRoot(root, tree)
else if (catalog) createRoot(root).render(tree)
else void loadCategories().then(() => createRoot(root).render(tree))
