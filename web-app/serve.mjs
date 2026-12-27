/*
 * The pages the real site renders on the server: "/" and "/admin". The web server in front (deploy/nginx.conf) hands out every
 * other file of dist by itself. Run after "npm run build", in this folder.
 */
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { adminServer } from './admin-server.ts'

let render
adminServer(process.env.API_ORIGIN || 'http://127.0.0.1:8787').configurePreviewServer({ middlewares: { use: (made) => (render = made) } })

const server = createServer((req, res) => {
  /** Without the market the page still opens, and says itself what is wrong. */
  const plain = async (error) => {
    if (error) console.error(error)
    if (res.headersSent) return res.end()
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.setHeader('Cache-Control', 'no-cache')
    res.end(await readFile('dist/index.html').catch(() => 'The site is being updated. Try again in a moment.'))
  }
  render(req, res, plain).catch(plain)
})
server.listen({ host: '127.0.0.1', port: Number(process.env.WEB_PORT || 5173), backlog: 4096 }, () => console.log('Pages are ready'))
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)).closeIdleConnections())
