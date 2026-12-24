import { describe, expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { changelogFromLog, changelogItemHtml, readChangelog, weeksFromLog } from '../src/changelog'

const REPO = 'https://github.com/example/site'

const LOG = [
  '2026-12-16\tfeat(web): a share dialog (#12)',
  '2026-12-16\tchore(deps): bump things (#13)',
  '2026-12-15\tfix(bot): a bot fix (#11)',
  '2026-12-16\tfix(web,srd): a later commit from an older branch (#10)',
  '2026-12-14\tperf(srd)!: faster search',
  '2026-12-14\tfeat: an unscoped feature (#9)',
  '2026-12-13\tdocs(web): words (#8)'
].join('\n')

describe('weeksFromLog', () => {
  test('a week runs Monday to Sunday, new things apart from fixes, in the site’s words', () => {
    // 2026-12-14 is a Monday.
    const log = `${LOG}\n2026-12-13\tfeat(web): the Sunday before (#7)`
    const words = (item: string): string | null =>
      item === 'a share dialog' ? null : item.toUpperCase()
    expect(weeksFromLog(log, { scopes: ['web', 'srd'], words })).toEqual([
      {
        week: '2026-12-14',
        added: [],
        fixed: ['A LATER COMMIT FROM AN OLDER BRANCH', 'FASTER SEARCH'],
        items: [
          { kind: 'fixed', text: 'A LATER COMMIT FROM AN OLDER BRANCH', pr: 10 },
          { kind: 'fixed', text: 'FASTER SEARCH' }
        ]
      },
      {
        week: '2026-12-07',
        added: ['THE SUNDAY BEFORE'],
        fixed: [],
        items: [{ kind: 'new', text: 'THE SUNDAY BEFORE', pr: 7 }]
      }
    ])
  })

  test('items start with a capital, and a change taken back is left out', () => {
    const items = (...titles: string[]): unknown =>
      weeksFromLog(titles.map(title => `2026-12-15\t${title}`).join('\n')).flatMap(w => w.items)
    expect(items('Revert "feat(web): dice (#1)" (#2)', 'feat(web): dice (#1)')).toEqual([])
    expect(items('revert: fix: a leak (#2)', 'fix: a leak (#1)')).toEqual([])
    // Landed again after, or the revert itself taken back: it counts.
    expect(items('feat: dice (#3)', 'Revert "feat: dice (#1)" (#2)', 'feat: dice (#1)')).toEqual([
      { kind: 'new', text: 'Dice', pr: 3 }
    ])
    expect(
      items(
        'Revert "Revert "feat: dice (#1)" (#2)" (#3)',
        'Revert "feat: dice (#1)" (#2)',
        'feat: dice (#1)'
      )
    ).toEqual([{ kind: 'new', text: 'Dice', pr: 1 }])
    expect(
      items('Reapply "feat: dice (#1)" (#3)', 'Revert "feat: dice (#1)" (#2)', 'feat: dice (#1)')
    ).toEqual([{ kind: 'new', text: 'Dice', pr: 1 }])
  })
})

describe('changelogFromLog', () => {
  test('keeps feat, fix and perf under the site scopes, one entry per day, newest first', () => {
    expect(changelogFromLog(LOG, { scopes: ['web', 'srd'], repo: REPO })).toEqual([
      {
        date: '2026-12-16',
        items: [
          `a share dialog ([#12](${REPO}/pull/12))`,
          `a later commit from an older branch ([#10](${REPO}/pull/10))`
        ]
      },
      { date: '2026-12-14', items: ['faster search'] }
    ])
  })

  test('without scopes, every scope and unscoped titles count', () => {
    const entries = changelogFromLog(LOG)
    expect(entries.map(e => e.date)).toEqual(['2026-12-16', '2026-12-15', '2026-12-14'])
    expect(entries[2]?.items).toEqual(['faster search', 'an unscoped feature'])
  })

  test('without a repo, the pull request number is dropped rather than left unlinked', () => {
    expect(changelogFromLog('2026-12-16\tfeat(web): x (#1)', { scopes: ['web'] })).toEqual([
      { date: '2026-12-16', items: ['x'] }
    ])
  })

  test('types narrows the kinds', () => {
    expect(changelogFromLog(LOG, { types: ['perf'] })).toEqual([
      { date: '2026-12-14', items: ['faster search'] }
    ])
  })
})

test('with times, each day carries its latest change', () => {
  const entries = changelogFromLog(
    [
      '2026-12-16T18:00:00-05:00\tfix(web): b (#2)',
      '2026-12-16T09:00:00-05:00\tfeat(web): a (#1)'
    ].join('\n'),
    { scopes: ['web'] }
  )
  expect(entries).toEqual([
    { date: '2026-12-16', items: ['b', 'a'], updated: '2026-12-16T23:00:00.000Z' }
  ])
})

test('a time is read as UTC: its day and updated agree across time zones', () => {
  const entries = changelogFromLog(
    ['2026-12-16T01:00:00+00:00\tfeat(web): b', '2026-12-15T23:30:00-08:00\tfeat(web): a'].join(
      '\n'
    )
  )
  expect(entries).toEqual([
    { date: '2026-12-16', items: ['b', 'a'], updated: '2026-12-16T07:30:00.000Z' }
  ])
})

test('readChangelog answers an empty list outside a repository', () => {
  expect(readChangelog(mkdtempSync(join(tmpdir(), 'changelog-')))).toEqual([])
})

test('readChangelog reads this repository', () => {
  expect(Array.isArray(readChangelog(import.meta.dir))).toBe(true)
})

test('changelogItemHtml links https links and escapes the rest', () => {
  expect(changelogItemHtml('a < b ([#1](https://x/pull/1)) [no](javascript:x)')).toBe(
    'a &lt; b (<a href="https://x/pull/1">#1</a>) [no](javascript:x)'
  )
})
