import { walk } from '../src/scan'
import { main } from '../src/cli'
import { listFiles } from '../src/scan'
import { isExempt } from '../src/rules'
import { evaluate } from '../src/rules'
import { assertScanFloor } from '../src/scan'
import { botOnly, noRulesText } from '../src/hygiene'
import { configOrder } from '../src/cli'
import { exemptionProblems, formatFailures, runRuleSets } from '../src/rules'
import {
  formatTable,
  GatesConfigError,
  gatesConfigProblems,
  runChecks,
  runGates
} from '../src/registry'
import { describe, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  type CheckSpec,
  defineGates,
  parseArgs,
  type RuleSet,
  selectChecks,
  UsageError
} from '../src/index'

const node = process.execPath
const check = (id: string, code: number, extra: Partial<CheckSpec> = {}): CheckSpec => ({
  id,
  guards: `${id} guard`,
  fix: `fix ${id}`,
  cmd: [node, '-e', `console.log('${id} ran'); process.exit(${code})`],
  profiles: ['full'],
  ...extra
})
const config = defineGates({
  profiles: ['full', 'fast'],
  areas: ['code', 'docs'],
  checks: [
    check('lint', 0, { profiles: ['full', 'fast'], areas: ['code'] }),
    check('docs', 0, { areas: ['docs'] }),
    check('test', 1)
  ]
})
const capture = () => {
  const lines: string[] = []
  return { lines, log: (l: string) => lines.push(l), error: (l: string) => lines.push(l) }
}

describe('registry', () => {
  test('defineGates names every problem', () => {
    expect(() =>
      defineGates({
        profiles: ['full'],
        checks: [
          check('a', 0),
          check('a', 0, { profiles: ['nope'], areas: ['x'] }),
          check('hygiene', 0)
        ]
      })
    ).toThrow(GatesConfigError)
    expect(
      gatesConfigProblems({
        profiles: ['full'],
        checks: [check('a', 0), check('a', 0, { profiles: ['x'] })]
      })
    ).toEqual(['id "a" is listed twice', 'a: unknown profile "x"'])
  })

  test('parseArgs reads profiles, areas, skips and ids', () => {
    expect(parseArgs([], config).profile).toBe('full')
    expect(parseArgs(['--fast'], config).profile).toBe('fast')
    expect(parseArgs(['--areas=docs', '--skip=test', '--jobs=3'], config)).toMatchObject({
      areas: ['docs'],
      skip: ['test'],
      jobs: 3
    })
    expect(() => parseArgs(['--profile=slow'], config)).toThrow(UsageError)
    expect(() => parseArgs(['--areas=deps'], config)).toThrow('unknown area')
    expect(() => parseArgs(['--jobs=0'], config)).toThrow('--jobs')
    expect(() => parseArgs(['--jobs=2.5'], config)).toThrow('--jobs')
    expect(() => parseArgs(['nope'], config)).toThrow('unknown check')
    expect(() => parseArgs(['--wat'], config)).toThrow('unknown flag')
  })

  test('selectChecks applies profile, areas, skips and ids', () => {
    const ids = (argv: string[]) =>
      selectChecks(config.checks, parseArgs(argv, config)).map(c => c.id)
    expect(ids([])).toEqual(['lint', 'docs', 'test'])
    expect(ids(['--fast'])).toEqual(['lint'])
    expect(ids(['--areas=docs'])).toEqual(['docs', 'test'])
    expect(ids(['--skip=test'])).toEqual(['lint', 'docs'])
    expect(ids(['--fast', 'test'])).toEqual(['test'])
  })

  test('runChecks runs first checks alone and keeps registry order', async () => {
    const order: string[] = []
    const results = await runChecks(
      [check('b', 0), check('a', 0, { first: true }), check('c', 2)],
      { root: process.cwd(), jobs: 2, onDone: r => order.push(r.id) }
    )
    expect(order[0]).toBe('a')
    expect(results.map(r => [r.id, r.code])).toEqual([
      ['b', 0],
      ['a', 0],
      ['c', 2]
    ])
    expect(results[0]?.output).toBe('b ran')
    const [missing] = await runChecks([{ ...check('x', 0), cmd: ['no-such-command-kithtown'] }], {
      root: process.cwd(),
      jobs: 1
    })
    expect(missing?.code).toBe(127)
    const blocked = await runChecks([check('gen', 1, { first: true }), check('t', 0)], {
      root: process.cwd(),
      jobs: 1
    })
    expect(blocked.map(r => [r.id, r.skipped ?? false])).toEqual([
      ['gen', false],
      ['t', true]
    ])
    expect(formatTable(blocked)).toContain('1 of 2 FAILED, 1 skipped')
    const open = await runChecks(
      [
        check('gen', 1, { first: true, blocks: false }),
        check('gen2', 0, { first: true }),
        check('t', 0)
      ],
      { root: process.cwd(), jobs: 1 }
    )
    expect(open.map(r => [r.id, r.code, r.skipped ?? false])).toEqual([
      ['gen', 1, false],
      ['gen2', 0, false],
      ['t', 0, false]
    ])
    const chain = await runChecks(
      [check('gen', 1, { first: true }), check('lint-gen', 0, { first: true, blocks: false })],
      { root: process.cwd(), jobs: 1 }
    )
    expect(chain.map(r => [r.id, r.skipped ?? false])).toEqual([
      ['gen', false],
      ['lint-gen', true]
    ])
  })

  test('runGates reports failures with their fix and a table', async () => {
    const out = capture()
    expect(await runGates([], config, { root: process.cwd(), ci: false, ...out })).toBe(1)
    const text = out.lines.join('\n')
    expect(text).toContain('━━━ test failed (exit 1) ━━━\nfix: fix test')
    expect(text).toContain('1 of 3 FAILED')
    expect(await runGates(['--fast'], config, { root: process.cwd(), ci: false, ...out })).toBe(0)
    expect(await runGates(['--bad'], config, { root: process.cwd(), ...out })).toBe(2)
    expect(await runGates(['--list'], config, { root: process.cwd(), ...out })).toBe(0)
    expect(formatTable([{ id: 'a', code: 0, seconds: 1, output: '' }])).toContain('all 1 passed')
  })

  test('prepare runs once first, and its failure stops the run', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kithtown-prepare-'))
    const prepared = defineGates({
      ...config,
      prepare: { cmd: ['sh', '-c', 'echo x >> prepared'], does: 'mark the run' }
    })
    const out = capture()
    expect(await runGates(['lint'], prepared, { root: dir, ci: false, ...out })).toBe(0)
    expect(readFileSync(join(dir, 'prepared'), 'utf8')).toBe('x\n')
    expect(await runGates(['--list'], prepared, { root: dir, ...out })).toBe(0)
    expect(readFileSync(join(dir, 'prepared'), 'utf8')).toBe('x\n')
    const broken = defineGates({
      ...config,
      prepare: { cmd: ['sh', '-c', 'echo nope; exit 3'], does: 'bring files current' }
    })
    const failed = capture()
    expect(await runGates(['lint'], broken, { root: dir, ci: false, ...failed })).toBe(1)
    const said = failed.lines.join('\n')
    expect(said).toContain('✗ prepare failed (exit 3): bring files current')
    expect(said).toContain('nope')
    expect(said).not.toContain('━━━')
    expect(() => defineGates({ ...config, prepare: { cmd: [''], does: 'x' } })).toThrow(
      'prepare: cmd is empty'
    )
    expect(() => defineGates({ ...config, prepare: { cmd: ['x'], does: ' ' } })).toThrow(
      'prepare: does is empty'
    )
    expect(() =>
      defineGates({ ...config, checks: [{ ...check('gen', 0), blocks: false }] })
    ).toThrow('gen: blocks needs first')
    const ci = capture()
    expect(await runGates(['lint'], broken, { root: dir, ci: true, ...ci })).toBe(1)
    expect(ci.lines.join('\n')).toContain('::error title=prepare failed::bring files current')
    const listed = capture()
    await runGates(['--list'], prepared, { root: dir, ...listed })
    expect(listed.lines.join('\n')).toContain('(before any check) mark the run: sh -c')
  })

  test('in CI a passing check with output prints in a group', async () => {
    const out = capture()
    expect(await runGates(['lint'], config, { root: process.cwd(), ci: true, ...out })).toBe(0)
    const said = out.lines.join('\n')
    expect(said).toMatch(
      /::group::lint output\n::stop-commands::(\S+)\nlint ran\n::\1::\n::endgroup::/
    )
    const skipped = capture()
    const blocked = defineGates({
      ...config,
      checks: [check('gen', 1, { first: true }), check('lint', 0)]
    })
    expect(await runGates([], blocked, { root: process.cwd(), ci: true, ...skipped })).toBe(1)
    expect(skipped.lines.join('\n')).not.toContain('::group::lint output')
  })
})

describe('scan', () => {
  const root = mkdtempSync(join(tmpdir(), 'kithtown-gates-'))
  mkdirSync(join(root, 'src/generated'), { recursive: true })
  mkdirSync(join(root, 'src/.hidden'), { recursive: true })
  mkdirSync(join(root, 'node_modules/x'), { recursive: true })
  writeFileSync(join(root, 'src/a.ts'), "import { x } from '@randsum/discord'\n")
  writeFileSync(join(root, 'src/b.tsx'), "const y = await import('@kithtown/bot')\n")
  writeFileSync(join(root, 'src/generated/c.ts'), '')
  writeFileSync(join(root, 'src/.hidden/d.ts'), '')
  writeFileSync(join(root, 'node_modules/x/e.ts'), "import '@randsum/discord'\n")
  writeFileSync(join(root, 'package.json'), '{"dependencies":{"@randsum/discord":"1"}}')

  test('walk and listFiles skip what they should', () => {
    expect(walk(join(root, 'src'), p => p.endsWith('.ts')).length).toBe(3)
    expect(
      walk(
        join(root, 'src'),
        p => p.endsWith('.ts'),
        n => n.startsWith('.')
      ).length
    ).toBe(2)
    expect(listFiles(root, ['src'], ['ts', '.tsx'])).toEqual(['src/a.ts', 'src/b.tsx'])
    expect(listFiles(root, ['missing'], ['ts'])).toEqual([])
  })

  test('assertScanFloor throws below the floor', () => {
    expect(() => assertScanFloor('x', 10, 5)).not.toThrow()
    expect(() => assertScanFloor('x', 1, 5)).toThrow('scanned 1 files, expected at least 5')
  })

  test('botOnly finds imports and dependencies', () => {
    const verdict = evaluate(botOnly(), botOnly().scan(root))
    expect(verdict.ok).toBe(false)
    expect(verdict.rules[0]?.findings.map(f => `${f.file}:${f.line}`)).toEqual([
      'src/a.ts:1',
      'package.json:0'
    ])
    const unreasoned = botOnly({
      exemptions: [{ file: 'src/', rules: ['direct-randsum'], reason: '' }]
    })
    expect(unreasoned.preflight?.(root)).toEqual([
      '✗ bot-only exemption: src/: exemption has no reason',
      '✗ bot-only exemption: src/: unknown rule "direct-randsum"'
    ])
    const exempted = botOnly({
      exemptions: [{ file: 'src/a.ts', rules: ['direct-randsum-discord'], reason: 'the bot kit' }]
    }).scan(root)
    expect(exempted['direct-randsum-discord']?.map(f => f.file)).toEqual(['package.json'])
  })

  test('noRulesText flags tracked files in the rules folder', () => {
    const set = noRulesText({ files: () => ['rules/.gitkeep', 'rules/book.txt', 'src/rules/x.ts'] })
    expect(set.scan(root)['tracked-rules-text']?.map(f => f.file)).toEqual(['rules/book.txt'])
  })

  test('noRulesText reads git', () => {
    const repo = mkdtempSync(join(tmpdir(), 'kithtown-git-'))
    mkdirSync(join(repo, 'rules'))
    writeFileSync(join(repo, 'rules/book.txt'), 'x')
    execFileSync('git', ['init', '-q'], { cwd: repo })
    execFileSync('git', ['add', '.'], { cwd: repo })
    expect(noRulesText().scan(repo)['tracked-rules-text']).toHaveLength(1)
    const bare = mkdtempSync(join(tmpdir(), 'kithtown-nogit-'))
    expect(noRulesText().preflight?.(bare)?.[0]).toContain('could not list the files git tracks')
  })
})

describe('rule sets', () => {
  const set: RuleSet = {
    id: 'copy',
    label: 'copy is clean',
    rules: [{ id: 'no-shout', rule: 'no shouting', fix: 'use sentence case' }],
    scan: () => ({ 'no-shout': [{ file: 'a.md', line: 3, detail: 'LOUD' }] }),
    exemptionsLive: 'gates/copy.ts'
  }
  test('evaluate, formatFailures and exemptions', () => {
    const verdict = evaluate(set, set.scan('.'))
    expect(verdict.ok).toBe(false)
    expect(formatFailures(verdict).join('\n')).toContain('a.md:3  LOUD')
    expect(evaluate(set, { stray: [{ file: 'x', line: 1, detail: 'y' }] }).ok).toBe(false)
    const exemptions = [{ file: 'docs/', rules: ['no-shout'], reason: 'quotes a sign' }]
    expect(isExempt(exemptions, 'docs/a.md', 'no-shout')).toBe(true)
    expect(isExempt(exemptions, 'src/a.md', 'no-shout')).toBe(false)
    expect(exemptionProblems([{ file: 'x', rules: ['nope'], reason: '' }], set.rules)).toEqual([
      'x: exemption has no reason',
      'x: unknown rule "nope"'
    ])
  })
  test('runRuleSets runs preflights, filters with --only and reports', () => {
    const out = capture()
    expect(runRuleSets([set], [], { root: '.', ...out })).toBe(1)
    expect(runRuleSets([set], ['--only=nope'], { root: '.', ...out })).toBe(2)
    expect(runRuleSets([set], ['--only', 'copy'], { root: '.', ...out })).toBe(2)
    const clean: RuleSet = { ...set, id: 'clean', scan: () => ({}) }
    expect(runRuleSets([set, clean], ['--only=clean'], { root: '.', ...out })).toBe(0)
    const floored: RuleSet = { ...clean, preflight: () => ['✗ scanned nothing'] }
    expect(runRuleSets([floored], [], { root: '.', ...out })).toBe(1)
    expect(out.lines).toContain('✗ scanned nothing')
  })
})

describe('cli', () => {
  test('loads a config file and runs it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kithtown-cli-'))
    const url = new URL('../src/index.ts', import.meta.url).href
    writeFileSync(
      join(dir, 'gates.config.ts'),
      `import { defineGates } from '${url}'
export default defineGates({ profiles: ['full'], checks: [{ id: 'ok', guards: 'g', fix: 'f', cmd: [${JSON.stringify(node)}, '-e', ''], profiles: ['full'] }] })\n`
    )
    const out = capture()
    expect(await main([], { cwd: dir, ...out })).toBe(0)
    expect(out.lines.join('\n')).toContain('all 1 passed')
    expect(await main([], { cwd: tmpdir(), ...out })).toBe(2)
    expect(await main(['--help'], { cwd: dir, ...out })).toBe(0)
    writeFileSync(join(dir, 'bad.config.mjs'), 'throw new Error("boom")\n')
    expect(await main(['--config=bad.config.mjs'], { cwd: dir, ...out })).toBe(2)
    expect(out.lines.join('\n')).toContain('could not load')
    expect(configOrder(false)[0]).toBe('gates.config.mjs')
    expect(configOrder(true)[0]).toBe('gates.config.ts')
  })
})
