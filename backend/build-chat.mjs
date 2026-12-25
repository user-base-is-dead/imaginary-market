/*
 * Builds the C++ server (cpp-backend): npm run build
 * It needs a C++20 compiler, cmake, ninja, OpenSSL, libpq, libsodium and zlib. On Windows all of them come with MSYS2
 * (https://www.msys2.org), in its UCRT64 shell:
 *   pacman -S --needed mingw-w64-ucrt-x86_64-{gcc,cmake,ninja,openssl,postgresql,libsodium,zlib,jsoncpp}
 * The first build also fetches Drogon and jwt-cpp from GitHub and takes a few minutes.
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { delimiter, join } from 'node:path'

const cwd = join(import.meta.dirname, 'cpp-backend')
const TOOLS = 'C:\\msys64\\ucrt64\\bin'
const env = { ...process.env }
if (process.platform === 'win32' && existsSync(TOOLS)) env.PATH = TOOLS + delimiter + (env.PATH ?? env.Path ?? '')

function run(command, args) {
  const { status, error } = spawnSync(command, args, { cwd, env, stdio: 'inherit' })
  if (status === 0) return
  console.error(error ? `${command} was not found. See the top of build-chat.mjs for what has to be installed.` : `${command} failed.`)
  process.exit(1)
}

run('cmake', ['-G', 'Ninja', '-S', '.', '-B', 'build', '-DCMAKE_BUILD_TYPE=Release', ...process.argv.slice(2)])
// A few cores stay free, so the computer can still be used meanwhile.
run('ninja', ['-C', 'build', '-j', String(Math.max(1, Math.floor(availableParallelism() * 0.7)))])
console.log('Built. "npm run dev" starts it together with the market.')
