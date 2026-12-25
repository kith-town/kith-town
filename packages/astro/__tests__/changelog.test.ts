import { describe, expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  changelogFromLog,
  changelogItemHtml,
  readChangelog,
  readReleaseNotes,
  releaseNotesFromLog,
  weeksFromLog
} from '../src/changelog'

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

describe('releaseNotesFromLog', () => {
  const commit = (line: string, body = '') => `\x1E${line}\n${body}\n`

  test('from the first written note on, only what has one is told', () => {
    const log = [
      commit('2026-12-24\tfix(web): retry the deploy (#5)'),
      commit(
        '2026-12-24\tfeat(web): ask to join (#4)',
        '* feat(web): ask to join\n\nRelease note: **Campaigns.** You can ask to join from a campaign’s page.\nRelease note (improved): **Agenda.** One line a session.\n\nCo-Authored-By: x'
      ),
      commit('2026-12-24\tfeat(web): an older thing (#3)'),
      commit('2026-12-23\tperf(web): quicker pages (#2)'),
      commit('2026-12-23\tchore(web): tidy (#1)')
    ].join('')
    expect(releaseNotesFromLog(log, { scopes: ['web'] })).toEqual([
      {
        date: '2026-12-24',
        notes: [
          { kind: 'new', text: '**Campaigns.** You can ask to join from a campaign’s page.' },
          { kind: 'improved', text: '**Agenda.** One line a session.' },
          { kind: 'new', text: 'An older thing' }
        ]
      },
      { date: '2026-12-23', notes: [{ kind: 'improved', text: 'Quicker pages' }] }
    ])
  })

  test('the same note in two of a squash’s messages is told once, and one of another scope not at all', () => {
    const twice = 'Release note: Said once.\n\n* fixup\n\nRelease note: Said once.'
    const log =
      commit('2026-12-24\tfix(web): a thing (#2)', twice) +
      commit('2026-12-24\tfix(bot): another (#1)', 'Release note: Not here.')
    expect(releaseNotesFromLog(log, { scopes: ['web'] })).toEqual([
      { date: '2026-12-24', notes: [{ kind: 'fixed', text: 'Said once.' }] }
    ])
  })

  test('a note counts whatever its change’s type, wrapped, in a list or in bold', () => {
    const log = commit(
      '2026-12-24\trefactor(web): move things (#1)',
      '- Release note: **Agenda.** One line\n  a session.\n- another point\n\n**Release note (fixed):** Dates hold still.\nCo-Authored-By: x'
    )
    expect(releaseNotesFromLog(log, { scopes: ['web'] })).toEqual([
      {
        date: '2026-12-24',
        notes: [
          { kind: 'improved', text: '**Agenda.** One line a session.' },
          { kind: 'fixed', text: 'Dates hold still.' }
        ]
      }
    ])
  })

  test('leaves out the titles from before the first note, and rewords or drops a note, when asked', () => {
    const log =
      commit('2026-12-24\tfeat(web): one (#3)', 'Release note: Wordy.\nRelease note: Kept.') +
      commit('2026-12-24\tfix(web): two (#2)', 'Release note: Dropped.') +
      commit('2026-12-23\tfeat(web): an older thing (#1)')
    const words = (note: string): string | null =>
      note === 'Dropped.' ? null : note.replace('Wordy', 'Plain')
    expect(releaseNotesFromLog(log, { scopes: ['web'], titles: false, words })).toEqual([
      {
        date: '2026-12-24',
        notes: [
          { kind: 'new', text: 'Plain.' },
          { kind: 'new', text: 'Kept.' }
        ]
      }
    ])
  })

  test('a change taken back takes its note with it', () => {
    const log =
      commit('2026-12-24\tRevert "feat(web): a thing (#1)" (#2)') +
      commit('2026-12-24\tfeat(web): a thing (#1)', 'Release note: A thing.')
    expect(releaseNotesFromLog(log, { scopes: ['web'] })).toEqual([])
  })

  test('readReleaseNotes answers an empty list outside a repository', () => {
    expect(readReleaseNotes(mkdtempSync(join(tmpdir(), 'notes-')))).toEqual([])
  })
})
