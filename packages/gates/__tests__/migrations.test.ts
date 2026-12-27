import { migrationProblems } from '../src/migrations'
import { describe, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { type CheckContext, type Git, migrations } from '../src/index'
import { blobId } from '../src/migrations'

function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'gates-migrations-'))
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

describe('migrations', () => {
  const on = (files: Record<string, string>): Map<string, string> =>
    new Map(Object.entries(files).map(([name, text]) => [name, blobId(text)]))

  test('blobId is git hash-object', () => {
    const root = tree({ 'f.sql': 'select 1;\n' })
    const want = execFileSync('git', ['hash-object', 'f.sql'], {
      cwd: root,
      encoding: 'utf8'
    }).trim()
    expect(blobId('select 1;\n')).toBe(want)
  })

  test('main only appends; destructive changes carry a contract line', () => {
    const base = on({ '0001_a.sql': 'a', '0002_b.sql': 'b', '0003_c.sql': 'c' })
    const head = new Map([
      ['0001_a.sql', 'a'],
      ['0002_b.sql', 'b changed'],
      ['0002_dup.sql', 'x'],
      ['0004_drop.sql', 'DROP TABLE t;'],
      ['0005_ok_drop.sql', '-- contract: nothing reads t since 4.2\nDROP TABLE t;'],
      ['0006_comment.sql', '-- we never drop table x\nselect 1;'],
      ['5_bad.sql', '']
    ])
    expect(migrationProblems(base, head)).toEqual([
      '0002_b.sql is on main and was changed',
      '0003_c.sql is on main and was deleted',
      "0002_dup.sql reuses 0002_b.sql's number 0002",
      "0002_dup.sql is new but numbered at or below main's highest (3)",
      '0004_drop.sql drops or renames a table, view or column with no `-- contract:` line saying no deployed Worker still reads it',
      '5_bad.sql is not named NNNN_snake_case.sql'
    ])
  })

  test('a migration on main may change only to the exact text `amended` names', () => {
    const base = on({ '0001_a.sql': 'a', '0002_b.sql': 'b' })
    const amended = { '0001_a.sql': blobId('a fixed') }
    const head = (a: string, b: string): Map<string, string> =>
      new Map([
        ['0001_a.sql', a],
        ['0002_b.sql', b]
      ])
    expect(migrationProblems(base, head('a fixed', 'b'), amended)).toEqual([])
    expect(migrationProblems(base, head('a other', 'b fixed'), amended)).toEqual([
      '0001_a.sql is on main and was changed',
      '0002_b.sql is on main and was changed'
    ])
    expect(migrationProblems(base, new Map([['0002_b.sql', 'b']]), amended)).toEqual([
      '0001_a.sql is on main and was deleted'
    ])
  })

  test('reads main with git, and skips locally (fails in CI) when it cannot', async () => {
    const root = tree({ 'm/0001_a.sql': 'a', 'm/0002_b.sql': 'b' })
    const git: Git = args =>
      args[0] === 'ls-tree'
        ? { ok: true, out: `100644 blob ${blobId('a')}\tm/0001_a.sql` }
        : { ok: true, out: '' }
    const pass = capture(root)
    expect(await migrations({ dir: 'm', git, profiles: [] }).run?.(pass)).toBe(0)
    expect(pass.lines).toEqual([
      'migrations: 1 migration(s) on main unchanged; 1 new, each numbered after them'
    ])
    const missing: Git = () => ({ ok: false, out: '' })
    const local = capture(root)
    expect(await migrations({ dir: 'm', git: missing, ci: false, profiles: [] }).run?.(local)).toBe(
      0
    )
    expect(local.lines[0]).toContain('SKIPPED locally')
    expect(
      await migrations({ dir: 'm', git: missing, ci: true, profiles: [] }).run?.(capture(root))
    ).toBe(1)
  })

  test('refuses to pass on an empty folder, and checks a first migration as new', async () => {
    const git: Git = () => ({ ok: true, out: '' })
    const empty = tree({ 'm/.keep': '' })
    expect(await migrations({ dir: 'm', git, profiles: [] }).run?.(capture(empty))).toBe(1)
    const first = tree({ 'm/0001_init.sql': 'create table t (id);' })
    const out = capture(first)
    expect(await migrations({ dir: 'm', git, profiles: [] }).run?.(out)).toBe(0)
    expect(out.lines).toEqual([
      'migrations: 0 migration(s) on main unchanged; 1 new, each numbered after them'
    ])
    const dropped = tree({ 'm/0001_init.sql': 'DROP TABLE t;' })
    expect(await migrations({ dir: 'm', git, profiles: [] }).run?.(capture(dropped))).toBe(1)
  })
})
