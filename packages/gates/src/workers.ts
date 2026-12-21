import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { WranglerObservability } from '@kithtown/worker/errors/check'
import { wranglerProblems } from '@kithtown/worker/errors/check'
import type { CheckContext, CheckSpec } from './registry'
import type { GateEntry, Manifest } from './repo'
import { builtinCheck, report } from './repo'

/** The defaults of `WorkersOptions`. */
export const WORKERS_DEFAULTS: {
  readonly dir: string
  readonly entry: string
  readonly scripts: readonly string[]
  readonly sameScripts: readonly string[]
  readonly sharedKeys: readonly string[]
  readonly types: string
} = {
  dir: 'apps',
  entry: 'src/worker/index.ts',
  scripts: ['dev', 'test', 'typecheck', 'deploy'],
  sameScripts: ['deploy'],
  sharedKeys: ['compatibility_date', 'compatibility_flags', 'observability', 'upload_source_maps'],
  types: 'worker-configuration.d.ts'
}

/** What the `workers` gate holds every Cloudflare Worker in a repo to. */
export interface WorkersOptions extends GateEntry {
  /**
   * Every Worker, as its repo-relative app folder (`apps/web`): the one list. An app under
   * `dir` with a `wrangler.jsonc` that is not here fails, and so does one here without it.
   */
  readonly workers: readonly string[]
  /** The folder whose children are the apps. Default `apps`. */
  readonly dir?: string
  /** Each Worker's `main`, relative to its app; it must exist. Default `src/worker/index.ts`. */
  readonly entry?: string
  /** Scripts every Worker's `package.json` has. Default `dev`, `test`, `typecheck`, `deploy`. */
  readonly scripts?: readonly string[]
  /** Scripts that read the same in every Worker. Default `deploy`. */
  readonly sameScripts?: readonly string[]
  /**
   * `wrangler.jsonc` keys every Worker sets to the same value. Default the compatibility date and
   * flags, `observability` and `upload_source_maps`.
   */
  readonly sharedKeys?: readonly string[]
  /** The generated `Env` types each Worker commits; `false` for none. Default `worker-configuration.d.ts`. */
  readonly types?: string | false
  /** Also require Workers Logs, Workers Issues and source maps on in each. Default `true`. */
  readonly observability?: boolean
}

/** One Worker as the gate reads it. */
export interface WorkerApp {
  /** Repo-relative, e.g. `apps/web`. */
  readonly app: string
  readonly config: Readonly<Record<string, unknown>>
  readonly scripts: Readonly<Record<string, string>>
  /** Repo-relative paths that exist, of the ones the gate asks about (the entry, the types). */
  readonly present: ReadonlySet<string>
}

interface BunJsonc {
  readonly JSONC: { parse(text: string): unknown }
}

/** Bun's JSONC parser: a `wrangler.jsonc` is heavily commented, so never a text match. */
function parseJsonc(text: string): Record<string, unknown> {
  const runtime = (globalThis as { Bun?: BunJsonc }).Bun
  if (!runtime) throw new Error('workers: this gate reads wrangler.jsonc and runs under Bun only')
  return runtime.JSONC.parse(text) as Record<string, unknown>
}

/** Every app under `root/<dir>` with a `wrangler.jsonc`, sorted. */
export function loadWorkers(root: string, options: WorkersOptions): WorkerApp[] {
  const dir = options.dir ?? WORKERS_DEFAULTS.dir
  const entry = options.entry ?? WORKERS_DEFAULTS.entry
  const types = options.types ?? WORKERS_DEFAULTS.types
  if (!existsSync(join(root, dir))) return []
  return readdirSync(join(root, dir), { withFileTypes: true })
    .filter(d => d.isDirectory() && existsSync(join(root, dir, d.name, 'wrangler.jsonc')))
    .map(d => `${dir}/${d.name}`)
    .sort()
    .map(app => {
      const manifest = join(root, app, 'package.json')
      const scripts = existsSync(manifest)
        ? ((JSON.parse(readFileSync(manifest, 'utf8')) as Manifest).scripts ?? {})
        : {}
      const asked = [entry, ...(types === false ? [] : [types])].map(file => `${app}/${file}`)
      return {
        app,
        config: parseJsonc(readFileSync(join(root, app, 'wrangler.jsonc'), 'utf8')),
        scripts,
        present: new Set(asked.filter(path => existsSync(join(root, path))))
      }
    })
}

/** Every way the Workers differ from one shape, one line each; empty when they agree. */
export function workersProblems(workers: readonly WorkerApp[], options: WorkersOptions): string[] {
  const entry = options.entry ?? WORKERS_DEFAULTS.entry
  const scripts = options.scripts ?? WORKERS_DEFAULTS.scripts
  const types = options.types ?? WORKERS_DEFAULTS.types
  const problems: string[] = []
  const found = workers.map(w => w.app)
  for (const app of found.filter(a => !options.workers.includes(a)))
    problems.push(`${app}: has a wrangler.jsonc but is not one of the gate's workers`)
  for (const app of options.workers.filter(a => !found.includes(a)))
    problems.push(`${app}: is one of the gate's workers but has no wrangler.jsonc`)

  for (const w of workers) {
    if (w.config.main !== entry)
      problems.push(`${w.app}: main is ${JSON.stringify(w.config.main)}, not "${entry}"`)
    else if (!w.present.has(`${w.app}/${entry}`))
      problems.push(`${w.app}: main ${entry} does not exist`)
    // Unset, `routes` silently decides whether the workers.dev address is live.
    if (typeof w.config.workers_dev !== 'boolean')
      problems.push(`${w.app}: workers_dev is unset; set it to true or false`)
    for (const script of scripts)
      if (w.scripts[script] === undefined) problems.push(`${w.app}: no "${script}" script`)
    if (types !== false && !w.present.has(`${w.app}/${types}`))
      problems.push(`${w.app}: no ${types}; generate it with \`wrangler types\``)
    if (options.observability !== false)
      problems.push(...wranglerProblems(w.app, w.config as WranglerObservability))
  }

  const differ = (label: string, read: (w: WorkerApp) => unknown): void => {
    const values = workers.map(w => JSON.stringify(read(w)) ?? 'unset')
    if (new Set(values).size <= 1) return
    problems.push(
      `${label} differs:\n${workers.map((w, i) => `      ${w.app}: ${values[i]}`).join('\n')}`
    )
  }
  for (const key of options.sharedKeys ?? WORKERS_DEFAULTS.sharedKeys)
    differ(`wrangler.jsonc "${key}"`, w => w.config[key])
  for (const script of options.sameScripts ?? WORKERS_DEFAULTS.sameScripts)
    differ(`script "${script}"`, w => w.scripts[script])
  return problems
}

/** Runs the workers gate at `context.root`. */
export function runWorkers(context: CheckContext, options: WorkersOptions): number {
  const workers = loadWorkers(context.root, options)
  // A gate that found no Workers proves nothing.
  if (workers.length === 0) {
    context.error(
      `workers: found no ${options.dir ?? WORKERS_DEFAULTS.dir}/*/wrangler.jsonc: wrong root or dir?`
    )
    return 1
  }
  return report(
    context,
    'workers',
    workersProblems(workers, options),
    `${workers.length} Workers share one shape (${options.entry ?? WORKERS_DEFAULTS.entry})`
  )
}

/**
 * Every Cloudflare Worker keeps one shape, so a reader never asks per app: each is listed (a new
 * one can't skip the gate), `main` is one path and exists, `workers_dev` is explicit, every app
 * has the same scripts (the deploy one alike), its generated `Env` types are committed, the
 * shared `wrangler.jsonc` keys are equal (printed as a diff), and Workers Logs, Workers Issues and
 * source maps are on: a Worker with Issues off looks exactly like a healthy one with no errors.
 * Runs under Bun.
 */
export function workers(options: WorkersOptions): CheckSpec {
  return builtinCheck(
    {
      id: 'workers',
      guards:
        'the Workers share one shape: one entry, one script set, Env types, equal shared wrangler keys, Logs + Issues + source maps on',
      fix: "make the app match the others (the failure names each rule); a new Worker joins the gate's workers list"
    },
    options,
    context => runWorkers(context, options)
  )
}
