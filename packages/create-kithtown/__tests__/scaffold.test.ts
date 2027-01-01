import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  fill,
  keyPrefix,
  outputPath,
  parseArgs,
  rateLimitId,
  scaffold,
  workerName
} from '../src/index'

const TEMPLATE = join(import.meta.dir, '..', 'template')
const VERSION = (
  JSON.parse(readFileSync(join(import.meta.dir, '..', 'package.json'), 'utf8')) as {
    version: string
  }
).version

const temps: string[] = []
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'create-kithtown-'))
  temps.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function site(
  rulesRepo?: string,
  kith?: boolean
): {
  dir: string
  files: string[]
  read: (path: string) => string
} {
  const dir = join(tempDir(), 'moves.town')
  const files = scaffold(TEMPLATE, {
    dir,
    name: 'Moves Town',
    domain: 'moves.town',
    kithtownVersion: VERSION,
    rulesRepo,
    kith
  })
  return { dir, files, read: path => readFileSync(join(dir, path), 'utf8') }
}

describe('outputPath', () => {
  test('a leading underscore becomes a dot, on any segment', () => {
    expect(outputPath('_gitignore')).toBe('.gitignore')
    expect(outputPath(join('_github', 'workflows', 'ci.yml'))).toBe(
      join('.github', 'workflows', 'ci.yml')
    )
  })
  test('only the listed root names are dotted', () => {
    expect(outputPath(join('public', '_headers'))).toBe(join('public', '_headers'))
    expect(outputPath(join('src', '_github'))).toBe(join('src', '_github'))
    expect(outputPath('_headers')).toBe('_headers')
  })
  test('a trailing .tmpl is dropped', () => {
    expect(outputPath('package.json.tmpl')).toBe('package.json')
  })
})

describe('fill', () => {
  test('fills known keys and refuses unknown ones', () => {
    expect(fill('{{a}}-{{a}}', { a: 'x' })).toBe('x-x')
    expect(() => fill('{{b}}', { a: 'x' }, 'f.txt')).toThrow('f.txt: unknown placeholder {{b}}')
  })
})

describe('fill sections', () => {
  const text = 'a\n{{#rules}}\nb {{x}}\n{{/rules}}\nc\n'
  test('kept with the section, dropped without it, markers gone either way', () => {
    expect(fill(text, { x: '1' }, 'f', new Set(['rules']))).toBe('a\nb 1\nc\n')
    expect(fill(text, { x: '1' }, 'f')).toBe('a\nc\n')
  })
  test('refuses an unknown or unpaired section', () => {
    expect(() => fill('{{#nope}}\nx\n{{/nope}}\n', {}, 'f')).toThrow('unknown section')
    expect(() => fill('{{#rules}}\nx\n', {}, 'f')).toThrow('without its pair')
  })
})

describe('rateLimitId', () => {
  test("is a whole number, steady for one domain and another site's own", () => {
    expect(rateLimitId('moves.town')).toMatch(/^[1-9]\d+$/)
    expect(rateLimitId('moves.town')).toBe(rateLimitId('moves.town'))
    expect(rateLimitId('moves.town')).not.toBe(rateLimitId('duality.town'))
  })
})

describe('keyPrefix', () => {
  test('is a shell variable name, even for a domain that starts with a digit', () => {
    expect(keyPrefix('moves.town')).toBe('MOVES_TOWN')
    expect(keyPrefix('5e-moves.town')).toBe('SITE_5E_MOVES_TOWN')
  })
})

describe('workerName', () => {
  test('dots become dashes', () => expect(workerName('www.moves.town')).toBe('www-moves-town'))
})

describe('parseArgs', () => {
  test('the folder is the domain and the name by default', () => {
    expect(parseArgs(['moves.town'], '1.0.0')).toEqual({
      options: {
        dir: 'moves.town',
        name: 'moves.town',
        domain: 'moves.town',
        kithtownVersion: '1.0.0'
      }
    })
  })
  test('--domain and --name, spaced or with =', () => {
    const parsed = parseArgs(['site', '--domain=moves.town', '--name', 'Moves Town'], '1.0.0')
    expect(parsed).toEqual({
      options: { dir: 'site', name: 'Moves Town', domain: 'moves.town', kithtownVersion: '1.0.0' }
    })
  })
  test('--rules-repo names the private rules repo', () => {
    const parsed = parseArgs(['moves.town', '--rules-repo', 'moves-rules'], '1')
    expect('options' in parsed && parsed.options.rulesRepo).toBe('moves-rules')
    expect('error' in parseArgs(['moves.town', '--rules-repo', '../x y'], '1')).toBe(true)
  })
  test('--kith takes no value', () => {
    const parsed = parseArgs(['--kith', 'moves.town'], '1')
    expect('options' in parsed && parsed.options).toMatchObject({ dir: 'moves.town', kith: true })
  })
  test('a folder that is no domain needs --domain', () => {
    expect(parseArgs(['site'], '1')).toEqual({ error: expect.stringContaining('--domain') })
  })
  test('refuses a bad domain, a risky name, a missing folder and unknown flags', () => {
    expect('error' in parseArgs(['site', '--domain', 'https://moves.town'], '1')).toBe(true)
    for (const name of ["Moves' Town", 'Moves & Town', 'A */ B', 'A/B']) {
      expect('error' in parseArgs(['moves.town', '--name', name], '1')).toBe(true)
    }
    expect('error' in parseArgs([], '1')).toBe(true)
    expect('error' in parseArgs(['moves.town', '--colour', 'red'], '1')).toBe(true)
    expect('error' in parseArgs(['moves.town', '--name'], '1')).toBe(true)
  })
})

describe('scaffold', () => {
  test('writes every file with no placeholder left', () => {
    const { files, read } = site()
    expect(files).toContain('.gitignore')
    expect(files).toContain('package.json')
    expect(files).toContain(join('apps', 'web', 'public', '_headers'))
    expect(files).toContain('.bun-version')
    expect(files.some(file => file.endsWith('.tmpl'))).toBe(false)
    for (const file of files) expect(read(file)).not.toMatch(/\{\{[a-zA-Z]+\}\}/)
  })

  test('pins kithtown to this version and names the Worker after the domain', () => {
    const { read } = site()
    const pkg = JSON.parse(read('package.json')) as {
      name: string
      workspaces: { catalog: Record<string, string> }
    }
    expect(pkg.name).toBe('moves-town')
    expect(pkg.workspaces.catalog['kithtown']).toBe(VERSION)
    const config = read(join('apps', 'web', 'cloudflare.config.ts'))
    expect(config).toContain("name: 'moves-town'")
    expect(config).toContain("name: 'moves-town-staging'")
    expect(config).toContain("domains: ['staging.moves.town']")
    expect(config).toContain("domains: ['moves.town', 'www.moves.town']")
    expect(read(join('packages', 'reference', 'lib', 'game.ts'))).toContain("'https://moves.town'")
  })

  test('the header reads Reference, Builder, Campaigns, in that order, inside the page shell', () => {
    const base = site().read(join('apps', 'web', 'src', 'layouts', 'Base.astro'))
    const order = ['Reference', 'Builder', 'Campaigns'].map(label =>
      base.indexOf(`label: '${label}'`)
    )
    expect(order.every(at => at > 0)).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(base).toContain("from 'kithtown/ui/astro/page'")
    expect(base).toContain('<Footer slot="footer"')
    expect(base).not.toMatch(/position:\s*(fixed|sticky)/)
  })

  test("a punycode domain's game id is still a slug", () => {
    const dir = join(tempDir(), 'site')
    const domain = 'xn--caf-dma.town'
    scaffold(TEMPLATE, { dir, name: 'Café', domain, kithtownVersion: VERSION })
    const game = readFileSync(join(dir, 'packages', 'reference', 'lib', 'game.ts'), 'utf8')
    expect(game).toContain("id: 'xn-caf-dma-town'")
  })

  test('every top section has a page', () => {
    const { files } = site()
    for (const section of ['rules', 'build', 'campaigns']) {
      expect(files).toContain(join('apps', 'web', 'src', 'pages', section, 'index.astro'))
    }
    expect(files).toContain(join('apps', 'web', 'src', 'pages', '404.astro'))
  })

  test('the packed tarball holds every template file', () => {
    // A packer leaves some names out (`bunfig.toml`, `.gitignore`): such a file needs `.tmpl` or `_`.
    const root = join(import.meta.dir, '..')
    const packed = Bun.spawnSync(['bun', 'pm', 'pack', '--dry-run'], {
      cwd: root
    }).stdout.toString()
    const files = ['template/**/*', 'template-kith/**/*'].flatMap(glob => [
      ...new Bun.Glob(glob).scanSync({ cwd: root, dot: true })
    ])
    expect(files.length).toBeGreaterThan(65)
    expect(files.filter(file => !packed.includes(` ${file}\n`))).toEqual([])
  })

  test('refuses a folder that already holds something', () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'keep.txt'), 'mine')
    expect(() =>
      scaffold(TEMPLATE, { dir, name: 'x.town', domain: 'x.town', kithtownVersion: '1' })
    ).toThrow('not empty')
  })

  test('writes into an empty folder that exists', () => {
    const dir = join(tempDir(), 'empty')
    mkdirSync(dir)
    expect(
      scaffold(TEMPLATE, { dir, name: 'x.town', domain: 'x.town', kithtownVersion: '1' }).length
    ).toBeGreaterThan(5)
  })

  test('CI runs the shared Test, Audit and Review at v1, and Deploy ships both Workers', () => {
    const { read } = site()
    const ci = read(join('.github', 'workflows', 'ci.yml'))
    for (const check of ['test', 'audit', 'review']) {
      expect(ci).toContain(`uses: alxjrvs/ci/.github/workflows/${check}.yml@v1`)
    }
    const deploy = read(join('.github', 'workflows', 'deploy.yml'))
    expect(deploy).toContain('name: "moves-town"')
    expect(deploy).toContain('health-url: https://moves.town/')
    expect(deploy).toContain('name: "moves-town-discord-bot"')
    expect(deploy).toContain('bun tools/workers-builds.ts deploy-bot')
    expect(deploy).toContain('MOVES_TOWN_DISCORD_CLIENT_ID')
    expect(deploy).toContain('${{ vars.OP_ENVIRONMENT_ID }}')
    // Staging from a green main, production by hand, one commit to both Workers.
    expect(deploy).toContain('staging-environment: "moves-town-staging"')
    expect(deploy).toContain('staging-environment: "moves-town-discord-bot-staging"')
    expect(deploy).toContain('workflow_dispatch:')
    expect(deploy).toContain('production-sha: ${{ needs.site.outputs.sha }}')
    // What watches it between deploys.
    for (const shared of ['nightly', 'notify-red'])
      expect(read(join('.github', 'workflows', `${shared}.yml`))).toContain(
        `uses: alxjrvs/ci/.github/workflows/${shared}.yml@v1`
      )
    expect(read(join('.github', 'workflows', 'smoke.yml'))).toContain('tools/smoke-production.sh')
    expect(read(join('tools', 'smoke-production.sh'))).toContain('SITE:-https://moves.town}')
    const dependabot = read(join('.github', 'dependabot.yml'))
    expect(dependabot).toContain('dependency-name: "kithtown"')
    // With no cooldown of its own, Dependabot holds every release back 3 days.
    expect(dependabot).toContain('exclude: ["kithtown", "@kithtown/*", "@randsum/*"]')
  })

  test('the site and its bot are the two Workers the gate and the deploy name, and D1 has its migrations', () => {
    const { files, read } = site()
    const workers = files.filter(file => file.endsWith('cloudflare.config.ts'))
    expect(workers).toEqual(
      ['discord-bot', 'web'].map(app => join('apps', app, 'cloudflare.config.ts'))
    )
    expect(read('gates.config.ts')).toContain("workers: ['apps/discord-bot', 'apps/web']")
    const deploy = read(join('tools', 'workers-builds.ts'))
    const config = read(join('apps', 'web', 'cloudflare.config.ts'))
    expect(deploy).toContain('deployPreset(')
    // The database the deploy migrates is the one the site binds.
    for (const target of ['production', 'staging']) {
      expect(deploy).toContain(`${target}: DATABASES.${target}.id`)
      expect(config).toContain(`database: DATABASES.${target}`)
    }
    expect(read(join('apps', 'web', 'database.ts'))).toContain("name: 'moves-town-shared'")
    expect(files).toContain(join('apps', 'web', 'migrations', '0001_sign_in.sql'))
  })

  test("the first migration is the kit's sign-in tables", () => {
    const kit = readFileSync(
      join(import.meta.dir, '..', '..', 'worker', 'src', 'd1', 'migrations.ts'),
      'utf8'
    )
    const sql = kit.match(/export const SIGN_IN_SQL = `([^`]*)`/)?.[1]
    expect(site().read(join('apps', 'web', 'migrations', '0001_sign_in.sql'))).toBe(sql ?? '')
  })

  test('with --kith, the site keeps its campaigns on Kith.town', () => {
    const { files, read } = site(undefined, true)
    const web = (...path: string[]): string => join('apps', 'web', ...path)
    for (const file of files) expect(read(file)).not.toMatch(/\{\{[#/a-zA-Z]+\}\}/)
    expect(new Set(files).size).toBe(files.length)
    // Kith.town's binding to the site, and the site's to it.
    expect(read(web('src', 'worker', 'index.ts'))).toContain('export class KithSite')
    expect(read(web('cloudflare.config.ts'))).toContain("props: { site: 'moves-town' }")
    expect(read(web('src', 'lib', 'kith.ts'))).toContain("SITE_ID = 'moves-town'")
    // The addresses Kith.town knows every site by.
    for (const page of [['auth', '[...path].ts'], ['campaigns', '[id].ts'], ['account.astro']])
      expect(files).toContain(web('src', 'pages', ...page))
    // The kit's tables, whole.
    const worker = (...path: string[]): string =>
      readFileSync(join(import.meta.dir, '..', '..', 'worker', 'src', ...path), 'utf8')
    const sqlIn = (file: string, name: string): string => {
      const [, sql = '?'] =
        worker('kith', file).match(new RegExp(`${name} = \`([\\s\\S]*?)\`\\n`)) ?? []
      return sql.replaceAll('\\`', '`').trim()
    }
    const kit = sqlIn('tables.ts', 'KITH_CAMPAIGNS_SQL')
    expect(kit.length).toBeGreaterThan(1000)
    expect(read(web('migrations', '0002_campaigns.sql'))).toContain(kit)
    expect(read(web('migrations', '0002_campaigns.sql'))).toContain(
      sqlIn('stop-store.ts', 'KITH_STOPS_SQL')
    )
  })

  test('without --kith, nothing in the site reaches Kith.town', () => {
    const { files, read } = site()
    for (const file of files.filter(one => /\.(ts|astro)$/.test(one)))
      expect(read(file)).not.toMatch(/kithtown\/kith|kith\.town/)
  })

  test('the gates cover build, Biome, typecheck, the reference, the rules-text guard and tests, and pre-push runs them', () => {
    const { read } = site()
    const gates = read('gates.config.ts')
    for (const id of ['build', 'biome', 'typecheck', 'reference', 'no-rules-text', 'test'])
      expect(gates).toContain(`id: '${id}'`)
    expect(read('lefthook.yml')).toContain('bun run check --fast')
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> }
    expect(pkg.scripts['check']).toContain('kithtown gates')
  })

  test("the site's Biome takes the kit's one format, and sets none of its own", () => {
    const strip = (text: string): unknown => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''))
    const read = (...path: string[]): string =>
      readFileSync(join(import.meta.dir, '..', '..', '..', ...path), 'utf8')
    type Config = { extends: string[]; formatter?: unknown; javascript?: unknown }
    // This repo extends the same file, so the template is already formatted.
    const ours = strip(read('biome.json')) as Config
    expect(ours.extends).toContain('./packages/gates/config/format.json')
    const gates = JSON.parse(read('packages', 'gates', 'package.json')) as {
      exports: Record<string, unknown>
    }
    expect(gates.exports['./biome']).toBe('./config/format.json')
    const theirs = strip(site().read('biome.jsonc')) as Config
    expect(theirs.extends).toContain('kithtown/gates/biome')
    for (const config of [ours, theirs]) {
      expect(config.formatter).toBeUndefined()
      expect(config.javascript).toBeUndefined()
    }
  })

  test('the agent settings are the kithtown plugin baseline, and CLAUDE.md imports AGENTS.md', () => {
    const { read } = site()
    const baseline = readFileSync(
      join(import.meta.dir, '..', '..', '..', 'plugins', 'kithtown', 'base-settings.json'),
      'utf8'
    )
    expect(JSON.parse(read(join('.claude', 'settings.json')))).toEqual(JSON.parse(baseline))
    expect(read('CLAUDE.md')).toContain('@AGENTS.md')
    expect(read('AGENTS.md')).toContain('bun review-stamp stamp pass')
  })

  test('with no rules repo: no rules scripts, folder or section', () => {
    const { files, read } = site()
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> }
    expect(pkg.scripts['rules:find']).toBeUndefined()
    expect(files).not.toContain(join('rules', '.gitkeep'))
    expect(read('.gitignore')).not.toContain('rules/*')
    expect(read(join('packages', 'reference', 'lib', 'game.ts'))).toContain('rules: { web:')
    expect(read('AGENTS.md')).not.toContain('Find a rule')
  })

  test('with a rules repo: rules:find and rules:extract, a gitignored rules/, and how to cite', () => {
    const { files, read } = site('moves-rules')
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> }
    expect(pkg.scripts['rules:find']).toBe('kithtown rules find --rules-repo=moves-rules')
    expect(pkg.scripts['rules:extract']).toBe('kithtown rules extract')
    expect(files).toContain(join('rules', '.gitkeep'))
    expect(read(join('packages', 'reference', 'lib', 'game.ts'))).toContain(
      "rules: { repo: 'kith-town/moves-rules'"
    )
    expect(read('.gitignore')).toContain('rules/*\n!rules/.gitkeep')
    expect(read('AGENTS.md')).toContain('private `moves-rules` repo')
  })
})
