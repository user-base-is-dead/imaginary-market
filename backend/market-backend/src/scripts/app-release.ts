/*
 * Gives everybody a new version of the Android app. The site has to be running:
 *   npm run app-release -- 1.1 "New: what is new" "Fixed: what works again"
 *   npm run app-release -- 1.1 "..." --required      older versions stop until they are updated
 * It makes the app for APP_ORIGIN (android-app/build.mjs), puts the file where the chat server offers it, and asks the site
 * itself whether phones really get it. If anything is wrong, nothing is left behind.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { and, desc, eq } from 'drizzle-orm'
import { env, home } from '../env.js'

type Apk = { file: string; code: number; version: string; key: string }

const args = process.argv.slice(2)
const required = args.includes('--required')
const [version = '', ...lines] = args.filter((a) => a !== '--required')
const notes = lines.join('\n').trim()
const folder = join(home, 'cpp-backend/releases')
const name = `ImaginaryMarket-${version}.apk`
const target = join(folder, name)

/** Asks android-app/build.mjs. It says how it goes on the screen, and what came out on its last line. */
function app(...options: string[]): Apk {
  const { status, stdout } = spawnSync(process.execPath, [join(home, '../android-app/build.mjs'), ...options], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
  if (status !== 0) throw Error('Nothing was released.')
  return JSON.parse(stdout.trim().split('\n').at(-1)!) as Apk
}

const hash = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')

/** What a phone would get now. */
async function offered() {
  const res = await fetch(`${env.appOrigin}/v1/app/version?platform=android`).catch(() => null)
  if (!res?.ok) throw Error(`${env.appOrigin} doesn't answer. Start the site first.`)
  return (await res.json()) as { minVersion: number; latest: { versionCode: number; downloadUrl: string } | null }
}

async function until(good: (now: Awaited<ReturnType<typeof offered>>) => boolean, problem: string) {
  for (let i = 0; i < 15; i++) {
    if (good(await offered())) return
    await wait(2000)
  }
  throw Error(problem)
}

try {
  if (!/^\d+(\.\d+)+$/.test(version) || !notes) throw Error('Usage: npm run app-release -- 1.1 "What is new"')
  if (existsSync(target)) throw Error(`${name} is out already. Take a new version.`)
  await offered()

  const { db, schema, closeDb } = await import('../db/client.js')
  const { appPlatforms, appReleases } = schema
  const android = eq(appReleases.platform, 'android')
  const [last] = await db.select().from(appReleases).where(android).orderBy(desc(appReleases.versionCode)).limit(1)
  const code = (last?.versionCode ?? 1) + 1 // number 1 is the test app that "npm run phone" makes

  const made = app('apk', '--site', env.appOrigin, '--code', String(code), '--name', version)
  const lastFile = last && join(folder, last.downloadUrl.split('/').at(-1)!)
  if (lastFile && existsSync(lastFile) && app('read', '--file', lastFile).key !== made.key) {
    throw Error('It has another key than the last version, so phones would refuse it. Nothing was released.')
  }

  try {
    await mkdir(folder, { recursive: true })
    await copyFile(made.file, target)
    const downloadUrl = `${env.appOrigin}/v1/app/download/${name}`
    await db.insert(appReleases).values({ platform: 'android', versionCode: code, versionName: version, notes, downloadUrl })
    await until((now) => now.latest?.versionCode === code, 'The site does not offer it.')
    const got = await fetch(downloadUrl)
    if (!got.ok || hash(await got.bytes()) !== hash(await readFile(target))) throw Error('The site hands out another file.')
  } catch (e) {
    await db.delete(appReleases).where(and(android, eq(appReleases.versionCode, code)))
    await rm(target, { force: true })
    throw Error(`${(e as Error).message} Taken back, nothing was released.`)
  }
  console.log(`Version ${version} (${code}) is out: ${env.appOrigin}/v1/app/download/${name}`)

  if (required) {
    await db.update(appPlatforms).set({ minVersion: code }).where(eq(appPlatforms.platform, 'android'))
    await until((now) => now.minVersion === code, 'It is out, but older versions still work.')
    console.log('Older versions have to be updated now.')
  }
  await closeDb()
  process.exit(0)
} catch (e) {
  console.error((e as Error).message)
  process.exit(1)
}
