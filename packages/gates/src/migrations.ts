import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CheckContext, CheckSpec } from './registry'
import type { GateEntry } from './repo'
import { builtinCheck } from './repo'

/** How `migrations` reads the repo. */
export interface MigrationsOptions extends GateEntry {
  /** The D1 migrations folder, relative to the root (`apps/web/migrations`). */
  readonly dir: string
  /** The branch production deploys from. Default `main`, read as `origin/main`. */
  readonly branch?: string
  /** Fail, not skip, when the branch can't be read. Default: when `CI` is set. */
  readonly ci?: boolean
  /**
   * Migrations on main that may change to one exact text, by name: that text's git blob id
   * (`git hash-object`). Only for one production has not run, since D1 never reruns a migration;
   * a database that has run it keeps what the old text did. Take the entry out once it is merged.
   */
  readonly amended?: Readonly<Record<string, string>>
  /** Runs git; the real one by default (tests replace it). */
  readonly git?: Git
}

/** Runs git with `args` in the root. */
export type Git = (args: readonly string[]) => { ok: boolean; out: string }

const gitIn =
  (cwd: string): Git =>
  args => {
    const proc = spawnSync('git', args, { cwd, encoding: 'utf8' })
    return { ok: proc.status === 0, out: (proc.stdout ?? '').trim() }
  }

const NAME = /^(\d{4})_[a-z0-9_]+\.sql$/

/** A statement that removes or renames what a released Worker may still read. */
const DESTRUCTIVE: readonly RegExp[] = [
  /\bdrop\s+(table|view)\b/i,
  /\balter\s+table\s+\S+\s+drop\b/i,
  /\brename\b/i
]

/** The line that records why a destructive migration is safe to ship now. */
const CONTRACT = /^--\s*contract:\s*\S/m

/** Git's blob id for `text`, as `git hash-object` computes it. */
export function blobId(text: string): string {
  const body = Buffer.from(text, 'utf8')
  return createHash('sha1').update(`blob ${body.byteLength}\0`).update(body).digest('hex')
}

const withoutComments = (sql: string): string => sql.replace(/--[^\n]*/g, '')

/** Every problem with `head` (name to text) against `base` (name to blob id on main), one per line. */
export function migrationProblems(
  base: ReadonlyMap<string, string>,
  head: ReadonlyMap<string, string>,
  amended: Readonly<Record<string, string>> = {}
): string[] {
  const problems: string[] = []
  for (const [name, blob] of base) {
    const text = head.get(name)
    if (text === undefined) problems.push(`${name} is on main and was deleted`)
    else if (blobId(text) !== blob && blobId(text) !== amended[name])
      problems.push(`${name} is on main and was changed`)
  }
  const highest = Math.max(0, ...[...base.keys()].map(n => Number(n.match(NAME)?.[1] ?? 0)))
  const numbers = new Map<string, string>()
  for (const [name, text] of head) {
    const number = name.match(NAME)?.[1]
    if (number === undefined) {
      problems.push(`${name} is not named NNNN_snake_case.sql`)
      continue
    }
    const taken = numbers.get(number)
    if (taken) problems.push(`${name} reuses ${taken}'s number ${number}`)
    numbers.set(number, name)
    if (base.has(name)) continue
    if (Number(number) <= highest) {
      problems.push(`${name} is new but numbered at or below main's highest (${highest})`)
    }
    if (DESTRUCTIVE.some(re => re.test(withoutComments(text))) && !CONTRACT.test(text)) {
      problems.push(
        `${name} drops or renames a table, view or column with no \`-- contract:\` line ` +
          'saying no deployed Worker still reads it'
      )
    }
  }
  return problems
}

/** name to blob id of each migration on the branch, or null when it can't be read. */
export function baseMigrations(git: Git, dir: string, branch = 'main'): Map<string, string> | null {
  const ref = `origin/${branch}`
  if (!git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).ok) {
    git(['fetch', '--no-tags', '--quiet', '--depth=1', 'origin', `+${branch}:refs/remotes/${ref}`])
  }
  const tree = git(['ls-tree', ref, '--', `${dir.replace(/\/+$/, '')}/`])
  if (!tree.ok) return null
  const base = new Map<string, string>()
  for (const line of tree.out.split('\n').filter(Boolean)) {
    const match = line.match(/^\d+ blob ([0-9a-f]+)\t(?:.*\/)?([^/]+)$/)
    if (match?.[1] && match[2]) base.set(match[2], match[1])
  }
  return base
}

/** Runs the migrations gate at `context.root`. */
export function runMigrations(context: CheckContext, options: MigrationsOptions): number {
  const { dir } = options
  const branch = options.branch ?? 'main'
  const full = join(context.root, dir)
  const head = new Map(
    (existsSync(full) ? readdirSync(full) : [])
      .filter(name => name.endsWith('.sql'))
      .sort()
      .map(name => [name, readFileSync(join(full, name), 'utf8')] as const)
  )
  const base = baseMigrations(options.git ?? gitIn(context.root), dir, branch)
  if (base === null) {
    const why = `could not read origin/${branch}, so there is nothing to compare ${dir} with`
    if (options.ci ?? Boolean(process.env.CI)) {
      context.error(`migrations: ${why}`)
      return 1
    }
    context.log(`migrations: SKIPPED locally: ${why} (CI runs it).`)
    return 0
  }
  // Nothing here is a wrong `dir` (or every migration deleted), never a pass. An empty main is a
  // repo adding its first migration: each one is checked as new.
  if (head.size === 0) {
    context.error(`migrations: found ${base.size} migration(s) on ${branch} and none in ${dir}`)
    return 1
  }
  const problems = migrationProblems(base, head, options.amended)
  if (problems.length > 0) {
    context.error(`migrations: ${problems.length} problem(s) in ${dir}:`)
    for (const problem of problems) context.error(`  ${problem}`)
    return 1
  }
  context.log(
    `migrations: ${base.size} migration(s) on ${branch} unchanged; ${head.size - base.size} new, each numbered after them`
  )
  return 0
}

/**
 * D1 migrations only append, and append only what the live Worker survives. Wrangler records a
 * migration by name and never reruns it, while every test database is built from the files' text,
 * so an edited migration passes every suite and fails in production. Fails, against `main`, on a
 * changed or deleted migration, a new one not numbered after the rest or not `NNNN_snake_case.sql`,
 * and a drop or rename with no `-- contract:` line saying no deployed Worker reads it.
 */
export function migrations(options: MigrationsOptions): CheckSpec {
  return builtinCheck(
    {
      id: 'migrations',
      guards:
        'a D1 migration on main is never edited or deleted; a new one numbers after them, and drops or renames only with a `-- contract:` line',
      fix: 'put the change in a new, higher-numbered migration; a drop or rename ships once no deployed Worker reads it'
    },
    options,
    context => runMigrations(context, options)
  )
}
