/*
 * Makes the Android app. Run in the "android-app" folder:
 *   npm run apk        the app for the site on this computer, into "out". For trying things out, not for customers
 *   npm run phone      puts that app on a phone and opens it: one connected by cable, or else a pretend phone on this computer
 *   npm run apk -- --site https://example.com      the app for the real site. It needs your own key: see signing.example.properties
 * A new version for everybody goes out with "npm run app-release" in the "backend" folder, which uses this file too.
 *
 * Java, the Android SDK and everything Gradle downloads are in the folder "android-tools" next to the project, or where
 * IM_ANDROID_TOOLS says. Without that folder the computer's own JAVA_HOME and ANDROID_HOME count.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const here = import.meta.dirname
const windows = process.platform === 'win32'
const program = (...path) => join(...path) + (windows ? '.exe' : '')
const PACKAGE = 'com.imaginarymarket.app'
const LOCAL_SITE = 'http://localhost:5173'

function environment() {
  const env = { ...process.env }
  const tools = resolve(env.IM_ANDROID_TOOLS?.trim() || join(here, '../../android-tools'))
  if (existsSync(join(tools, 'jdk-21'))) {
    const home = join(tools, 'android-home')
    const tmp = join(tools, 'tmp')
    Object.assign(env, {
      JAVA_HOME: join(tools, 'jdk-21'),
      ANDROID_HOME: join(tools, 'sdk'),
      ANDROID_SDK_ROOT: join(tools, 'sdk'),
      GRADLE_USER_HOME: join(tools, 'gradle-home'),
      ANDROID_USER_HOME: home,
      ANDROID_EMULATOR_HOME: home,
      ANDROID_AVD_HOME: join(home, 'avd'),
      ...(existsSync(tmp) && { TMP: tmp, TEMP: tmp, TMPDIR: tmp }),
    })
    delete env.ANDROID_PREFS_ROOT
  }
  if (!env.JAVA_HOME || !env.ANDROID_HOME) throw Error(`Java and the Android SDK were not found in ${tools}. Put them there, or set JAVA_HOME and ANDROID_HOME.`)
  return env
}

const env = environment()
const java = program(env.JAVA_HOME, 'bin', 'java')
const adb = program(env.ANDROID_HOME, 'platform-tools', 'adb')

/** Runs a program to its end. What it prints goes to the screen, or comes back with { read: true }. */
function run(command, args, { read = false, fine = false } = {}) {
  const { status, error, stdout, stderr } = spawnSync(command, args, {
    cwd: here,
    env,
    encoding: 'utf8',
    windowsHide: true,
    // The last line on stdout is for app-release; everything else goes to stderr.
    stdio: read ? ['ignore', 'pipe', 'pipe'] : ['ignore', 2, 2],
  })
  if (error) throw Error(`${command} could not be started: ${error.message}`)
  if (status !== 0 && !fine) throw Error((read && (stderr || stdout).trim()) || 'That did not work, see above.')
  return stdout ?? ''
}

/** What is really in the file: Android goes by this, not by its name. */
function readApk(file) {
  const versions = readdirSync(join(env.ANDROID_HOME, 'build-tools')).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  const buildTools = join(env.ANDROID_HOME, 'build-tools', versions.at(-1))
  const [, name, code, version] = /name='([^']+)' versionCode='(\d+)' versionName='([^']*)'/.exec(run(program(buildTools, 'aapt2'), ['dump', 'badging', file], { read: true })) ?? []
  const [, key] = /certificate SHA-256 digest: ([0-9a-f]{64})/.exec(run(java, ['-jar', join(buildTools, 'lib', 'apksigner.jar'), 'verify', '--print-certs', file], { read: true })) ?? []
  if (name !== PACKAGE || !key) throw Error(`${file} is not a signed app of ours.`)
  return { file, code: Number(code), version, key }
}

function makeApk({ site = LOCAL_SITE, code = '1', name = '1.0' }) {
  const address = new URL(site).origin
  if (!/^\d+(\.\d+)+$/.test(name) || !/^[1-9]\d{0,8}$/.test(code)) throw Error('A version is a name like 1.2 and a whole number.')
  // Android refuses plain http in the real app. Without https it is always the test app, with the test key.
  const real = address.startsWith('https:')
  if (real && !existsSync(join(here, 'signing.properties'))) throw Error('The app for a real site needs your own key. signing.example.properties says how to make it.')
  console.error(`Making version ${name} (${code}) for ${address} …`)
  run(java, [
    '-cp', join(here, 'gradle/wrapper/gradle-wrapper.jar'), 'org.gradle.wrapper.GradleWrapperMain',
    '--console=plain', '-q', real ? ':app:apkRelease' : ':app:apkPreview',
    `-PimSiteUrl=${address}`, `-PimVersionCode=${code}`, `-PimVersionName=${name}`,
  ])
  const made = readApk(join(here, 'out', `ImaginaryMarket-${name}.apk`))
  if (made.code !== Number(code) || made.version !== name) throw Error('The file says it is another version. Was another build running at the same time?')
  return { ...made, site: address, real }
}

const devices = () => [...run(adb, ['devices'], { read: true }).matchAll(/^(\S+)\tdevice$/gm)].map((m) => m[1])

/** A phone connected by cable (with USB debugging on), one that already runs here, or a new pretend one. */
async function findPhone() {
  const [found] = devices()
  if (found) return found
  const emulator = program(env.ANDROID_HOME, 'emulator', 'emulator')
  const avd = existsSync(emulator) && run(emulator, ['-list-avds'], { read: true }).split(/\r?\n/).find((line) => /^[\w.-]+$/.test(line))
  if (!avd) throw Error('No phone found. Connect one by cable and turn on USB debugging in its developer options.')
  console.error('Starting the pretend phone …')
  spawn(emulator, ['-avd', avd, '-no-boot-anim', '-no-metrics'], { env, detached: true, stdio: 'ignore' }).unref()
  for (let i = 0; i < 90; i++) {
    await wait(2000)
    const [phone] = devices()
    if (phone && run(adb, ['-s', phone, 'shell', 'getprop', 'sys.boot_completed'], { read: true, fine: true }).trim() === '1') return phone
  }
  throw Error('The pretend phone did not start.')
}

async function openOnPhone(options) {
  const made = makeApk(options)
  const phone = await findPhone()
  const on = (...args) => run(adb, ['-s', phone, ...args], { read: true })
  on('install', '-r', made.file)
  const { hostname, port } = new URL(made.site)
  // "localhost" on the phone is the phone itself: this leads it here.
  if (hostname === 'localhost') on('reverse', `tcp:${port || 80}`, `tcp:${port || 80}`)
  on('shell', 'am', 'start', '-n', `${PACKAGE}/.MainActivity`)
  const answers = hostname !== 'localhost' || (await fetch(`http://127.0.0.1:${port || 80}`, { signal: AbortSignal.timeout(8000) }).then(() => true, () => false))
  console.error(`It is open on ${phone}.${answers ? '' : ` Nothing answers at ${made.site} yet: start the site, then press "Try again" in the app.`}`)
}

const [action, ...rest] = process.argv.slice(2)
const options = {}
for (let i = 0; i < rest.length; i += 2) options[rest[i].replace(/^--/, '')] = rest[i + 1]

try {
  if (action === 'apk') console.log(JSON.stringify(makeApk(options)))
  else if (action === 'read' && options.file) console.log(JSON.stringify(readApk(resolve(options.file))))
  else if (action === 'phone') await openOnPhone(options)
  else throw Error('Use "npm run apk" or "npm run phone".')
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
}
