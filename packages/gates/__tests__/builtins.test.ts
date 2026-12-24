import { workspaces } from '../src/repo'
import { gatesConfigProblems, runChecks, runGates } from '../src/registry'
import { lineCount, listedPaths } from '../src/repo'
import { sizedFiles, sizeProblems } from '../src/file-size'
import { testLayoutProblems } from '../src/test-layout'
import { describe, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { type CheckContext, defineGates, fileSize, testLayout } from '../src/index'
import { smallText } from '../src/text-floor'

/** A temp folder holding `files` (path to text). */
function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'gates-builtins-'))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

const capture = (root = '.'): CheckContext & { lines: string[] } => {
  const lines: string[] = []
  return { root, lines, log: l => lines.push(l), error: l => lines.push(l) }
}

const lines = (n: number): string => 'x\n'.repeat(n)

describe('in-process checks', () => {
  test('a run function reports its exit code and output; a throw is exit 1', async () => {
    const results = await runChecks(
      [
        {
          id: 'ok',
          guards: '',
          fix: '',
          profiles: ['full'],
          run: c => {
            c.log('fine')
            return 0
          }
        },
        {
          id: 'bad',
          guards: '',
          fix: '',
          profiles: ['full'],
          run: c => {
            c.error('nope')
            return 1
          }
        },
        {
          id: 'boom',
          guards: '',
          fix: '',
          profiles: ['full'],
          run: () => {
            throw new Error('exploded')
          }
        },
        { id: 'async', guards: '', fix: '', profiles: ['full'], run: async () => 0 }
      ],
      { root: '.', jobs: 2 }
    )
    expect(results.map(r => [r.id, r.code, r.output])).toEqual([
      ['ok', 0, 'fine'],
      ['bad', 1, 'nope'],
      ['boom', 1, 'exploded'],
      ['async', 0, '']
    ])
  })

  test('a check gives cmd or run, never both or neither', () => {
    const base = { guards: '', fix: '', profiles: ['full'] }
    expect(
      gatesConfigProblems({
        profiles: ['full'],
        checks: [
          { ...base, id: 'both', cmd: ['true'], run: () => 0 },
          { ...base, id: 'neither' }
        ]
      })
    ).toEqual(['both: give cmd or run, not both', 'neither: cmd is empty'])
  })

  test('--list names a built-in gate by how to run it', async () => {
    const out: string[] = []
    const config = defineGates({
      profiles: ['full'],
      checks: [fileSize({ floor: 0, profiles: ['full'] })]
    })
    expect(await runGates(['--list'], config, { root: '.', log: l => out.push(l) })).toBe(0)
    expect(out.join('\n')).toContain('cmd: built in (kithtown-gates file-size)')
  })

  test('a built-in gate takes its id, guards, fix and areas from the entry', () => {
    const spec = testLayout({
      floor: 0,
      id: 'tests',
      fix: 'mine',
      areas: ['code'],
      profiles: ['full']
    })
    expect([spec.id, spec.fix, spec.areas, spec.cmd]).toEqual([
      'tests',
      'mine',
      ['code'],
      undefined
    ])
    expect(spec.guards).toContain('__tests__/')
  })
})

describe('repo helpers', () => {
  test('lineCount counts as wc -l, plus an unterminated last line', () => {
    expect([lineCount(''), lineCount('a'), lineCount('a\n'), lineCount('a\nb')]).toEqual([
      0, 1, 1, 2
    ])
  })

  test('workspaces reads the root manifest: folders and their children with a manifest', () => {
    const root = tree({
      'package.json': JSON.stringify({ workspaces: { packages: ['apps/*', 'tools'] } }),
      'apps/web/package.json': '{"name":"web"}',
      'apps/empty/readme.md': '',
      'tools/package.json': '{"name":"tools"}'
    })
    expect(workspaces(root).map(w => w.dir)).toEqual(['apps/web', 'tools'])
  })

  test('listedPaths lists tracked and new files, never ignored ones', () => {
    const root = tree({ 'a.ts': '', '.gitignore': 'out/\n', 'out/b.ts': '' })
    execFileSync('git', ['init', '-q'], { cwd: root })
    expect(listedPaths(root).sort()).toEqual(['.gitignore', 'a.ts'])
  })
})

test('textFloor finds text under 12px in a size, the font shorthand and a text token, and nothing else', () => {
  const css = [
    '.a { font-size: 11px; line-height: 6px }',
    '.b { font: 600 0.7rem/1 var(--x); }',
    '.c { font: 600 13px / 6px serif; margin: 2px }',
    ':root { --st-text-sm: 10px; --gap: 4px }',
    '.d { font-size: 0.6em } /* font-size: 9px */',
    '.e { font-size: clamp(0.5rem, 2vw, 2rem) }'
  ].join('\n')
  expect(smallText(css).map(line => line.split(':')[0])).toEqual(['1', '2', '4', '6'])
})

describe('fileSize', () => {
  test('scans source, never tests, generated files or declarations', () => {
    expect(
      sizedFiles([
        'src/a.ts',
        'src/b.tsx',
        'src/c.mjs',
        'src/__tests__/a.test.ts',
        'src/a.test.ts',
        'src/generated/x.ts',
        'src/x.gen.ts',
        'src/x.d.ts',
        'e2e/x.ts',
        'README.md'
      ])
    ).toEqual(['src/a.ts', 'src/b.tsx', 'src/c.mjs'])
  })

  test('holds new files to the limit and old ones at their size, and refuses slack', () => {
    const sizes = new Map([
      ['new.ts', 11],
      ['grew.ts', 13],
      ['shrank.ts', 11],
      ['fits.ts', 9],
      ['held.ts', 12]
    ])
    const problems = sizeProblems(
      sizes,
      { 'grew.ts': 12, 'shrank.ts': 12, 'fits.ts': 12, 'held.ts': 12, 'gone.ts': 20 },
      10
    )
    expect(problems).toEqual([
      'new.ts is 11 lines, over the 10-line limit. Split it into modules; never add an overBudget entry.',
      'grew.ts is 13 lines, over the 12 it is held at. Split it; never raise its overBudget entry.',
      'shrank.ts is 11 lines, under the 12 it is held at. Lower its overBudget entry to 11.',
      'fits.ts is 9 lines, within the 10-line limit. Delete its overBudget entry (12).',
      'overBudget names gone.ts, which is not a scanned file. Delete the entry.'
    ])
  })

  test('runs over the tree and holds its scan floor', async () => {
    const root = tree({ 'a.ts': lines(3), 'b.ts': lines(5) })
    const paths = (): string[] => ['a.ts', 'b.ts']
    const pass = capture(root)
    expect(
      await fileSize({ max: 4, overBudget: { 'b.ts': 5 }, floor: 2, paths, profiles: [] }).run?.(
        pass
      )
    ).toBe(0)
    expect(pass.lines).toEqual(['file-size: 2 source files within 4 lines; 1 held at their size'])
    const fail = capture(root)
    expect(await fileSize({ max: 4, floor: 2, paths, profiles: [] }).run?.(fail)).toBe(1)
    expect(() => fileSize({ floor: 3, paths, profiles: [] }).run?.(capture(root))).toThrow(
      'scanned 2 files, expected at least 3'
    )
  })
})

describe('testLayout', () => {
  test('finds tests outside __tests__, stray test names and a drifting script', () => {
    expect(
      testLayoutProblems(
        ['a/__tests__/x.test.ts', 'a/y.test.tsx', 'a/__tests__/z.spec.ts', 'a/w_test.js'],
        [
          { dir: 'a', script: 'bun test' },
          { dir: 'b', script: 'vitest' },
          { dir: 'c', script: undefined }
        ],
        { script: 'bun test' }
      )
    ).toEqual([
      'a/y.test.tsx is outside a __tests__/ directory',
      'a/__tests__/z.spec.ts is a file bun test runs; name it to match /\\.test\\.tsx?$/',
      'a/w_test.js is a file bun test runs; name it to match /\\.test\\.tsx?$/',
      'b/package.json\'s test script is "vitest"'
    ])
  })

  test('leaves scripts alone without a script option', () => {
    expect(testLayoutProblems([], [{ dir: 'b', script: 'vitest' }])).toEqual([])
  })

  test('runs over the workspaces the root manifest declares', async () => {
    const root = tree({
      'package.json': JSON.stringify({ workspaces: ['packages/*'] }),
      'packages/a/package.json': JSON.stringify({ scripts: { test: 'bun test' } }),
      'packages/a/__tests__/x.test.ts': ''
    })
    const out = capture(root)
    const spec = testLayout({
      floor: 1,
      script: 'bun test',
      paths: () => ['packages/a/__tests__/x.test.ts'],
      profiles: []
    })
    expect(await spec.run?.(out)).toBe(0)
    expect(out.lines).toEqual([
      'test-layout: 1 test files sit in __tests__/; 1 workspaces test with `bun test`'
    ])
  })
})
