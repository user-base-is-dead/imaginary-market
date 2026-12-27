/*
 * Both databases in one locked file, and back. Run in the "backend" folder, where the names of files start too:
 *   npm run backup                   -> ../backups/<date>.imbackup
 *   npm run restore -- <file>        only into databases without accounts
 * BACKUP_PASSWORD in .env locks the file. Without it nobody can open the file, you included.
 * Uploaded files are not in it: copy the folder media-storage as it is.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const [mode, from] = process.argv.slice(2)
const password = process.env.BACKUP_PASSWORD?.trim() ?? ''
try {
  if (password.length < 16) throw Error('Set BACKUP_PASSWORD in backend/.env first: 16 or more characters. Keep a copy somewhere else too.')
  if (mode === 'restore' && !from) throw Error('Usage: npm run restore -- <file>')
  const { home } = await import('../env.js')
  const file = mode === 'restore' ? await readFile(resolve(home, from)) : null
  const { closeDb } = await import('../db/client.js')
  const { makeBackup, openBackup, restoreBackup } = await import('../lib/backup.js')
  if (file) {
    const data = openBackup(file, password)
    await restoreBackup(data)
    console.log('Restored ' + data.length + ' tables.')
  } else {
    const folder = join(home, '../backups')
    const backup = await makeBackup(password)
    openBackup(backup, password) // a backup that can't be opened is worse than none
    await mkdir(folder, { recursive: true })
    const path = join(folder, new Date().toISOString().slice(0, 19).replace('T', '_').replaceAll(':', '-') + '.imbackup')
    await writeFile(path, backup, { flag: 'wx' })
    console.log(`Saved ${path} (${Math.ceil(backup.length / 1024)} KB). Copy it somewhere else as well.`)
  }
  await closeDb()
  process.exit(0)
} catch (e) {
  console.error((e as Error).message)
  process.exit(1)
}
