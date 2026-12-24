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

/** Which titles are the site's, and where their pull requests live. */
export interface ChangelogOptions {
  /** The scopes that are this site's (`['web', 'srd']`). Empty or left out: every scope, and unscoped titles too. */
  scopes?: readonly string[]
  /** The repository's web address, so `(#123)` becomes a link: `https://github.com/kith-town/duality-town`. */
  repo?: string
  /** The kinds that count. Default `feat`, `fix` and `perf`: what a player can notice. */
  types?: readonly string[]
}

const DEFAULT_TYPES: readonly string[] = ['feat', 'fix', 'perf']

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
  const scopes = options.scopes ?? []
  const types = options.types ?? DEFAULT_TYPES
  const subject = new RegExp(
    `^(?:${types.join('|')})(?:\\(([a-z0-9./-]+(?:,[a-z0-9./-]+)*)\\))?!?: (.+?)(?: \\(#(\\d+)\\))?$`
  )
  const byDate = new Map<string, ChangelogEntry>()
  for (const line of log.split('\n')) {
    const [when, title] = line.split('\t')
    const match = title?.match(subject)
    if (!when || !match) continue
    // A time is read as UTC, so its day and its `updated` always agree.
    const parsed = when.length > 10 ? new Date(when) : null
    const time = parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString() : undefined
    const date = time ? time.slice(0, 10) : when.slice(0, 10)
    if (scopes.length > 0 && !match[1]?.split(',').some(s => scopes.includes(s))) continue
    const pr = match[3]
    const text = match[2] ?? ''
    const item = pr && options.repo ? `${text} ([#${pr}](${options.repo}/pull/${pr}))` : text
    const day = byDate.get(date)
    if (day) {
      day.items.push(item)
      if (time && (!day.updated || time > day.updated)) day.updated = time
    } else byDate.set(date, time ? { date, items: [item], updated: time } : { date, items: [item] })
  }
  return [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date))
}

/**
 * One entry per day on the first-parent history of `HEAD` in `cwd` (the
 * site's checkout), newest first. A build without history (a shallow clone
 * with one commit, or no git) gets what little there is, never an error.
 */
export function readChangelog(cwd: string, options: ChangelogOptions = {}): ChangelogEntry[] {
  let log = ''
  try {
    log = execFileSync('git', ['log', '--first-parent', '--format=%cI%x09%s', 'HEAD'], {
      cwd,
      encoding: 'utf8',
      maxBuffer: 64 << 20,
      stdio: ['ignore', 'pipe', 'ignore']
    })
  } catch {
    return []
  }
  return changelogFromLog(log, options)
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
