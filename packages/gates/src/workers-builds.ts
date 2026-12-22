/**
 * The commands Cloudflare Workers Builds runs for a site's Workers. The
 * dashboard holds one line per command, each a call to the site's own script,
 * so what a build does is reviewed in git; this module is the part every site
 * repeats: knowing the branch and commit, refusing to deploy off the
 * production branch or from another Worker's build, naming a branch's
 * Preview, and running a command table as a CLI. `deployPreset` is the
 * whole table most sites need, from their settings:
 *
 * ```ts
 * // tools/workers-builds.ts
 * const run = workersBuilds(
 *   deployPreset({ root: ROOT, site: { dir: 'apps/web', commitVar: 'PUBLIC_COMMIT_REF', database: { production: 'shared' } } }),
 *   { script: 'bun tools/workers-builds.ts' }
 * )
 * process.exit(run(process.argv.slice(2), process.env, nodeShell(ROOT)))
 * ```
 *
 * Or a table of the site's own:
 *
 * ```ts
 * // tools/workers-builds.ts
 * import { onlyOn, branchOf, nodeShell, workersBuilds } from '@kithtown/gates/workers-builds'
 *
 * const sh = nodeShell(ROOT)
 * const run = workersBuilds({
 *   deploy: (env, sh) => { onlyOn(branchOf(env, sh), 'main', true, 'deploy'); sh.run(['bunx', 'wrangler', 'deploy'], { cwd: WEB }) }
 * }, { script: 'bun tools/workers-builds.ts' })
 * process.exit(run(process.argv.slice(2), process.env, sh))
 * ```
 */

import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** The build's variables (`process.env`, or a test's stand-in). */
export type BuildEnv = Record<string, string | undefined>

/** What the commands touch outside themselves, so a site's tests can stand in for it. */
export interface Shell {
  /** Run a command with the build's output; throws when it fails. */
  run(cmd: readonly string[], opts?: { cwd?: string; env?: BuildEnv }): void
  /** A command's output, or null when it fails. */
  read(cmd: readonly string[], cwd?: string): string | null
  /** A file's text. */
  file(path: string): string
}

/** The real shell: child processes run from `root`, their output the build's. */
export function nodeShell(root: string): Shell {
  return {
    run(cmd, opts = {}) {
      process.stdout.write(`$ ${cmd.join(' ')}\n`)
      const [bin = '', ...args] = cmd
      const proc = spawnSync(bin, args, {
        cwd: opts.cwd ?? root,
        env: { ...process.env, ...opts.env },
        stdio: 'inherit'
      })
      if (proc.status !== 0) throw new Error(`${cmd.join(' ')} ${why(proc)}`)
    },
    read(cmd, cwd = root) {
      const [bin = '', ...args] = cmd
      const proc = spawnSync(bin, args, { cwd, encoding: 'utf8' })
      if (proc.status === 0) return proc.stdout
      if (proc.error) process.stderr.write(`${cmd.join(' ')} ${why(proc)}\n`)
      return null
    },
    file: path => readFileSync(path, 'utf8')
  }
}

/** Why a process failed: its exit code, the signal that killed it, or why it never started. */
function why(proc: {
  status: number | null
  signal: NodeJS.Signals | null
  error?: Error
}): string {
  if (proc.error) return `could not run: ${proc.error.message}`
  if (proc.signal) return `was killed by ${proc.signal}`
  return `exited ${proc.status}`
}

function git(sh: Shell, args: readonly string[]): string {
  const out = sh.read(['git', ...args])
  if (out === null) throw new Error(`git ${args.join(' ')} failed`)
  return out.trim()
}

/** The branch being built: Workers Builds names it (`WORKERS_CI_BRANCH`), else git does. */
export function branchOf(env: BuildEnv, sh: Shell): string {
  return env.WORKERS_CI_BRANCH || git(sh, ['rev-parse', '--abbrev-ref', 'HEAD'])
}

/** The commit being built: Workers Builds names it (`WORKERS_CI_COMMIT_SHA`), else git does. */
export function commitOf(env: BuildEnv, sh: Shell): string {
  return env.WORKERS_CI_COMMIT_SHA || git(sh, ['rev-parse', 'HEAD'])
}

/**
 * Refuse a command on the wrong branch: `want` true runs it only on the
 * production branch (a deploy), false never on it (a Preview).
 */
export function onlyOn(branch: string, production: string, want: boolean, what: string): void {
  if ((branch === production) !== want) {
    throw new Error(
      `${what} runs ${want ? 'only on' : 'never on'} ${production} (this is ${branch})`
    )
  }
}

/**
 * Refuse to deploy one Worker from another Worker's build. Workers Builds
 * renames every deploy in a build to that build's Worker
 * (`WRANGLER_CI_OVERRIDE_NAME`, or `CLOUDFLARE_CI_OVERRIDE_WORKER_NAME` for cf), so a bot deployed from the site's build
 * would replace the site.
 */
export function refuseOtherBuild(env: BuildEnv, worker: string, what: string): void {
  const building = env.WRANGLER_CI_OVERRIDE_NAME || env.CLOUDFLARE_CI_OVERRIDE_WORKER_NAME
  if (building && building !== worker) {
    throw new Error(`${what} belongs to the ${worker} build, not ${building}'s`)
  }
}

/**
 * A branch's Preview name: a DNS label, so `<name>-<worker>.<subdomain>` is
 * its host and the build can link to it before it exists. A label holds 63
 * characters, less the `-<worker>` after it.
 */
export function previewName(branch: string, worker: string): string {
  const room = 63 - `-${worker}`.length
  if (room < 1) throw new Error(`the Worker name '${worker}' leaves no room for a Preview name`)
  const name = branch
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, room)
    .replace(/-$/, '')
  if (!name) throw new Error(`branch '${branch}' names no Preview`)
  return name
}

/** Where a Preview answers: `https://<name>-<worker>.<subdomain>` (subdomain like `you.workers.dev`). */
export function previewOrigin(name: string, worker: string, subdomain: string): string {
  return `https://${name}-${worker}.${subdomain}`
}

/** The names in `wrangler … secret list --json` output, sorted. */
export function secretNames(json: string): string[] {
  return (JSON.parse(json) as { name: string }[]).map(s => s.name).sort()
}

/** The URL a `wrangler preview` output file (`WRANGLER_OUTPUT_FILE_PATH`) reports, without its trailing slash. */
export function previewUrlOf(ndjson: string): string | null {
  let url: string | null = null
  for (const line of ndjson.split('\n')) {
    if (!line.trim()) continue
    const entry = JSON.parse(line) as { type?: string; preview_urls?: (string | { url: string })[] }
    const first = entry.type === 'preview' ? entry.preview_urls?.[0] : undefined
    if (first) url = (typeof first === 'string' ? first : first.url).replace(/\/+$/, '')
  }
  return url
}

export interface PreviewOptions {
  /** The Preview's name (`previewName`). */
  name: string
  /** The commit, for the Preview's message (`<name>@<sha>`). */
  commit: string
  /** The site's directory, where its wrangler config is. */
  cwd: string
  /** Where the build linked to (`previewOrigin`): the Preview must answer there. */
  origin: string
}

/**
 * Upload a branch's Preview with `wrangler preview` and return its URL.
 * A Preview copies the base config's secrets when it is made, never after,
 * so one that lacks a secret the base has is deleted and made again first.
 * Throws when the Preview answers anywhere but `origin`.
 */
export function deployPreview(sh: Shell, opts: PreviewOptions): string {
  const { name, cwd } = opts
  const own = sh.read(
    ['bunx', 'wrangler', 'preview', 'secret', 'list', '--name', name, '--json'],
    cwd
  )
  if (own !== null) {
    const base = sh.read(
      ['bunx', 'wrangler', 'preview', 'base-config', 'secret', 'list', '--json'],
      cwd
    )
    if (base === null) {
      throw new Error("could not list the base config's secrets, to check the Preview has them all")
    }
    const have = new Set(secretNames(own))
    const missing = secretNames(base).filter(s => !have.has(s))
    if (missing.length > 0) {
      process.stdout.write(`${name} lacks ${missing.join(' ')}: recreating it.\n`)
      sh.run(['bunx', 'wrangler', 'preview', 'delete', '--name', name, '-y'], { cwd })
    }
  }
  const dir = mkdtempSync(join(tmpdir(), 'preview-'))
  let report = ''
  try {
    const out = join(dir, 'preview.ndjson')
    const message = `${name}@${opts.commit.slice(0, 12)}`
    sh.run(['bunx', 'wrangler', 'preview', '--name', name, '--message', message], {
      cwd,
      env: { WRANGLER_OUTPUT_FILE_PATH: out }
    })
    try {
      report = sh.file(out)
    } catch {
      // No file: wrangler reported nothing, as below.
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  const url = previewUrlOf(report)
  if (url === null) throw new Error('wrangler preview reported no Preview URL')
  if (url !== opts.origin) {
    throw new Error(`the Preview is at ${url}, but its links were built for ${opts.origin}`)
  }
  return url
}

/** Where a deploy goes: `TARGET`, as the shared Deploy names it. */
export type DeployTarget = 'production' | 'staging'

/**
 * The build's or deploy's target: `TARGET` in the environment, production when it is unset.
 * Any other value throws: a typo must never deploy to production.
 */
export function targetOf(env: BuildEnv): DeployTarget {
  const target = env.TARGET || 'production'
  // A preview's build and upload name their branch, never a target of their own.
  if (target === 'preview') return 'production'
  if (target !== 'production' && target !== 'staging')
    throw new Error(`TARGET is '${target}': it is production or staging`)
  return target
}

/** A preview goes up with `preview`, never with a command that would read it as production. */
function refusePreview(env: BuildEnv, command: string): void {
  if (env.TARGET === 'preview')
    throw new Error(`TARGET is 'preview': ${command} is for production or staging`)
}

/** One Workers Builds command. */
export type BuildCommand = (env: BuildEnv, sh: Shell) => void

/**
 * A CLI over a site's command table: the first argument names the command.
 * Returns the exit code (2 for an unknown command, 1 when it throws), and
 * prints the error as `FATAL: …`, which is what the build log shows.
 */
export function workersBuilds(
  commands: Readonly<Record<string, BuildCommand>>,
  options: { script: string }
): (argv: readonly string[], env: BuildEnv, sh: Shell) => number {
  return (argv, env, sh) => {
    const command = Object.hasOwn(commands, argv[0] ?? '') ? commands[argv[0] ?? ''] : undefined
    if (!command) {
      console.error(`usage: ${options.script} <${Object.keys(commands).join('|')}>`)
      return 2
    }
    try {
      command(env, sh)
      return 0
    } catch (error) {
      console.error(`FATAL: ${error instanceof Error ? error.message : String(error)}`)
      return 1
    }
  }
}

/** A site's D1 database, migrated before the Worker that reads it deploys. */
export interface DeployDatabase {
  /** The production database's name; with `cf` its id, since cf takes no names. */
  readonly production: string
  /** Staging's database: its name as `env.staging` in the wrangler config has it, or with `cf` its id. */
  readonly staging?: string
  /**
   * The Previews' database, migrated before a Preview uploads: a database of its own, named in
   * the site's config, or a `migrate` that knows how to reach it. Absent: none.
   */
  readonly preview?: string
  /**
   * Migrates one database. Default: `wrangler d1 migrations apply <name> --remote` in the
   * site's folder, with `--env staging` for staging's; with `cf`,
   * `cf d1 migrations apply <id> --dir migrations` there.
   */
  readonly migrate?: (name: string, sh: Shell) => void
}

/** A Preview per branch: `wrangler preview` under a name the build can link to first. */
export interface DeployPreview {
  /** The site's Worker, whose Previews these are. */
  readonly worker: string
  /** The account's workers.dev subdomain: `you.workers.dev`. */
  readonly subdomain: string
  /** The variable the build reads the Preview's origin from, so its absolute links name it. */
  readonly originVar: string
}

/**
 * Staging: the site's `env.staging` in its wrangler config (with `cf`, what its
 * `cloudflare.config.ts` gives for `--mode staging`), a Worker, database and address of its own.
 * Every build and deploy with `TARGET=staging` is for it.
 */
export interface DeployStaging {
  /** Variables the staging build gets besides the commit: its own origin, the Kith.town it talks to. */
  readonly vars: Readonly<Record<string, string>>
  /** Staging's Worker, as the config names it: what `builtConfig` must name before it ships. */
  readonly worker: string
  /**
   * SQL run on staging's database after its migrations, relative to the root (with `cf`, under
   * 128 KB) and safe to run again on every deploy: what staging alone has, such as every campaign bound to one channel.
   * Triggers it creates are dropped before the migrations, which may rebuild their tables.
   */
  readonly sql?: string
  /**
   * The built `_headers` file, relative to the root: a staging build adds `X-Robots-Tag: noindex`
   * to every path in it, so no search engine lists staging. Not needed with `cf`, whose build
   * always leaves it in one place.
   */
  readonly headers?: string
}

/** The site's Worker: its build and its deploy. */
export interface DeploySite {
  /** The site's folder, relative to the root, where its wrangler config is: `apps/web`. */
  readonly dir: string
  /**
   * The site's Worker's name in Workers Builds: a build of any other Worker refuses to deploy
   * it. Default `preview.worker`.
   */
  readonly worker?: string
  /**
   * The Worker's config as the build writes it, relative to the root
   * (`apps/web/dist/server/wrangler.json`, from the Astro adapter). With it, a deploy reads which
   * Worker was built and refuses any but its target's, before it migrates anything. Not
   * needed with `cf`, which always reads the one it ships (`CF_BUILT_CONFIG` in `dir`).
   */
  readonly builtConfig?: string
  /**
   * The build. Default `bun --filter web build`. With `cf`, a staging one ends in
   * `--mode staging`, so a script it runs must pass its last arguments to the builder.
   */
  readonly build?: readonly string[]
  /** The variable the build reads the commit from: the release every error report names. */
  readonly commitVar: string
  /** How much of the commit it gets. Default all of it. */
  readonly commitLength?: number
  /** Fetch the whole history before the build (a changelog page reads it). Default `false`. */
  readonly fullHistory?: boolean
  /** Runs just before the build, in CI: install a browser the build draws with, say. */
  readonly beforeBuild?: BuildCommand
  /** Staging (`TARGET=staging`). Absent: this site has none, and a staging build or deploy is refused. */
  readonly staging?: DeployStaging
  /** Runs after `wrangler deploy` on the production branch: a smoke check, say. `targetOf(env)` says where it went. */
  readonly afterDeploy?: BuildCommand
  readonly database?: DeployDatabase
  /** A Preview per branch (the `preview` command). Absent: no `preview` command. */
  readonly preview?: DeployPreview
}

/** The Discord bot's Worker, deployed from its own build. */
export interface DeployBot {
  /** The bot's folder, relative to the root: `apps/discord-bot`. */
  readonly dir: string
  /**
   * Its Worker's name in Workers Builds: a build of any other Worker refuses to deploy it,
   * since Workers Builds would rename the deploy to that Worker's.
   */
  readonly worker?: string
  /** Its staging Worker's name, as its config has it. */
  readonly stagingWorker?: string
  /** Runs after its `wrangler deploy`: registering its slash commands, say. `targetOf(env)` says where it went. */
  readonly afterDeploy?: BuildCommand
}

/** What `deployPreset` builds a site's commands from. */
export interface DeployPresetOptions {
  /** The repo root, which every folder here is relative to. */
  readonly root: string
  /** The branch that deploys to production. Default `main`. */
  readonly production?: string
  /**
   * The Workers are `cloudflare.config.ts`, and Cloudflare's `cf` does every step in wrangler's
   * place: the site and the bot both. No Previews (`site.preview`). Default `false`.
   */
  readonly cf?: boolean
  readonly site: DeploySite
  /** The bot (the `deploy-bot` command). Absent: none. With `site.staging`, its config has an `env.staging` too. */
  readonly bot?: DeployBot
}

/** Where a cf build writes the Worker it built, in the Worker's folder. */
const CF_OUTPUT = '.cloudflare/output/v1/workers/default'
/** The Worker's config in a cf build. */
export const CF_BUILT_CONFIG: string = `${CF_OUTPUT}/worker.config.json`

/** The variables the site's build reads: its commit and, off production with Previews, its origin. */
export function deployBuildEnv(
  options: DeployPresetOptions,
  branch: string,
  commit: string
): Record<string, string> {
  const { site } = options
  const vars: Record<string, string> = {
    [site.commitVar]: site.commitLength ? commit.slice(0, site.commitLength) : commit
  }
  if (site.preview) {
    const { worker, subdomain, originVar } = site.preview
    vars[originVar] =
      branch === (options.production ?? 'main')
        ? ''
        : previewOrigin(previewName(branch, worker), worker, subdomain)
  }
  return vars
}

/**
 * The Workers Builds commands every site repeats, from its settings: `build`, `deploy`, `preview`
 * (with `site.preview`) and `deploy-bot` (with `bot`). Hand the table to `workersBuilds`.
 *
 * - `build`: the site's build, its commit (and off production its Preview's origin) set;
 * - `deploy` (production only): the database's migrations, so the Worker never runs ahead of its
 *   tables, `wrangler deploy`, then `afterDeploy`;
 * - `preview` (never production): the Previews' database, then `wrangler preview` under the
 *   branch's name, checked to answer where the build linked;
 * - `deploy-bot` (production only): the bot's `wrangler deploy`, then its `afterDeploy`.
 *
 * With `site.staging`, `TARGET=staging` sends `build`, `deploy` and `deploy-bot` to staging
 * instead (still from the production branch): the staging build's variables, staging's database,
 * and `wrangler deploy --env staging`. A site without it refuses that target.
 *
 * With `cf`, the same steps run on Cloudflare's `cf`: the build takes `--mode staging` for
 * staging, and each Worker ships as built (`cf deploy --prebuilt`) once its name is checked: a
 * config that ignores the mode would build the live one. `--force` lets the config win over a dashboard edit: without it `cf` stops
 * there, the database already migrated.
 */
export function deployPreset(options: DeployPresetOptions): Record<string, BuildCommand> {
  const production = options.production ?? 'main'
  const { site, bot, cf = false } = options
  if (cf && site.preview) throw new Error('site.preview is on wrangler alone: leave it out with cf')
  const siteDir = join(options.root, site.dir)
  const builtConfig = cf ? `${site.dir}/${CF_BUILT_CONFIG}` : site.builtConfig
  const migrate = (name: string, sh: Shell, flags: readonly string[] = []): void => {
    if (site.database?.migrate) site.database.migrate(name, sh)
    else if (cf)
      sh.run(['bunx', 'cf', 'd1', 'migrations', 'apply', name, '--dir', 'migrations'], {
        cwd: siteDir
      })
    else
      sh.run(['bunx', 'wrangler', 'd1', 'migrations', 'apply', name, '--remote', ...flags], {
        cwd: siteDir
      })
  }
  /** Whether this run is for staging; refused where the site has none. */
  const toStaging = (env: BuildEnv): boolean => {
    const staging = targetOf(env) === 'staging'
    if (staging && !site.staging) throw new Error('this site has no staging (site.staging)')
    return staging
  }
  /** Refuses a build of any Worker but `wanted`, before anything ships. */
  const checkBuilt = (config: string, wanted: string, sh: Shell): void => {
    const { name } = JSON.parse(sh.file(join(options.root, config))) as { name?: string }
    if (name !== wanted) throw new Error(`the build is for ${name}, not ${wanted}`)
  }
  const envFlags = (staging: boolean): string[] => (staging ? ['--env', 'staging'] : [])
  const commands: Record<string, BuildCommand> = {
    build(env, sh) {
      // The whole history, for a changelog: a shallow clone has only its last commits.
      if (
        site.fullHistory &&
        sh.read(['git', 'rev-parse', '--is-shallow-repository'])?.trim() === 'true'
      )
        sh.run(['git', 'fetch', '--unshallow', '--no-tags', 'origin'])
      const branch = branchOf(env, sh)
      // A build with no history still ships, its reports naming release 'unknown'.
      const commit =
        env.WORKERS_CI_COMMIT_SHA || sh.read(['git', 'rev-parse', 'HEAD'])?.trim() || 'unknown'
      const staging = toStaging(env)
      const vars: Record<string, string> = {
        ...deployBuildEnv(options, branch, commit),
        // CLOUDFLARE_ENV: the environment a Vite or Astro build writes its Worker's config for.
        // cf ignores it and reads the build's mode.
        ...(staging ? { ...(cf ? {} : { CLOUDFLARE_ENV: 'staging' }), ...site.staging?.vars } : {})
      }
      const origin = site.preview ? vars[site.preview.originVar] : ''
      const where = staging ? 'staging' : origin || 'production'
      process.stdout.write(`Building ${branch} at ${commit} for ${where}\n`)
      if (site.beforeBuild && (env.CI || env.WORKERS_CI)) site.beforeBuild(env, sh)
      const build = site.build ?? ['bun', '--filter', 'web', 'build']
      sh.run(cf && staging ? [...build, '--mode', 'staging'] : build, { env: vars })
      // A cf build with no static files has no assets folder, and nothing to add a header to.
      const assets = `${site.dir}/${CF_OUTPUT}/assets`
      const cfHeaders = existsSync(join(options.root, assets)) ? `${assets}/_headers` : undefined
      const headers = cf ? cfHeaders : site.staging?.headers
      if (staging && headers)
        appendFileSync(
          join(options.root, headers),
          '\n# Staging is never listed by a search engine.\n/*\n  X-Robots-Tag: noindex\n'
        )
    },
    deploy(env, sh) {
      onlyOn(branchOf(env, sh), production, true, 'deploy')
      refusePreview(env, 'deploy')
      const staging = toStaging(env)
      const wanted = staging ? site.staging?.worker : (site.worker ?? site.preview?.worker)
      if (wanted) refuseOtherBuild(env, wanted, 'deploy')
      if (builtConfig) {
        if (!wanted)
          throw new Error('this site names no Worker to check its build for (site.worker)')
        checkBuilt(builtConfig, wanted, sh)
      }
      if (site.database) {
        const name = staging ? site.database.staging : site.database.production
        // Never fall back to production's: a staging deploy without a database of its own stops here.
        if (!name) throw new Error('this site names no staging database (site.database.staging)')
        const sql = staging && site.staging?.sql && join(options.root, site.staging.sql)
        const execute = (what: { readonly command: string } | { readonly file: string }): void => {
          if (cf) {
            // `--sql=…` in one piece: SQL that starts with a `--` comment would read as a flag.
            const text = 'file' in what ? sh.file(what.file) : what.command
            sh.run(['bunx', 'cf', 'd1', 'query', name, `--sql=${text}`], { cwd: siteDir })
            return
          }
          const source = 'file' in what ? ['--file', what.file] : ['--command', what.command]
          const wrangler = ['bunx', 'wrangler', 'd1', 'execute', name, '--remote', '--yes']
          sh.run([...wrangler, '--env', 'staging', ...source], { cwd: siteDir })
        }
        // Its triggers go before the migrations: SQLite refuses to rebuild a table one names.
        const triggers = sql
          ? [...sh.file(sql).matchAll(/create trigger (?:if not exists )?(\w+)/gi)].map(m => m[1])
          : []
        if (triggers.length > 0)
          execute({ command: triggers.map(t => `DROP TRIGGER IF EXISTS ${t};`).join(' ') })
        migrate(name, sh, envFlags(staging))
        if (sql) execute({ file: sql })
      }
      sh.run(
        cf
          ? ['bunx', 'cf', 'deploy', '--prebuilt', '--force']
          : ['bunx', 'wrangler', 'deploy', ...envFlags(staging)],
        { cwd: siteDir }
      )
      site.afterDeploy?.(env, sh)
    }
  }
  const { preview } = site
  if (preview) {
    commands.preview = (env, sh) => {
      const branch = branchOf(env, sh)
      onlyOn(branch, production, false, 'preview')
      const name = previewName(branch, preview.worker)
      if (site.database?.preview) migrate(site.database.preview, sh)
      const url = deployPreview(sh, {
        name,
        commit: commitOf(env, sh),
        cwd: siteDir,
        origin: previewOrigin(name, preview.worker, preview.subdomain)
      })
      process.stdout.write(`Preview: ${url}\n`)
    }
  }
  if (bot) {
    commands['deploy-bot'] = (env, sh) => {
      onlyOn(branchOf(env, sh), production, true, 'deploy-bot')
      refusePreview(env, 'deploy-bot')
      const staging = toStaging(env)
      const wanted = staging ? bot.stagingWorker : bot.worker
      // Unnamed on staging: with no staging in its config, the tool could deploy the live bot.
      if (staging && !wanted)
        throw new Error('this site names no staging bot Worker (bot.stagingWorker)')
      if (wanted) refuseOtherBuild(env, wanted, 'deploy-bot')
      const cwd = join(options.root, bot.dir)
      if (cf) {
        if (!wanted)
          throw new Error('this site names no bot Worker to check its build for (bot.worker)')
        sh.run(['bunx', 'cf', 'build', '--mode', staging ? 'staging' : 'production'], { cwd })
        checkBuilt(`${bot.dir}/${CF_BUILT_CONFIG}`, wanted, sh)
        sh.run(['bunx', 'cf', 'deploy', '--prebuilt', '--force'], { cwd })
      } else sh.run(['bunx', 'wrangler', 'deploy', ...envFlags(staging)], { cwd })
      bot.afterDeploy?.(env, sh)
    }
  }
  return commands
}
