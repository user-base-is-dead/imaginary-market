import { renderToString } from 'react-dom/server'
import { StaticRouter } from 'react-router'
import { LocaleProvider } from './state/locale'
import { StoreProvider } from './state/store'
import App from './App'
import AdminApp from './admin/AdminApp'
import { Initial, type Seed } from './admin/seed'
import { setCategories } from './lib/categories'

export function render(url: string, seed: Seed) {
  setCategories(seed.categories ?? [])
  return renderToString(
    <StaticRouter location={url}>
      <Initial.Provider value={seed}>
        <LocaleProvider>
          <StoreProvider>
            <App AdminApp={AdminApp} />
          </StoreProvider>
        </LocaleProvider>
      </Initial.Provider>
    </StaticRouter>,
  )
}
