/*
 * Stores the built-in banner pictures (web-app/public/*.webp) where uploads go, so they don't
 * have to be in the code or on GitHub:
 *   npm run banners
 * Run it again after changing one. With the built-in database (PGlite), stop the API first.
 */
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const folder = process.argv[2] ?? fileURLToPath(new URL('../../../../web-app/public', import.meta.url))
const files = (await readdir(folder)).filter((f) => /^[a-z0-9-]+\.webp$/.test(f))
if (!files.length) {
  console.error('No .webp pictures in ' + folder)
  process.exit(1)
}
try {
  const { closeDb } = await import('../db/client.js')
  const { dropPhoto, getBanners, saveBanners, savePhoto } = await import('../lib/photos.js')
  const old = await getBanners()
  const now = { ...old }
  for (const f of files) {
    now[f.slice(0, -5)] = await savePhoto(await readFile(join(folder, f)), 'banner')
    console.log('stored', f)
  }
  await saveBanners(now)
  for (const url of Object.values(old)) await dropPhoto(url)
  await closeDb()
} catch (e) {
  console.error((e as Error).message)
  process.exit(1)
}
