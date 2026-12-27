import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** The folder where pictures are kept, as a test looks at it. Names are without ".webp". */
export function photoFiles(folder: string) {
  const path = (name: string) => join(folder, name + '.webp')
  const kept = new Map<string, Buffer>()
  return {
    names: () => (existsSync(folder) ? readdirSync(folder).map((f) => f.replace('.webp', '')) : []),
    get size() {
      return this.names().length
    },
    get: (name: string) => readFileSync(path(name)),
    has: (name: string) => existsSync(path(name)),
    bytes: (name: string) => statSync(path(name)).size,
    /** One that has been there for long. */
    set(name: string, bytes: number) {
      writeFileSync(path(name), Buffer.alloc(bytes))
      utimesSync(path(name), new Date('2026-01-01'), new Date('2026-01-01'))
    },
    delete: (name: string) => rmSync(path(name)),
    /** Makes a picture that can't be removed: a folder with something in it, under its name. */
    jam(name: string) {
      kept.set(name, readFileSync(path(name)))
      rmSync(path(name))
      mkdirSync(join(path(name), 'x'), { recursive: true })
    },
    free(name: string) {
      rmSync(path(name), { recursive: true })
      writeFileSync(path(name), kept.get(name)!)
    },
  }
}
