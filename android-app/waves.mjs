// Draws the site's light waves (web-app/vite.waves.js) into the pictures the app shows behind its own screens.
// Run again after changing them: node waves.mjs
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { waves } from '../web-app/vite.waves.js'

const sharp = createRequire(new URL('../backend/market-backend/package.json', import.meta.url))('sharp')
const chrome = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const folder = mkdtempSync(join(tmpdir(), 'waves-'))
for (const theme of ['light', 'dark'])
  for (const [shape, width, height] of [['tall', 540, 1200], ['wide', 1000, 625]]) {
    const page = join(folder, 'page.html')
    const shot = join(folder, 'shot.png')
    writeFileSync(page, `<!doctype html><html data-theme="${theme}"><style>${waves}</style>`)
    execFileSync(chrome, ['--headless=new', '--hide-scrollbars', '--force-device-scale-factor=2', `--window-size=${width},${height}`, `--user-data-dir=${join(folder, 'profile')}`, `--screenshot=${shot}`, pathToFileURL(page).href], { stdio: 'ignore' })
    const to = new URL(`app/src/main/res/drawable-nodpi/waves_${theme}_${shape}.webp`, import.meta.url)
    const { width: w, height: h, size } = await sharp(shot).removeAlpha().webp({ quality: 90, effort: 6 }).toFile(to.pathname.slice(process.platform === 'win32' ? 1 : 0))
    console.log(theme, shape, w + 'x' + h, Math.round(size / 1024) + ' KB')
  }
rmSync(folder, { recursive: true, force: true })
