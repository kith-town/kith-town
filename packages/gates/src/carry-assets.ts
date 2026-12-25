/**
 * Keeps the last release's hashed files in the next one.
 *
 * A Worker version serves only the files it was deployed with, and a release takes a while to
 * reach everywhere: for a minute or two a browser can hold the old HTML and ask the new version
 * for a stylesheet or script that went with the old one, and gets a bare page. So before a
 * deploy, this copies the live site's hashed files into the build beside the new ones.
 *
 * The build carries its own list at {@link CARRIED_PATH}: the files it was built with, and the
 * older ones it still holds with when each was replaced. The next deploy reads the live list,
 * downloads those files from the live site and writes its own. A file goes a day after the
 * release that replaced it (an open tab that asks later reloads: `installChunkRecovery`).
 *
 * It never stops a deploy: a site that is down has to be deployable. What could not be carried
 * is said in the log.
 */

import { existsSync } from 'node:fs'
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** Where a build lists its hashed files, for the next release to carry. */
export const CARRIED_PATH = '/release-assets.json'

/** How long a replaced file is still served. */
const KEEP_MS = 24 * 60 * 60 * 1000
/** The most files kept from before the last release: a version holds 20,000 in all. */
const MAX_OLDER = 2000
/** Downloads at once. */
const LANES = 16
const TRIES = 3
const TIMEOUT_MS = 20_000
/** The longest it holds up a deploy; what is left by then is not carried. */
const BUDGET_MS = 2 * 60_000

interface AssetList {
  /** The files the release was built with. */
  readonly current: readonly string[]
  /** Files of earlier releases it still serves, and when each was replaced (epoch ms). */
  readonly older: Readonly<Record<string, number>>
}

export interface CarryOptions {
  /** The built static files, whose root is the site's `/`. */
  readonly dir: string
  /** The live site: `https://kith.town`. */
  readonly site: string
  /** The folder of content-hashed files, as it is served: `/assets/`, or Astro's `/_astro/`. */
  readonly prefix: string
  readonly fetch?: (url: string, init?: RequestInit) => Promise<Response>
  readonly now?: () => number
  /** The longest the whole of it takes, in milliseconds. Default two minutes. */
  readonly budget?: number
  /** The wait before a second try, in milliseconds; the third waits twice that. */
  readonly pause?: number
  readonly log?: (line: string) => void
}

/** What was carried, and what the live site listed but would not give. */
export interface Carried {
  readonly carried: readonly string[]
  readonly missing: readonly string[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Whether a path the live site names is a plain file in the hashed folder: it becomes a path on disk. */
const isHashed = (path: unknown, prefix: string): path is string =>
  typeof path === 'string' &&
  path.startsWith(prefix) &&
  /^[\w./~@+-]+$/.test(path) &&
  !path.split('/').some((part, i) => i > 0 && (part === '' || part === '.' || part === '..'))

function readList(text: string, prefix: string): AssetList | null {
  let list: unknown
  try {
    list = JSON.parse(text)
  } catch {
    // A single-page app answers a missing file with its HTML.
    return null
  }
  if (!isRecord(list) || !Array.isArray(list.current) || !isRecord(list.older)) return null
  const older = Object.entries(list.older).filter(
    (entry): entry is [string, number] => isHashed(entry[0], prefix) && typeof entry[1] === 'number'
  )
  return {
    current: list.current.filter(path => isHashed(path, prefix)),
    older: Object.fromEntries(older)
  }
}

/** The hashed files a page's HTML names. */
function named(html: string, prefix: string): string[] {
  const paths = [...html.matchAll(/["'(]([^"'()\s]+)["')]/g)].map(m => m[1])
  return [...new Set(paths.filter(path => isHashed(path, prefix)))]
}

/** Copies the live release's hashed files into a build, and writes the build's own list. */
export async function carryAssets(options: CarryOptions): Promise<Carried> {
  const { dir, prefix, pause = 1000 } = options
  if (!/^\/(?:[\w-]+\/)+$/.test(prefix)) throw new Error(`'${prefix}' is no folder: /assets/, say`)
  const site = new URL(options.site).origin
  const get = options.fetch ?? fetch
  const log = options.log ?? ((line: string) => process.stdout.write(`${line}\n`))
  const now = (options.now ?? Date.now)()
  const deadline = AbortSignal.timeout(options.budget ?? BUDGET_MS)
  const folder = join(dir, prefix)
  if (!existsSync(folder)) throw new Error(`the build has no ${folder}`)

  /** A live file's answer, null when the site has none; throws when it cannot be reached. */
  const read = async <T>(path: string, take: (res: Response) => Promise<T>): Promise<T | null> => {
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await get(`${site}${path}`, {
          signal: AbortSignal.any([deadline, AbortSignal.timeout(TIMEOUT_MS)])
        })
        if (res.ok) return await take(res)
        await res.body?.cancel()
        if (res.status < 500 && res.status !== 429) return null
        throw new Error(`${path} answered ${res.status}`)
      } catch (error) {
        if (attempt === TRIES || deadline.aborted) throw error
        await new Promise(done => setTimeout(done, pause * attempt))
      }
    }
  }

  const current = (await readdir(folder, { recursive: true, withFileTypes: true }))
    .filter(file => file.isFile())
    .map(file => join(file.parentPath, file.name).slice(folder.length).replaceAll('\\', '/'))
    .map(name => `${prefix}${name}`)
    .sort()
  const built = new Set(current)

  let live: AssetList | null = null
  try {
    live = await read(CARRIED_PATH, async res => readList(await res.text(), prefix))
    // A release from before this list: at least what its home page needs to be styled.
    live ??= {
      current: (await read('/', async res => named(await res.text(), prefix))) ?? [],
      older: {}
    }
  } catch (error) {
    log(`carry-assets: could not read ${site}, so nothing is carried (${String(error)})`)
  }

  const wanted = new Map<string, number>()
  for (const path of live?.current ?? []) if (!built.has(path)) wanted.set(path, now)
  const older = Object.entries(live?.older ?? {})
    .filter(([path, at]) => !built.has(path) && !wanted.has(path) && now - at < KEEP_MS)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_OLDER)
  for (const [path, at] of older) wanted.set(path, at)

  const kept: Record<string, number> = {}
  const missing: string[] = []
  const queue = [...wanted]
  const lane = async (): Promise<void> => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [path, at] = next
      if (deadline.aborted) {
        missing.push(path)
        continue
      }
      const body = await read(path, async res =>
        // The page a single-page app gives for a file it doesn't have.
        (res.headers.get('content-type') ?? '').startsWith('text/html')
          ? null
          : new Uint8Array(await res.arrayBuffer())
      ).catch(() => null)
      if (body === null) {
        missing.push(path)
        continue
      }
      const file = join(dir, path)
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, body)
      kept[path] = at
    }
  }
  await Promise.all(Array.from({ length: LANES }, lane))

  const list: AssetList = { current, older: kept }
  await writeFile(join(dir, CARRIED_PATH), JSON.stringify(list))
  const carried = Object.keys(kept).sort()
  log(`carry-assets: ${carried.length} files of earlier releases kept beside ${current.length} new`)
  if (missing.length > 0) log(`carry-assets: ${site} did not give ${missing.sort().join(' ')}`)
  return { carried, missing }
}
