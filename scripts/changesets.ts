#!/usr/bin/env bun
/**
 * The `changesets` gate. `kithtown` has at most one breaking version a calendar month (UTC), so the
 * sites take one planned upgrade: fails when a changeset, or a version npm doesn't have yet, would
 * make a second. Asks npm only when there is one of those. Also fails on a changeset that names a
 * package `.changeset/config.json` ignores (the frozen starter), which would hold up every release.
 *
 * On a push to `main` it only warns: a red `main` would stop Release from publishing what is ready.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** The bump a changeset's front matter gives `name`, or undefined. */
export function bumpOf(changeset: string, name: string): string | undefined {
  const front = /^---\r?\n([\s\S]*?)^---/m.exec(changeset)?.[1] ?? ''
  for (const line of front.split('\n')) {
    const [pkg, bump] = line.split(':').map(part => part.trim().replace(/^["']|["']$/g, ''))
    if (pkg === name) return bump
  }
  return undefined
}

/**
 * The breaking version that leaves no room for another in `now`'s month, or undefined. `times` is
 * npm's list of when each version came out, `version` the kit's here, and `pending` whether a
 * changeset would break it again.
 */
export function inTheWay(
  times: Readonly<Record<string, string>>,
  now: Date,
  version: string,
  pending: boolean
): string | undefined {
  const unpublished = version.endsWith('.0.0') && times[version] === undefined
  // Versioned but not out yet: the changeset would have to wait for a month of its own.
  if (unpublished && pending) return version
  if (!unpublished && !pending) return undefined
  const month = now.toISOString().slice(0, 7)
  return Object.keys(times).find(v => /^\d+\.0\.0$/.test(v) && times[v]?.startsWith(month))
}

function json<T>(path: string): T {
  return JSON.parse(readFileSync(join(import.meta.dir, '..', path), 'utf8')) as T
}

async function problems(): Promise<string[]> {
  const dir = join(import.meta.dir, '..', '.changeset')
  const changesets = readdirSync(dir)
    .filter(file => file.endsWith('.md'))
    .map(file => ({ file, text: readFileSync(join(dir, file), 'utf8') }))
  const { ignore } = json<{ ignore: string[] }>('.changeset/config.json')
  const found = changesets.flatMap(({ file, text }) =>
    ignore
      .filter(name => bumpOf(text, name) !== undefined)
      .map(name => `${file}: ${name} is frozen. Take it out of the changeset.`)
  )
  const pending = changesets.filter(({ text }) => bumpOf(text, 'kithtown') === 'major')
  const { version } = json<{ version: string }>('packages/kithtown/package.json')
  if (pending.length === 0 && !version.endsWith('.0.0')) return found
  const response = await fetch('https://registry.npmjs.org/kithtown')
  if (!response.ok) throw new Error(`npm answered ${response.status} for kithtown`)
  const { time } = (await response.json()) as { time: Record<string, string> }
  const other = inTheWay(time, new Date(), version, pending.length > 0)
  if (other !== undefined) {
    const what = pending.map(({ file }) => file).join(', ') || `kithtown ${version}`
    found.push(
      `${what}: kithtown ${other} is this month's breaking version. Keep the old beside the new, marked @deprecated, and remove it next month.`
    )
  }
  return found
}

if (import.meta.main) {
  const found = await problems()
  for (const problem of found) console.error(problem)
  process.exit(found.length > 0 && process.env['GITHUB_EVENT_NAME'] !== 'push' ? 1 : 0)
}
