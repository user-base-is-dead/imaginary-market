import babel from '@rolldown/plugin-babel'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { defineConfig, type HttpServer, type Plugin } from 'vite'
import { adminServer } from './admin-server.ts'
import { hoverForMouse } from './vite.hover.js'
import { lightWaves } from './vite.waves.js'
import { walletProto } from './vite.walletProto.js'

const MARKET = process.env.API_ORIGIN || 'http://127.0.0.1:8787'
const CHAT = process.env.CHAT_ORIGIN || 'http://127.0.0.1:8788'

/** What a page of ours may load and where it may send. The wallet's keys are in the page, so nothing foreign gets in. */
const POLICY = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ')
const contentPolicy: Plugin = {
  name: 'content-policy',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY }, injectTo: 'head-prepend' }],
}

/**
 * "localhost" is two addresses, and a server listens on one of them. A phone on the cable always comes in on 127.0.0.1
 * (android-app: npm run phone), so that door is opened too. Both lead to this computer only.
 */
function openBoth({ httpServer }: { httpServer: HttpServer | null }) {
  httpServer?.once('listening', () => {
    const at = httpServer.address()
    if (!at || typeof at === 'string' || at.address !== '::1') return
    const second = createServer((socket) => httpServer.emit('connection', socket))
    // Something else may be there already. Browsers find the site on the first address all the same.
    second.on('error', () => {})
    second.listen(at.port, '127.0.0.1')
    httpServer.once('close', () => second.close())
  })
}
const bothLocalhosts: Plugin = { name: 'both-localhosts', configureServer: openBoth, configurePreviewServer: openBoth }

// Same origin in the browser: the cookie and the servers' Origin check just work.
// xfwd tells the servers the visitor's own address, for the list of signed-in devices and the limits per visitor.
const proxy = {
  '/api': { target: MARKET, xfwd: true },
  '/uploads': MARKET,
  '/v1': { target: CHAT, xfwd: true, ws: true },
}

/**
 * Everything the first page needs goes into one file, its styles in the order they are written: the base first, each
 * page's own after it. Split over several shared files, the base would come last and undo what a page changes.
 */
function firstPage() {
  const entry = fileURLToPath(new URL('./src/main.tsx', import.meta.url)).replaceAll('\\', '/')
  let files: Set<string> | undefined
  return (id: string, graph: { getModuleInfo: (id: string) => { importedIds: string[] } | null }) => {
    if (!files) {
      const found = new Set<string>()
      const add = (file: string) => {
        if (found.has(file)) return
        found.add(file)
        graph.getModuleInfo(file)?.importedIds.forEach(add)
      }
      // Not the entry itself: it waits for the admin panel, which needs this file.
      graph.getModuleInfo(entry)?.importedIds.forEach(add)
      files = found
    }
    return files.has(id) ? 'shop' : null
  }
}

/** Packages first met when a wallet is opened or made. Prepared at the start, or the dev server would reload the page right then. */
const LATER = [
  'react/compiler-runtime',
  'viem',
  'viem/accounts',
  'viem/account-abstraction',
  '@scure/base',
  '@scure/bip39',
  '@noble/hashes/sha2.js',
  '@noble/hashes/sha3.js',
  '@noble/hashes/scrypt.js',
  '@noble/hashes/blake2.js',
  '@noble/ciphers/utils.js',
  '@noble/ciphers/chacha.js',
  '@trustwallet/wallet-core/dist/lib/wallet-core.js',
  '@trustwallet/wallet-core/dist/generated/core_proto.js',
  'qrcode.react',
  'uqr',
  'pdfmake/build/pdfmake.js',
  'pdfmake/build/vfs_fonts.js',
]

export default defineConfig(({ isSsrBuild }) => ({
  plugins: [
    react(),
    // Chats and the wallet are written for the React Compiler
    babel({ include: /\/src\/(chats|wallet)\/.*\.jsx?$/, presets: [reactCompilerPreset()] }),
    adminServer(MARKET),
    lightWaves,
    contentPolicy,
    bothLocalhosts,
  ],
  css: { postcss: { plugins: [hoverForMouse] } },
  worker: { plugins: () => [walletProto()] },
  optimizeDeps: { include: LATER },
  build: {
    manifest: true,
    rolldownOptions: isSsrBuild ? {} : { output: { codeSplitting: { groups: [{ name: firstPage() }] } } },
  },
  server: { port: 5173, strictPort: true, proxy },
  preview: { port: 5173, strictPort: true, proxy },
}))
