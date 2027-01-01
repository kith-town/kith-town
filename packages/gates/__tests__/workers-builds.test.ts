import { describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { branchOf, onlyOn } from '../src/branch'
import {
  type BuildEnv,
  deployBuildEnv,
  deployPreset,
  deployPreview,
  nodeShell,
  previewName,
  previewOrigin,
  previewUrlOf,
  refuseOtherBuild,
  type Shell,
  secretNames,
  workersBuilds
} from '../src/workers-builds'

function fakeShell(reads: Record<string, string | null> = {}, files: Record<string, string> = {}) {
  const ran: { cmd: string; cwd: string | undefined; env: BuildEnv | undefined }[] = []
  const sh: Shell = {
    run(cmd, opts = {}) {
      ran.push({ cmd: cmd.join(' '), cwd: opts.cwd, env: opts.env })
      const out = opts.env?.WRANGLER_OUTPUT_FILE_PATH
      if (out && files.preview !== undefined) writeFileSync(out, files.preview)
    },
    read: cmd => reads[cmd.join(' ')] ?? null,
    file: path => readFileSync(path, 'utf8')
  }
  return { sh, ran }
}

describe('branch and refusals', () => {
  test('the branch comes from Workers Builds, else git', () => {
    const { sh } = fakeShell({ 'git rev-parse --abbrev-ref HEAD': 'feature\n' })
    expect(branchOf({ WORKERS_CI_BRANCH: 'main' }, sh)).toBe('main')
    expect(branchOf({}, sh)).toBe('feature')
  })

  test('onlyOn refuses a deploy off production and a Preview on it', () => {
    expect(() => onlyOn('feature', 'main', true, 'deploy')).toThrow(
      'deploy runs only on main (this is feature)'
    )
    expect(() => onlyOn('main', 'main', false, 'preview')).toThrow('preview runs never on main')
    expect(() => onlyOn('main', 'main', true, 'deploy')).not.toThrow()
  })

  test("refuseOtherBuild reads cf's name for the build too", () => {
    const env = { CLOUDFLARE_CI_OVERRIDE_WORKER_NAME: 'site' }
    expect(() => refuseOtherBuild(env, 'bot', 'deploy-bot')).toThrow("not site's")
  })

  test("refuseOtherBuild refuses another Worker's build, and allows none named", () => {
    expect(() =>
      refuseOtherBuild({ WRANGLER_CI_OVERRIDE_NAME: 'site' }, 'bot', 'deploy-bot')
    ).toThrow("deploy-bot belongs to the bot build, not site's")
    expect(() => refuseOtherBuild({}, 'bot', 'deploy-bot')).not.toThrow()
    expect(() => refuseOtherBuild({ WRANGLER_CI_OVERRIDE_NAME: 'bot' }, 'bot', 'x')).not.toThrow()
  })
})

describe('Previews', () => {
  test('a branch names a DNS label that leaves room for the Worker', () => {
    expect(previewName('claude/Fix_Thing--2', 'site')).toBe('claude-fix-thing-2')
    const long = previewName('a'.repeat(80), 'my-site')
    expect(long.length + '-my-site'.length).toBe(63)
    expect(() => previewName('///', 'site')).toThrow('names no Preview')
    expect(() => previewName('main', 'w'.repeat(62))).toThrow('leaves no room')
    expect(previewOrigin('x', 'site', 'me.workers.dev')).toBe('https://x-site.me.workers.dev')
  })

  test('secret names and the reported URL are read from wrangler output', () => {
    expect(secretNames('[{"name":"B"},{"name":"A"}]')).toEqual(['A', 'B'])
    const ndjson = `{"type":"wrangler-session"}\n{"type":"preview","preview_urls":[{"url":"https://x/"}]}\n`
    expect(previewUrlOf(ndjson)).toBe('https://x')
    expect(previewUrlOf('{"type":"preview","preview_urls":["https://y"]}')).toBe('https://y')
    expect(previewUrlOf('')).toBeNull()
  })

  test('a Preview missing a base secret is made again, and must answer at its origin', () => {
    const { sh, ran } = fakeShell(
      {
        'bunx wrangler preview secret list --name x --json': '[{"name":"A"}]',
        'bunx wrangler preview base-config secret list --json': '[{"name":"A"},{"name":"B"}]'
      },
      { preview: '{"type":"preview","preview_urls":["https://x-site.me.workers.dev/"]}' }
    )
    const url = deployPreview(sh, {
      name: 'x',
      commit: '0123456789abcdef',
      cwd: '/site',
      origin: 'https://x-site.me.workers.dev'
    })
    expect(url).toBe('https://x-site.me.workers.dev')
    expect(ran.map(r => r.cmd)).toEqual([
      'bunx wrangler preview delete --name x -y',
      'bunx wrangler preview --name x --message x@0123456789ab'
    ])
    const wrong = fakeShell(
      {},
      { preview: '{"type":"preview","preview_urls":["https://elsewhere"]}' }
    )
    expect(() =>
      deployPreview(wrong.sh, { name: 'x', commit: 'c', cwd: '/', origin: 'https://x' })
    ).toThrow('the Preview is at https://elsewhere, but its links were built for https://x')
    const none = fakeShell({}, { preview: '{"type":"wrangler-session"}' })
    expect(() =>
      deployPreview(none.sh, { name: 'x', commit: 'c', cwd: '/', origin: 'https://x' })
    ).toThrow('reported no Preview URL')
    const noBase = fakeShell({ 'bunx wrangler preview secret list --name x --json': '[]' })
    expect(() =>
      deployPreview(noBase.sh, { name: 'x', commit: 'c', cwd: '/', origin: 'https://x' })
    ).toThrow("could not list the base config's secrets")
  })
})

describe('workersBuilds', () => {
  test('runs the named command and reports failures as exit codes', () => {
    const { sh } = fakeShell()
    const seen: string[] = []
    const run = workersBuilds(
      {
        build: () => seen.push('build'),
        deploy: () => {
          throw new Error('nope')
        },
        odd: () => {
          throw 'no token'
        }
      },
      { script: 'bun tools/workers-builds.ts' }
    )
    expect(run(['build'], {}, sh)).toBe(0)
    expect(seen).toEqual(['build'])
    expect(run(['deploy'], {}, sh)).toBe(1)
    expect(run(['odd'], {}, sh)).toBe(1)
    expect(run(['toString'], {}, sh)).toBe(2)
    expect(run([], {}, sh)).toBe(2)
  })
})

test('nodeShell runs and reads real commands', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wb-'))
  writeFileSync(join(dir, 'f.txt'), 'hi')
  const sh = nodeShell(dir)
  expect(sh.read(['cat', 'f.txt'])).toBe('hi')
  expect(sh.read(['false'])).toBeNull()
  expect(sh.file(join(dir, 'f.txt'))).toBe('hi')
  expect(() => sh.run(['false'])).toThrow('false exited 1')
  expect(() => sh.run(['no-such-command-here'])).toThrow('could not run')
})

describe('deployPreset', () => {
  const ROOT = '/repo'
  const options = {
    root: ROOT,
    site: {
      dir: 'apps/web',
      commitVar: 'PUBLIC_COMMIT_REF',
      commitLength: 12,
      database: { production: 'shared', preview: 'shared-preview' },
      preview: { worker: 'lantern', subdomain: 'me.workers.dev', originVar: 'PUBLIC_ORIGIN' }
    },
    bot: { dir: 'apps/bot', worker: 'lantern-bot' }
  }
  const sha = 'abcdef0123456789'

  test('names the commands the settings ask for', () => {
    expect(Object.keys(deployPreset(options))).toEqual(['build', 'deploy', 'preview', 'deploy-bot'])
    expect(Object.keys(deployPreset({ root: ROOT, site: { dir: 'web', commitVar: 'C' } }))).toEqual(
      ['build', 'deploy']
    )
  })

  test("the build gets the commit, and off main its Preview's origin", () => {
    expect(deployBuildEnv(options, 'main', sha)).toEqual({
      PUBLIC_COMMIT_REF: 'abcdef012345',
      PUBLIC_ORIGIN: ''
    })
    expect(deployBuildEnv(options, 'feat/x', sha).PUBLIC_ORIGIN).toBe(
      'https://feat-x-lantern.me.workers.dev'
    )
    const { sh, ran } = fakeShell()
    deployPreset(options).build?.({ WORKERS_CI_BRANCH: 'main', WORKERS_CI_COMMIT_SHA: sha }, sh)
    expect(ran).toEqual([
      {
        cmd: 'bun --filter web build',
        cwd: undefined,
        env: { PUBLIC_COMMIT_REF: 'abcdef012345', PUBLIC_ORIGIN: '' }
      }
    ])
  })

  test('a build with no history names release unknown; fullHistory unshallows first', () => {
    const { sh, ran } = fakeShell({ 'git rev-parse --is-shallow-repository': 'true\n' })
    let before = 0
    deployPreset({
      root: ROOT,
      site: {
        dir: 'web',
        commitVar: 'C',
        fullHistory: true,
        build: ['make'],
        beforeBuild: () => {
          before++
        }
      }
    }).build?.({ WORKERS_CI_BRANCH: 'x', CI: 'true' }, sh)
    expect(ran.map(r => r.cmd)).toEqual(['git fetch --unshallow --no-tags origin', 'make'])
    expect(ran[1]?.env).toEqual({ C: 'unknown' })
    expect(before).toBe(1)
  })

  test('deploy migrates first, then deploys, then runs afterDeploy; only on main', () => {
    const { sh, ran } = fakeShell()
    const after: string[] = []
    const commands = deployPreset({
      ...options,
      site: { ...options.site, afterDeploy: () => after.push('smoke') }
    })
    commands.deploy?.({ WORKERS_CI_BRANCH: 'main' }, sh)
    expect(ran.map(r => [r.cmd, r.cwd])).toEqual([
      ['bunx wrangler d1 migrations apply shared --remote', '/repo/apps/web'],
      ['bunx wrangler deploy', '/repo/apps/web']
    ])
    expect(after).toEqual(['smoke'])
    expect(() => commands.deploy?.({ WORKERS_CI_BRANCH: 'feat' }, sh)).toThrow('only on main')
    expect(() =>
      commands.deploy?.({ WORKERS_CI_BRANCH: 'main', WRANGLER_CI_OVERRIDE_NAME: 'lantern-bot' }, sh)
    ).toThrow("deploy belongs to the lantern build, not lantern-bot's")
  })

  test("a site's own migrate replaces wrangler's", () => {
    const { sh, ran } = fakeShell()
    deployPreset({
      ...options,
      site: {
        ...options.site,
        database: { production: 'shared', migrate: (name, s) => s.run(['bun', 'migrate.ts', name]) }
      }
    }).deploy?.({ WORKERS_CI_BRANCH: 'main' }, sh)
    expect(ran[0]?.cmd).toBe('bun migrate.ts shared')
  })

  test("preview migrates the Previews' database and uploads under the branch name", () => {
    const preview = `${JSON.stringify({ type: 'preview', preview_urls: ['https://feat-lantern.me.workers.dev/'] })}\n`
    const { sh, ran } = fakeShell({}, { preview })
    const commands = deployPreset(options)
    commands.preview?.({ WORKERS_CI_BRANCH: 'feat', WORKERS_CI_COMMIT_SHA: sha }, sh)
    expect(ran.map(r => r.cmd)).toEqual([
      'bunx wrangler d1 migrations apply shared-preview --remote',
      'bunx wrangler preview --name feat --message feat@abcdef012345'
    ])
    expect(() => commands.preview?.({ WORKERS_CI_BRANCH: 'main' }, sh)).toThrow('never on main')
  })

  test('TARGET=staging builds and deploys env.staging, on its own database', () => {
    const staged = {
      ...options,
      bot: { dir: 'apps/discord-bot', stagingWorker: 'lantern-bot-staging' },
      site: {
        ...options.site,
        database: { production: 'shared', staging: 'shared-staging' },
        staging: {
          vars: { PUBLIC_ORIGIN: 'https://staging.lantern.town' },
          worker: 'lantern-staging',
          sql: 'apps/web/staging.sql'
        }
      }
    }
    const env = { WORKERS_CI_BRANCH: 'main', WORKERS_CI_COMMIT_SHA: sha, TARGET: 'staging' }
    const { sh, ran } = fakeShell()
    const commands = deployPreset(staged)
    commands.build?.(env, sh)
    expect(ran[0]?.env).toEqual({
      PUBLIC_COMMIT_REF: 'abcdef012345',
      PUBLIC_ORIGIN: 'https://staging.lantern.town',
      CLOUDFLARE_ENV: 'staging'
    })
    commands.deploy?.(env, {
      ...sh,
      file: () => 'CREATE TRIGGER IF NOT EXISTS one AFTER INSERT ON a BEGIN END;'
    })
    commands['deploy-bot']?.(env, sh)
    expect(ran.slice(1).map(r => r.cmd)).toEqual([
      'bunx wrangler d1 execute shared-staging --remote --yes --env staging --command DROP TRIGGER IF EXISTS one;',
      'bunx wrangler d1 migrations apply shared-staging --remote --env staging',
      `bunx wrangler d1 execute shared-staging --remote --yes --env staging --file ${options.root}/apps/web/staging.sql`,
      'bunx wrangler deploy --env staging',
      'bunx wrangler deploy --env staging'
    ])
    expect(() => commands.deploy?.({ ...env, WORKERS_CI_BRANCH: 'feat' }, sh)).toThrow(
      'only on main'
    )
  })

  test('with cf, each step runs on cf, for the target alone', () => {
    const root = mkdtempSync(join(tmpdir(), 'cf-'))
    const output = '.cloudflare/output/v1/workers/default'
    const assets = join(root, 'apps/web', output, 'assets')
    mkdirSync(assets, { recursive: true })
    const sql = '-- Staging.\nCREATE TRIGGER IF NOT EXISTS one AFTER INSERT ON a BEGIN END;'
    const commands = deployPreset({
      root,
      cf: true,
      site: {
        dir: 'apps/web',
        worker: 'lantern',
        commitVar: 'PUBLIC_COMMIT_REF',
        database: { production: 'live-id', staging: 'staging-id' },
        staging: {
          vars: { PUBLIC_ORIGIN: 'https://staging.lantern.town' },
          worker: 'lantern-staging',
          sql: 'apps/web/staging.sql'
        }
      },
      bot: { dir: 'apps/bot', worker: 'lantern-bot', stagingWorker: 'lantern-bot-staging' }
    })
    const run = (
      target: string,
      web: string,
      bot: string,
      names = ['build', 'deploy', 'deploy-bot']
    ) => {
      const { sh, ran } = fakeShell()
      const built: Record<string, string> = {
        [join(root, 'apps/web/staging.sql')]: sql,
        [join(root, 'apps/web', output, 'worker.config.json')]: JSON.stringify({ name: web }),
        [join(root, 'apps/bot', output, 'worker.config.json')]: JSON.stringify({ name: bot })
      }
      const env = { WORKERS_CI_BRANCH: 'main', WORKERS_CI_COMMIT_SHA: sha, TARGET: target }
      const go = () => {
        for (const name of names) commands[name]?.(env, { ...sh, file: path => built[path] ?? '' })
      }
      return { ran, go }
    }
    const live = run('production', 'lantern', 'lantern-bot')
    live.go()
    expect(live.ran.map(r => r.cmd)).toEqual([
      'bun --filter web build',
      'bunx cf d1 migrations apply live-id --dir migrations',
      'bunx cf deploy --prebuilt --force',
      'bunx cf build --mode production',
      'bunx cf deploy --prebuilt --force'
    ])
    expect(existsSync(join(assets, '_headers'))).toBe(false)
    expect(JSON.parse(readFileSync(join(assets, 'release.json'), 'utf8'))).toEqual({ commit: sha })

    const staging = run('staging', 'lantern-staging', 'lantern-bot-staging')
    staging.go()
    expect(staging.ran[0]?.env).toEqual({
      PUBLIC_COMMIT_REF: sha,
      PUBLIC_ORIGIN: 'https://staging.lantern.town'
    })
    expect(staging.ran.map(r => r.cmd)).toEqual([
      'bun --filter web build --mode staging',
      'bunx cf d1 query staging-id --sql=DROP TRIGGER IF EXISTS one;',
      'bunx cf d1 migrations apply staging-id --dir migrations',
      `bunx cf d1 query staging-id --sql=${sql}`,
      'bunx cf deploy --prebuilt --force',
      'bunx cf build --mode staging',
      'bunx cf deploy --prebuilt --force'
    ])
    expect(staging.ran.at(-1)?.cwd).toBe(join(root, 'apps/bot'))
    expect(readFileSync(join(assets, '_headers'), 'utf8')).toContain('noindex')

    // A config that ignores the mode builds the live Worker: refused, nothing migrated or shipped.
    const site = run('staging', 'lantern', 'lantern-bot', ['deploy'])
    expect(site.go).toThrow('the build is for lantern, not lantern-staging')
    expect(site.ran).toEqual([])
    const bot = run('staging', 'lantern', 'lantern-bot', ['deploy-bot'])
    expect(bot.go).toThrow('the build is for lantern-bot, not lantern-bot-staging')
    expect(bot.ran.map(r => r.cmd)).toEqual(['bunx cf build --mode staging'])
    expect(() => deployPreset({ ...options, cf: true })).toThrow('site.preview')
  })

  test('carries the live release’s files from the site it deploys to, just before it ships', () => {
    const { sh, ran } = fakeShell()
    const site = {
      dir: 'apps/web',
      worker: 'lantern',
      commitVar: 'PUBLIC_COMMIT_REF',
      carry: { production: 'https://lantern.town', prefix: '/assets/' }
    }
    const named = { ...sh, file: () => JSON.stringify({ name: 'lantern' }) }
    deployPreset({ root: '/repo', cf: true, site }).deploy?.({ WORKERS_CI_BRANCH: 'main' }, named)
    expect(ran.map(r => r.cmd)).toEqual([
      'bunx kithtown gates carry-assets .cloudflare/output/v1/workers/default/assets --site=https://lantern.town --prefix=/assets/',
      'bunx cf deploy --prebuilt --force'
    ])
    // Staging has its own files: without its address nothing is carried into it.
    ran.length = 0
    const staging = { vars: {}, worker: 'lantern' }
    const env = { WORKERS_CI_BRANCH: 'main', TARGET: 'staging' }
    deployPreset({ root: '/repo', cf: true, site: { ...site, staging } }).deploy?.(env, named)
    expect(ran.map(r => r.cmd)).toEqual(['bunx cf deploy --prebuilt --force'])
    expect(() => deployPreset({ root: '/repo', site })).toThrow('site.carry')
  })

  test('a staging deploy refuses the live Worker’s own Workers Builds build', () => {
    const { sh, ran } = fakeShell()
    const commands = deployPreset({
      ...options,
      site: {
        ...options.site,
        worker: 'lantern',
        database: { production: 'shared', staging: 'shared-staging' },
        staging: { vars: {}, worker: 'lantern-staging' }
      }
    })
    const env = {
      WORKERS_CI_BRANCH: 'main',
      TARGET: 'staging',
      WRANGLER_CI_OVERRIDE_NAME: 'lantern'
    }
    expect(() => commands.deploy?.(env, sh)).toThrow('lantern-staging')
    expect(() => commands['deploy-bot']?.(env, sh)).toThrow('stagingWorker')
    expect(ran).toEqual([])
    commands.deploy?.({ ...env, WRANGLER_CI_OVERRIDE_NAME: 'lantern-staging' }, sh)
    expect(ran.length).toBeGreaterThan(0)
  })

  test('a staging deploy never falls back to production', () => {
    const env = { WORKERS_CI_BRANCH: 'main', TARGET: 'staging' }
    const { sh, ran } = fakeShell()
    // No staging at all, then staging with no database of its own, then a misspelt target.
    const none = deployPreset(options)
    for (const command of ['build', 'deploy', 'deploy-bot'])
      expect(() => none[command]?.(env, sh)).toThrow('no staging')
    const noDatabase = deployPreset({
      ...options,
      site: { ...options.site, staging: { vars: {}, worker: 'lantern-staging' } }
    })
    expect(() => noDatabase.deploy?.(env, sh)).toThrow('no staging database')
    expect(() => none.deploy?.({ ...env, TARGET: 'stagign' }, sh)).toThrow("TARGET is 'stagign'")
    expect(ran).toEqual([])
  })

  test('a deploy that could reach production by mistake is refused before anything runs', () => {
    const { sh, ran } = fakeShell()
    const main = { WORKERS_CI_BRANCH: 'main' }
    const commands = deployPreset(options)
    for (const command of ['deploy', 'deploy-bot'])
      expect(() => commands[command]?.({ ...main, TARGET: 'preview' }, sh)).toThrow('preview')
    // A build check with no Worker to check for.
    const unnamed = deployPreset({
      root: '/repo',
      site: { dir: 'apps/web', commitVar: 'PUBLIC_COMMIT_REF', builtConfig: 'built.json' }
    })
    expect(() => unnamed.deploy?.(main, sh)).toThrow('site.worker')
    // A staging bot with no name of its own.
    const bot = deployPreset({
      ...options,
      site: { ...options.site, staging: { vars: {}, worker: 'lantern-staging' } }
    })
    expect(() => bot['deploy-bot']?.({ ...main, TARGET: 'staging' }, sh)).toThrow('stagingWorker')
    expect(ran).toEqual([])
  })

  test('a deploy ships only the Worker the build is for', () => {
    const built = (name: string) => {
      const { sh, ran } = fakeShell()
      const commands = deployPreset({
        ...options,
        site: {
          ...options.site,
          worker: 'lantern',
          builtConfig: 'apps/web/dist/server/wrangler.json',
          database: { production: 'shared', staging: 'shared-staging' },
          staging: { vars: {}, worker: 'lantern-staging' }
        }
      })
      const files = { ...sh, file: () => JSON.stringify({ name }) }
      return { ran, deploy: (env: BuildEnv) => commands.deploy?.(env, files) }
    }
    const main = { WORKERS_CI_BRANCH: 'main' }
    const live = built('lantern')
    expect(() => live.deploy({ ...main, TARGET: 'staging' })).toThrow(
      'the build is for lantern, not lantern-staging'
    )
    expect(live.ran).toEqual([])
    live.deploy(main)
    expect(live.ran.length).toBeGreaterThan(0)
    const staging = built('lantern-staging')
    expect(() => staging.deploy(main)).toThrow('the build is for lantern-staging, not lantern')
    expect(staging.ran).toEqual([])
    staging.deploy({ ...main, TARGET: 'staging' })
    expect(staging.ran.length).toBeGreaterThan(0)
  })

  test('deploy-bot deploys the bot from its own build only', () => {
    const { sh, ran } = fakeShell()
    const registered: string[] = []
    const commands = deployPreset({
      ...options,
      bot: { ...options.bot, afterDeploy: () => registered.push('commands') }
    })
    commands['deploy-bot']?.({ WORKERS_CI_BRANCH: 'main' }, sh)
    expect(ran.map(r => [r.cmd, r.cwd])).toEqual([['bunx wrangler deploy', '/repo/apps/bot']])
    expect(registered).toEqual(['commands'])
    expect(() =>
      commands['deploy-bot']?.(
        { WORKERS_CI_BRANCH: 'main', WRANGLER_CI_OVERRIDE_NAME: 'lantern' },
        sh
      )
    ).toThrow("belongs to the lantern-bot build, not lantern's")
  })
})
