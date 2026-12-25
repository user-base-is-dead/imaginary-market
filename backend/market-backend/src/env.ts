import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const str = (k: string, fallback: string) => (process.env[k]?.trim() ? process.env[k]!.trim() : fallback)
/** The "backend" folder. Its .env is for both servers, and file names written in it start there. */
export const home = fileURLToPath(new URL('../..', import.meta.url))
const path = (k: string, fallback: string) => resolve(home, str(k, fallback))

/** cloudinary://key:secret@name, as Cloudinary's dashboard shows it. */
function cloudinary() {
  const url = str('CLOUDINARY_URL', '')
  if (!url) return null
  const [, key, secret, name] = /^cloudinary:\/\/(\d+):([\w-]+)@([a-z0-9_-]+)$/i.exec(url) ?? []
  if (!name) throw new Error('CLOUDINARY_URL should look like cloudinary://<API key>:<API secret>@<cloud name>. Copy it from the Cloudinary dashboard.')
  return { key, secret, name }
}

export const env = {
  /** Only this computer: visitors come through the web server in front. "0.0.0.0" opens it to the whole network. */
  host: str('IM_HOST', '127.0.0.1'),
  port: Number(str('PORT', '8787')),
  appOrigin: str('APP_ORIGIN', 'http://localhost:5173'),
  databaseUrl: process.env.DATABASE_URL?.trim() || null,
  pgliteDir: path('PGLITE_DIR', './data/pglite'),
  /** Optional: the certificate file of the database's own authority, to be sure who answers. */
  databaseCa: str('DATABASE_CA', '') && path('DATABASE_CA', ''),
  /** Uploaded pictures go to Cloudinary when this is set, otherwise into uploadDir. */
  cloudinary: cloudinary(),
  /** Only the tests change this. */
  cloudinaryApi: str('CLOUDINARY_API', 'https://api.cloudinary.com'),
  uploadDir: path('UPLOAD_DIR', './data/uploads'),
  /** The server for chats and wallets (cpp-backend). run.mjs starts both and hands them the same key. */
  chatServer: { url: str('IM_CHAT_URL', 'http://127.0.0.1:8788'), key: str('IM_INTERNAL_KEY', '') },
  paymentMode: str('PAYMENT_MODE', 'test') as 'test' | 'off',
  /** Locks the private key of the site's own wallet. Lose it and the site can't send any more. */
  walletSecret: str('WALLET_SECRET', ''),
  /** Nodes to ask, in order. The first has to allow eth_getLogs, which finds payments by themselves. */
  bscRpc: str('BSC_RPC', 'https://bsc-rpc.publicnode.com,https://bsc-dataseed.bnbchain.org,https://1rpc.io/bnb').split(','),
  /** How many of our own proxies stand in front of the API: 1 for the web server, 2 with Cloudflare before it. */
  proxyHops: Math.max(1, Number(str('PROXY_HOPS', '1')) || 1),
  production: str('NODE_ENV', 'development') === 'production',
  /** Outgoing mail (verification codes). Without SMTP_HOST, development prints the codes to the console. */
  smtp: process.env.SMTP_HOST?.trim() && process.env.SMTP_USER?.trim() && process.env.SMTP_PASS
    ? {
        host: process.env.SMTP_HOST.trim(),
        port: Number(str('SMTP_PORT', '465')),
        user: str('SMTP_USER', ''),
        pass: process.env.SMTP_PASS ?? '',
        from: str('MAIL_FROM', str('SMTP_USER', '')),
      }
    : null,
}

if (env.production && env.paymentMode === 'test') {
  throw new Error('PAYMENT_MODE=test is not allowed when NODE_ENV=production')
}
if (env.production && !env.smtp) {
  throw new Error('Set SMTP_HOST, SMTP_USER and SMTP_PASS: sign-up needs to email verification codes when NODE_ENV=production')
}
if (!env.smtp && process.env.SMTP_HOST?.trim()) {
  console.warn('[mail] SMTP_HOST is set but SMTP_USER or SMTP_PASS is empty, so mail is not sent. Fill both in backend/.env and restart the API.')
}
