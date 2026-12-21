import { describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  type BuildEnv,
  branchOf,
  deployBuildEnv,
  deployPreset,
  deployPreview,
  nodeShell,
  onlyOn,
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
