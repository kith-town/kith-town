import {
  checkDocSizes,
  checkFixHints,
  checkLinks,
  checkPaths,
  checkScripts,
  citationReadsAsHistoryOrProposal,
  liveDocs,
  pathCandidate
} from '../src/doc-drift'
import { headingSlug, splitMarkdownBlocks } from '../src/markdown'
import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { type CheckContext, docDrift } from '../src/index'

function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'gates-doc-drift-'))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

const REPO = {
  'package.json': JSON.stringify({ workspaces: ['apps/*'], scripts: { check: 'x', dev: 'y' } }),
  'apps/web/package.json': JSON.stringify({ name: 'web', scripts: { build: 'z' } }),
  'apps/web/src/main.ts': '',
  'tools/gate.ts': '',
  '.gitignore': 'rules/\n'
}

describe('markdown', () => {
  test('blocks skip fences and split list items', () => {
    expect(splitMarkdownBlocks('a\nb\n\n```\nc\n```\n- d\n- e').map(b => [b.line, b.text])).toEqual(
      [
        [1, 'a\nb'],
        [7, '- d'],
        [8, '- e']
      ]
    )
  })

  test('heading slugs follow GitHub', () => {
    expect(headingSlug('A — `b` [c](d.md)!')).toBe('a--b-c')
  })
})

describe('paths', () => {
  test('a candidate is a repo-rooted path, never a glob, URL, package or bare name', () => {
    expect(pathCandidate('tools/gate.ts:12')).toBe('tools/gate.ts')
    expect(pathCandidate('src/x')).toBe('src/x')
    expect(pathCandidate('lefthook.yml')).toBe('lefthook.yml')
    expect(pathCandidate('apps/*')).toBeNull()
    expect(pathCandidate('https://a/b')).toBeNull()
    expect(pathCandidate('react/jsx')).toBeNull()
    expect(pathCandidate('astro/config', { imports: ['astro'] })).toBeNull()
  })

  test('history and proposals beside a citation excuse it', () => {
    const text = 'The old `tools/old.ts` was deleted. Create `tools/new.ts`. Read `tools/x.ts`.'
    const at = (s: string): number => text.indexOf(s)
    expect(citationReadsAsHistoryOrProposal(text, at('`tools/old'), 14)).toBe(true)
    expect(citationReadsAsHistoryOrProposal(text, at('`tools/new'), 14)).toBe(true)
    expect(citationReadsAsHistoryOrProposal(text, at('`tools/x'), 12)).toBe(false)
  })

  test('names a cited path that does not exist, in docs and hooks', () => {
    const root = tree({
      ...REPO,
      'AGENTS.md': 'Run `tools/gate.ts`, `src/main.ts` and `tools/gone.ts`. Ignore `rules/x.md`.\n',
      '.claude/hooks/a.sh': '#!/bin/sh\n# reads `tools/missing.ts`\n',
      'docs/plan.md': '**Status:** plan\n\n`tools/future.ts`\n'
    })
    const result = checkPaths(root, { profiles: [], docs: { dirs: ['docs'] } })
    expect(result.failures.map(f => f.split(' cites ')[0])).toEqual([
      'AGENTS.md:1',
      '.claude/hooks/a.sh:2'
    ])
    expect(result.ok).toBe('cited repo paths resolve (4 checked)')
  })
})

describe('scripts and fix hints', () => {
  const registry = () => [
    { id: 'lint', fix: 'run `bun run dev`, then read tools/gate.ts' },
    { id: 'docs', fix: 'see tools/gone.ts; `bun run nope`; docs/adr/NNN-x.md' }
  ]

  test('every bun command and check id in a doc is real; a workspace doc names its own scripts', () => {
    const root = tree({
      ...REPO,
      'CLAUDE.md':
        '`bun run dev`, `bun run missing`, `bun run check lint docs typo`, `bun --filter web build`, `bun --filter web nope`, `bun --filter ghost x`\n',
      'apps/web/CLAUDE.md': '`bun run build`\n'
    })
    expect(checkScripts(root, { profiles: [], registry }).failures).toEqual([
      'CLAUDE.md references `bun run missing`, which is not a script in the root package.json.',
      'CLAUDE.md references `bun run check typo`, but `typo` is not a check id in gates.config.ts (known: lint, docs).',
      'CLAUDE.md references `bun --filter web nope`, which is not a script in apps/web/package.json.',
      'CLAUDE.md references `bun --filter ghost`, which is no workspace.'
    ])
  })

  test('fix hints name real paths and commands; a template is not a path', () => {
    expect(checkFixHints(tree(REPO), { profiles: [], registry }).failures).toEqual([
      'gates.config.ts fix hint for `docs` names tools/gone.ts, which does not exist. Fix the hint.',
      'gates.config.ts fix hint for `docs` references `bun run nope`, which is not a script in the root package.json.'
    ])
  })
})

describe('links', () => {
  test('a relative link lands on a file and its anchor; code spans and URLs are skipped', () => {
    const root = tree({
      'a.md': '# Top\n\n## Same\n\n## Same\n\n<a id="here"></a>\n',
      'b.md':
        '[ok](a.md#same-1) [ok](a.md#here) [self](#local) [bad](a.md#none) [gone](c.md) `[x](y.md)` [web](https://x.test) [pct](100%.md)\n\n## Local\n\n[ignored](rules/x.md)\n',
      '.gitignore': 'rules/\n'
    })
    expect(checkLinks(root, ['b.md']).failures).toEqual([
      'b.md:1 links to `a.md#none`, whose #none is no heading or anchor in a.md.',
      'b.md:1 links to `c.md`, which does not exist.',
      'b.md:1 links to `100%.md`, which does not exist.'
    ])
  })
})

describe('size', () => {
  test('holds CLAUDE.md with its imports, rules, collapsed docs and over-budget entries', () => {
    const root = tree({
      ...REPO,
      'CLAUDE.md': '@AGENTS.md\n',
      'AGENTS.md': 'x'.repeat(20),
      '.claude/rules/a.md': 'x'.repeat(11),
      'docs/big.md': 'x'.repeat(30)
    })
    const { failures } = checkDocSizes(root, {
      claudeMd: 15,
      rules: 10,
      collapsed: { 'docs/big.md': 31, 'docs/gone.md': 1 },
      overBudget: { 'apps/x/CLAUDE.md': 1 }
    })
    expect(failures).toEqual([
      'the size budgets name docs/gone.md, which does not exist. Remove the entry.',
      'CLAUDE.md with AGENTS.md is 31 characters, over its 15-character budget. Cut it: no rosters, no history, no restating what a check or --list already says.',
      '.claude/rules/a.md is 11 characters, over its 10-character budget. Cut it: no rosters, no history, no restating what a check or --list already says.',
      'overBudget names apps/x/CLAUDE.md, which is not a budgeted file. Remove the entry.'
    ])
  })
})

describe('docDrift', () => {
  test('runs the checks it is given, then the extras, printing each failure with its fix', async () => {
    const root = tree({ ...REPO, 'AGENTS.md': '`bun run dev`\n' })
    expect(liveDocs(root)).toEqual(['AGENTS.md'])
    const lines: string[] = []
    const context: CheckContext = { root, log: l => lines.push(l), error: l => lines.push(l) }
    const spec = docDrift({
      profiles: [],
      links: false,
      extra: [{ id: 'mine', fix: 'do the thing', run: () => ({ ok: '', failures: ['bad doc'] }) }]
    })
    expect(spec.guards).toBe('what the docs say is still true: paths, scripts, mine')
    expect(await spec.run?.(context)).toBe(1)
    expect(lines).toEqual([
      '  (1 live-instruction docs scanned)',
      '✓ cited repo paths resolve (0 checked)',
      '✓ documented bun scripts exist (1 references checked)',
      '✗ bad doc',
      '  fix (mine): do the thing',
      '\n1 doc-drift failure(s)'
    ])
  })

  test('holds its scan floor', () => {
    expect(() =>
      docDrift({ profiles: [], floor: 2 }).run?.({
        root: tree(REPO),
        log: () => {},
        error: () => {}
      })
    ).toThrow('expected at least 2')
  })
})
