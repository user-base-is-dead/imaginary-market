import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { HomeLayout } from './src/api/types'
import type { Plugin, ViteDevServer, Connect } from 'vite'

export function adminServer(api: string): Plugin {
  function middleware(dev?: ViteDevServer): Connect.NextHandleFunction {
    return async (req, res, next) => {
      const url = req.url || '/'
      // Include public layout metadata on entry. This avoids a browser waterfall
      // and lets the parser fetch the configured banner before React starts.
      if (req.method === 'GET' && /^\/(?:\?|$)/.test(url)) {
        try {
          const read = async (path: string) => {
            const response = await fetch(api + '/api/' + path, { signal: AbortSignal.timeout(1500), redirect: 'error' })
            if (!response.ok) throw Error('Catalog unavailable')
            return response.json()
          }
          const [{ layout }, { categories }] = await Promise.all([read('layout'), read('categories')])
          const home = layout as HomeLayout
          const first = home.slides.find((s) => s.visible)?.image
          const preload =
            home.sections.some((s) => s.id === 'hero' && s.visible) && first && /^\/(?!\/)[a-z0-9_./-]+$/i.test(first)
              ? '<link rel="preload" as="image" fetchpriority="high" href="' + first + '">'
              : ''
          const seed = JSON.stringify({ layout, categories }).replaceAll('<', '\\u003c')
          const file = await readFile(resolve(dev ? 'index.html' : 'dist/index.html'), 'utf8')
          const html = dev ? await dev.transformIndexHtml(url, file) : file
          res.setHeader('Cache-Control', 'no-cache')
          res.setHeader('Content-Type', 'text/html; charset=utf-8')
          res.end(
            html
              .replace('<head>', () => '<head>' + preload)
              .replace('</head>', () => '<script type="application/json" id="shop-catalog">' + seed + '</script></head>'),
          )
          return
        } catch {
          return next()
        }
      }
      if (req.method !== 'GET' || !/^\/admin(?:[/?]|$)/.test(url)) return next()
      res.setHeader('Cache-Control', 'private, no-store')
      res.setHeader('Vary', 'Cookie')
      try {
        const { pathname, searchParams } = new URL(url, 'http://localhost')
        const section = pathname.split('/')[2] || 'overview'
        const cookie = req.headers.cookie?.match(/(?:^|;\s*)im_admin=([\w-]+)/)?.[1]
        const device = req.headers.cookie?.match(/(?:^|;\s*)im_device=([\w-]+)/)?.[1]
        async function get(path: string) {
          const result = await fetch(api + '/api/admin/' + path, {
            // The API lists where an admin is signed in, so it has to see the real browser.
            headers: {
              cookie: 'im_admin=' + cookie + (device ? '; im_device=' + device : ''),
              'user-agent': req.headers['user-agent'] ?? '',
              'x-forwarded-for': [req.headers['x-forwarded-for'], req.socket.remoteAddress].filter(Boolean).join(', '),
            },
            redirect: 'error',
            signal: AbortSignal.timeout(8000),
          })
          if (!result.ok) throw Error('Admin data unavailable')
          return result.json()
        }
        const admin = cookie ? (await get('me')).admin : null
        if (!admin && section !== 'login') {
          res.writeHead(302, { Location: '/admin/login?next=' + encodeURIComponent(url) })
          res.end()
          return
        }
        if (admin && section === 'login') {
          res.writeHead(302, { Location: '/admin' })
          res.end()
          return
        }
        const routes = new Map([
          ['overview', 'overview'],
          ['settings', 'exchange-rates'],
          ['stores', 'stores'],
          ['applications', 'stores'],
          ['store-chats', 'stores'],
          ['orders', 'orders'],
          ['users', 'users'],
          ['reviews', 'reviews'],
          ['mail', 'mail'],
          ['layout', 'layout'],
          ['chat', 'mod/groups'],
          ['order-chats', 'order-chats'],
          ['support', 'support?status=pending'],
          ['escrow', 'escrow'],
          ['categories', 'categories'],
          [
            'listings',
            'products?' +
              new URLSearchParams({ category: searchParams.get('category') || '', store: searchParams.get('store') || '' }),
          ],
        ])
        const path = routes.get(section)
        const [data, report, categories] = await Promise.all([
          admin && path ? get(path).catch(() => undefined) : undefined,
          admin && ['overview', 'stores', 'categories'].includes(section) ? get('insights').catch(() => undefined) : undefined,
          // Admin-made categories, so the page renders with them and hydrates without a flash.
          fetch(api + '/api/categories', { signal: AbortSignal.timeout(8000) })
            .then((r) => (r.ok ? r.json() : undefined))
            .then((d) => d?.categories)
            .catch(() => undefined),
        ])
        const field = new Map([
          ['orders', 'orders'],
          ['users', 'users'],
          ['reviews', 'reviews'],
          ['listings', 'products'],
        ]).get(section)
        const seed = { admin, data: field ? data?.[field] : data, more: data?.more, report, categories }
        const file = await readFile(resolve(dev ? 'index.html' : 'dist/index.html'), 'utf8')
        const html = dev ? await dev.transformIndexHtml(url, file) : file
        const entry = dev
          ? await dev.ssrLoadModule('/src/render.tsx')
          : await import(pathToFileURL(resolve('dist-server/render.js')).href)
        const markup = entry.render(url, seed)
        // Dev only: Vite normally injects CSS from JS, so the server-rendered page
        // shows unstyled until the bundle runs. Link the stylesheets up front instead.
        let styles = ''
        if (dev) {
          // Fonts too: when they arrive with the JS, the text re-flows a moment after it first paints.
          const fonts = ['jetbrains-mono', 'noto-sans-devanagari'].map((f) => `/node_modules/@fontsource-variable/${f}/index.css`)
          const css = new Set([...fonts, '/src/styles/tokens.css', '/src/styles/coins.css', '/src/styles/base.css'])
          const seen = new Set<unknown>()
          const walk = (m?: { url: string; importedModules: Set<any> }) => {
            if (!m || seen.has(m)) return
            seen.add(m)
            if (/\.css$/.test(m.url)) css.add(m.url)
            m.importedModules.forEach(walk)
          }
          walk(await dev.moduleGraph.getModuleByUrl('/src/render.tsx', true))
          styles = ['inter', 'jetbrains-mono']
            .map(
              (f) =>
                `<link rel="preload" as="font" type="font/woff2" crossorigin href="/node_modules/@fontsource-variable/${f}/files/${f}-latin-wght-normal.woff2">`,
            )
            .join('')
          styles += [...css].map((href) => `<link rel="stylesheet" href="${href}?direct">`).join('')
        }
        if (!dev) {
          const manifest = JSON.parse(await readFile(resolve('dist/.vite/manifest.json'), 'utf8'))
          const chunk = manifest['src/admin/AdminApp.tsx']
          if (chunk)
            styles +=
              (chunk.css ?? []).map((href: string) => '<link rel="stylesheet" href="/' + href + '">').join('') +
              '<link rel="modulepreload" href="/' +
              chunk.file +
              '">'
        }
        const serialized = JSON.stringify(seed).replaceAll('<', '\\u003c')
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.end(
          html
            .replace('</head>', () => styles + '</head>')
            .replace('<html lang="en-US">', '<html lang="en-US" class="is-admin">')
            .replace(
              '<div id="root"></div>',
              () =>
                '<div id="root">' +
                markup +
                '</div><script type="application/json" id="initial-admin">' +
                serialized +
                '</script>',
            ),
        )
      } catch (e) {
        // The API being down is the usual cause: say so, instead of showing a raw server error.
        const down =
          e instanceof TypeError || (e as Error).name === 'TimeoutError' || (e as Error).message === 'Admin data unavailable'
        if (!down) return next(e)
        res.statusCode = 503
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.setHeader('Retry-After', '5')
        res.end(
          '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Admin unavailable</title>' +
            '<body style="font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#f5f6f8;color:#1c2533">' +
            '<main style="max-width:420px;padding:28px;background:#fff;border:1px solid #e3e8ee;border-radius:14px">' +
            '<h1 style="font-size:20px;margin:0 0 8px">Admin can’t reach the API</h1>' +
            '<p style="margin:0 0 14px;color:#647184">The API server on ' +
            api.replace(/[<>&"]/g, '') +
            ' isn’t answering. Start it (<code>npm --prefix backend run dev</code>), then reload this page.</p>' +
            '<button onclick="location.reload()" style="height:38px;padding:0 16px;border:0;border-radius:9px;background:#202936;color:#fff;font-weight:600;cursor:pointer">Reload</button>' +
            '</main></body>',
        )
      }
    }
  }
  return {
    name: 'admin-render',
    configureServer(server) {
      server.middlewares.use(middleware(server))
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware())
    },
  }
}
