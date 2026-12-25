/**
 * A site's changelog, read from `main`'s history at build time: what changed,
 * a day at a time, for players who visit once a session and would otherwise
 * find the site moved under them.
 *
 * A squash title is the entry. Only `feat`, `fix` and `perf` count, and only
 * under one of the site's own scopes: a title may name several
 * (`feat(web,srd): …`) and is still one item; an unscoped title, or another
 * workspace's, is not the site's. Node-only: a site's build calls it and ships
 * only the entries, never this module.
 */

import { execFileSync } from 'node:child_process'

/** One day of the changelog: its date (`YYYY-MM-DD`) and its items, as inline markdown. */
export interface ChangelogEntry {
  date: string
  items: string[]
  /** When the day's latest change reached `main` (ISO 8601), where the log gave times. */
  updated?: string
}

/** One week of the changelog, Monday to Sunday: what is new, then what was fixed. */
export interface ChangelogWeek {
  /** Its Monday, `YYYY-MM-DD`. */
  week: string
  /** Its `feat` titles, newest first, as inline markdown. */
  added: string[]
  /** Its `fix` and `perf` titles, newest first. */
  fixed: string[]
  /** The same, as data for a page that draws its own: newest first, new things and fixes together. */
  items: ChangelogItem[]
}

/** One change, ready to draw. */
export interface ChangelogItem {
  kind: 'new' | 'fixed'
  /** Its title with a capital first letter, or the site's own `words`. */
  text: string
  /** Its pull request's number, where the title carried one. */
  pr?: number
}

/** How `readChangelogWeeks` reads: as `readChangelog`, with the site's own words for a title. */
export interface ChangelogWeekOptions extends ChangelogOptions {
  /** An item in the reader's words, or null to leave it out. Asked with its link and, for `items`, without. A week left empty is left out too. */
  words?: (item: string) => string | null
}

/** What a release note is about: something new, something better, or something put right. */
export type ReleaseNoteKind = 'new' | 'improved' | 'fixed'

/** One day of release notes: its date (`YYYY-MM-DD`) and what changed, newest first. */
export interface ReleaseDay {
  date: string
  notes: { kind: ReleaseNoteKind; text: string }[]
}

/** Which titles are the site's, and where their pull requests live. */
export interface ChangelogOptions {
  /** The scopes that are this site's (`['web', 'srd']`). Empty or left out: every scope, and unscoped titles too. */
  scopes?: readonly string[]
  /** The repository's web address, so `(#123)` becomes a link: `https://github.com/kith-town/duality-town`. */
  repo?: string
  /** The kinds that count. Default `feat`, `fix` and `perf`: what a player can notice. */
  types?: readonly string[]
}

/** How `readReleaseNotes` reads: the site's scopes, and what to do with a note as it was written. */
export interface ReleaseNoteOptions extends ChangelogOptions {
  /** False leaves out the changes from before the first note, instead of showing their titles. */
  titles?: boolean
  /** A note in other words, or null to leave it out: for one already merged. */
  words?: (note: string) => string | null
}

const DEFAULT_TYPES: readonly string[] = ['feat', 'fix', 'perf']

/** One title that counts: its day, its time where the log gave one, its kind and its item. */
interface Change {
  readonly date: string
  readonly time: string | undefined
  readonly type: string
  readonly item: string
  readonly text: string
  readonly pr: number | undefined
}

/** A title without the pull request number a squash merge adds. */
const bare = (title: string): string => title.replace(/ \(#\d+\)$/, '')

/**
 * The lines a later commit took back (`Revert "feat: …" (#12)`, `revert: feat: …`).
 * Read as the log runs, newest first: each revert takes back the one change
 * before it, so the same work landed again still counts, and one that was
 * itself taken back takes back nothing.
 */
function takenBack(lines: readonly string[]): ReadonlySet<number> {
  const taken = new Set<number>()
  const waiting = new Map<string, number>()
  lines.forEach((line, index) => {
    const title = bare(line.split('\t')[1] ?? '')
    const asked = waiting.get(title) ?? 0
    if (asked > 0) {
      waiting.set(title, asked - 1)
      taken.add(index)
      return
    }
    const quoted = /^(Revert|Reapply) "(.*)"$/.exec(title)
    // Git's own name for taking back a revert is Reapply.
    const inner = quoted
      ? quoted[1] === 'Reapply'
        ? `Revert "${quoted[2]}"`
        : (quoted[2] ?? '')
      : title.replace(/^revert(\([^)]*\))?!?: /, '')
    if (inner === title) return
    const of = bare(inner)
    waiting.set(of, (waiting.get(of) ?? 0) + 1)
  })
  return taken
}

/** Each line's change, by the line's place, for the lines that count. */
function changesByLine(
  lines: readonly string[],
  options: ChangelogOptions
): ReadonlyMap<number, Change> {
  const scopes = options.scopes ?? []
  const types = options.types ?? DEFAULT_TYPES
  const subject = new RegExp(
    `^(${types.join('|')})(?:\\(([a-z0-9./-]+(?:,[a-z0-9./-]+)*)\\))?!?: (.+?)(?: \\(#(\\d+)\\))?$`
  )
  const taken = takenBack(lines)
  const changes = new Map<number, Change>()
  lines.forEach((line, index) => {
    if (taken.has(index)) return
    const [when, title] = line.split('\t')
    const match = title?.match(subject)
    if (!when || !match) return
    const [, type = '', scope, text = '', pr] = match
    if (scopes.length > 0 && !scope?.split(',').some(s => scopes.includes(s))) return
    // A time is read as UTC, so its day and its `updated` always agree.
    const parsed = when.length > 10 ? new Date(when) : null
    const time = parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString() : undefined
    const item = pr && options.repo ? `${text} ([#${pr}](${options.repo}/pull/${pr}))` : text
    changes.set(index, {
      date: time ? time.slice(0, 10) : when.slice(0, 10),
      time,
      type,
      item,
      text,
      pr: pr ? Number(pr) : undefined
    })
  })
  return changes
}

const changesFromLog = (log: string, options: ChangelogOptions): Change[] => [
  ...changesByLine(log.split('\n'), options).values()
]

/**
 * `log` is `git log --format=%cI%x09%s` output, newest first: each line the
 * time a change reached `main` and its title (a short `YYYY-MM-DD` date works
 * too, with no `updated`).
 *
 * `%cI` is the day a change reached `main` (the committer date), not the day
 * its branch began, so a long-lived pull request lands on the day it shipped.
 * Each day is one entry wherever its commits fall, and the entries run newest
 * day first.
 * @internal
 */
export function changelogFromLog(log: string, options: ChangelogOptions = {}): ChangelogEntry[] {
  const byDate = new Map<string, ChangelogEntry>()
  for (const { date, time, item } of changesFromLog(log, options)) {
    const day = byDate.get(date)
    if (day) {
      day.items.push(item)
      if (time && (!day.updated || time > day.updated)) day.updated = time
    } else byDate.set(date, time ? { date, items: [item], updated: time } : { date, items: [item] })
  }
  return [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date))
}

/** The Monday of the week `date` (`YYYY-MM-DD`) falls in. */
function mondayOf(date: string): string {
  const at = new Date(`${date}T00:00:00Z`)
  at.setUTCDate(at.getUTCDate() - ((at.getUTCDay() + 6) % 7))
  return at.toISOString().slice(0, 10)
}

/**
 * The same log by the week, newest first: a page a reader can take in, where a
 * busy site's days run on for screens. Show the last few and fold the rest.
 * @internal
 */
export function weeksFromLog(log: string, options: ChangelogWeekOptions = {}): ChangelogWeek[] {
  const byWeek = new Map<string, ChangelogWeek>()
  // By day first: an old branch's commit can stand out of order in the log. The sort is stable.
  const changes = changesFromLog(log, options).sort((a, b) => b.date.localeCompare(a.date))
  for (const { date, type, item, text, pr } of changes) {
    const words = options.words ? options.words(item) : item
    const plain = options.words ? options.words(text) : text
    if (words === null) continue
    const week = mondayOf(date)
    const entry = byWeek.get(week) ?? { week, added: [], fixed: [], items: [] }
    byWeek.set(week, entry)
    entry[type === 'feat' ? 'added' : 'fixed'].push(words)
    if (plain === null) continue
    entry.items.push({
      kind: type === 'feat' ? 'new' : 'fixed',
      text: plain.charAt(0).toUpperCase() + plain.slice(1),
      ...(pr === undefined ? {} : { pr })
    })
  }
  return [...byWeek.values()]
}

function historyOf(cwd: string, format = '%cI%x09%s'): string {
  try {
    return execFileSync('git', ['log', '--first-parent', `--format=${format}`, 'HEAD'], {
      cwd,
      encoding: 'utf8',
      maxBuffer: 64 << 20,
      stdio: ['ignore', 'pipe', 'ignore']
    })
  } catch {
    return ''
  }
}

/** `readChangelog` by the week, each week's new things apart from its fixes. */
export function readChangelogWeeks(
  cwd: string,
  options: ChangelogWeekOptions = {}
): ChangelogWeek[] {
  return weeksFromLog(historyOf(cwd), options)
}

/**
 * One entry per day on the first-parent history of `HEAD` in `cwd` (the
 * site's checkout), newest first. A build without history (a shallow clone
 * with one commit, or no git) gets what little there is, never an error.
 */
export function readChangelog(cwd: string, options: ChangelogOptions = {}): ChangelogEntry[] {
  return changelogFromLog(historyOf(cwd), options)
}

const RECORD = '\u001E'
/** A note's first line, as itself, in a list or in bold. */
const NOTE = /^[-*\s]{0,6}release note(?: \((new|improved|fixed)\))?(?::\*\*|\*\*:|:) *(\S.*)$/i
/** What can't be the rest of a wrapped note: a blank line, a list item or a trailer. */
const NOTE_ENDS = /^\s*$|^\s{0,8}[-*] |^[A-Z][A-Za-z]{0,30}(?:-[A-Za-z]{1,30}){1,4}: /
const KINDS: Record<string, ReleaseNoteKind> = { feat: 'new', perf: 'improved', fix: 'fixed' }

/** A change's written notes: every `Release note:` of its message, wrapped or not, the same one said twice counted once. */
function notesIn(message: string, type: string): ReleaseDay['notes'] {
  const found: ReleaseDay['notes'] = []
  let open: ReleaseDay['notes'][number] | null = null
  for (const line of message.split(/\r?\n/)) {
    const [, kind, text] = NOTE.exec(line) ?? []
    if (text) {
      open = {
        kind: (kind?.toLowerCase() as ReleaseNoteKind | undefined) ?? KINDS[type] ?? 'improved',
        text: text.trim()
      }
      found.push(open)
    } else if (NOTE_ENDS.test(line)) open = null
    else if (open) open.text += ` ${line.trim()}`
  }
  return [...new Map(found.map(note => [note.text, note])).values()]
}

/**
 * `log` is `git log --format=%x1E%cI%x09%s%n%b`, newest first. Since the first change with a
 * note, only what has one counts, whatever its type; the changes before it keep their titles.
 * @internal
 */
export function releaseNotesFromLog(log: string, options: ReleaseNoteOptions = {}): ReleaseDay[] {
  const records = log.split(RECORD).slice(1)
  const lines = records.map(record => record.split('\n', 1)[0] ?? '')
  const byLine = changesByLine(lines, { ...options, types: ['[a-z]+'] })
  const titled = options.titles === false ? [] : (options.types ?? DEFAULT_TYPES)
  const written = records.map((record, index) => {
    const change = byLine.get(index)
    return change ? notesIn(record.slice((lines[index] ?? '').length), change.type) : []
  })
  const firstWritten = written.findLastIndex(notes => notes.length > 0)
  const byDate = new Map<string, ReleaseDay>()
  for (const [index, { date, type, text }] of byLine) {
    const notes: ReleaseDay['notes'] =
      index <= firstWritten
        ? (written[index] ?? []).flatMap(note => {
            const words = options.words ? options.words(note.text) : note.text
            return words === null ? [] : [{ ...note, text: words }]
          })
        : titled.includes(type)
          ? [
              {
                kind: KINDS[type] ?? 'improved',
                text: text.charAt(0).toUpperCase() + text.slice(1)
              }
            ]
          : []
    if (notes.length === 0) continue
    const day = byDate.get(date) ?? { date, notes: [] }
    day.notes.push(...notes)
    byDate.set(date, day)
  }
  return [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date))
}

/**
 * What changed, in words written for a site's readers: the `Release note:` lines of the messages
 * on `HEAD`'s first-parent history in `cwd`, a day at a time, newest first. Changes from before
 * the first note keep their titles, unless `titles` is false.
 */
export function readReleaseNotes(cwd: string, options: ReleaseNoteOptions = {}): ReleaseDay[] {
  return releaseNotesFromLog(historyOf(cwd, '%x1E%cI%x09%s%n%b'), options)
}

/** What the Atom feed says about the site. */
export interface ChangelogFeedOptions {
  /** The site's origin, no trailing slash: `https://duality.town`. */
  site: string
  /** The changelog page's path. Default `/changelog/`. */
  page?: string
  /** The feed's own path. Default `/changelog.xml`. */
  self?: string
  /** The feed's title: `Changelog · Duality.town`. */
  title: string
  subtitle?: string
  /** Who the entries are by: the site's name. */
  author: string
}

// Bounded, so a crafted item cannot make the scan slow (CodeQL js/polynomial-redos).
const LINK = /\[([^\][]{1,200})\]\((https:[^)\s]{1,500})\)/g

/** Text made safe inside XML and HTML. */
function escapeMarkup(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** One item's inline markdown as HTML: its links linked, the rest escaped. */
export function changelogItemHtml(item: string): string {
  let html = ''
  let last = 0
  for (const match of item.matchAll(LINK)) {
    const [whole, text = '', href = ''] = match
    const at = match.index ?? 0
    html += `${escapeMarkup(item.slice(last, at))}<a href="${escapeMarkup(href)}">${escapeMarkup(text)}</a>`
    last = at + whole.length
  }
  return html + escapeMarkup(item.slice(last))
}
