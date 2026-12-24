/**
 * A site's feedback desk: a player's "suggest or report" note, from the site
 * or its bot, waits in the site's D1, then an hourly sweep files it as a
 * labelled GitHub issue with no name on it.
 *
 * A note is written first and filed after, so a GitHub outage or a missing
 * token loses nothing: the next sweep files whatever is still waiting. The
 * text goes once filed, and the row once it is a day old, which is as long
 * as the daily limit needs it. The table is {@link FEEDBACK_SQL}.
 */

import type { D1Like } from '../d1/sql'
import { reportError } from '../errors/server'

/** What a note is: an idea, or something broken. */
export type FeedbackKind = 'suggestion' | 'report'

/** One note as it is sent: `sender` is an account or a Discord id, held for the daily limit alone. */
export interface FeedbackNote {
  sender: string
  /** Where it came from (`app`, `bot`): a key of the desk's `sources`. */
  source: string
  kind: FeedbackKind
  text: string
  /** The site path it was sent from, or null; anything but a site path is dropped (`feedbackPage`). */
  page: string | null
}

/** Why a note was refused: too short, too long, or the sender's day is full. */
export type FeedbackRefusal = 'short' | 'long' | 'limit'

/** What one sweep did, for its log line. */
export interface SweepResult {
  filed: number
  failed: number
  dropped: number
}

/** A site's desk: where its issues go and how it holds a note. */
export interface FeedbackDeskOptions {
  /** The GitHub repository the issues go to: `owner/name`. */
  repo: string
  /** The `User-Agent` GitHub sees: `salvageunion.io feedback`. */
  userAgent: string
  /** Each source's "Sent from …" words on the issue: `{ app: "the app's Suggest or report" }`. */
  sources: Readonly<Record<string, string>>
  /** The note's length bounds, in characters. Default 10 and 2000. */
  min?: number
  max?: number
  /** Notes one sender may send in a day. Default 5. */
  dailyLimit?: number
}

/**
 * A note's bounds and the desk's defaults.
 * @internal
 */
export const FEEDBACK_DEFAULTS = { min: 10, max: 2000, dailyLimit: 5 } as const

/** The feedback table, for a site's migrations. */
export const FEEDBACK_SQL = `-- Feedback notes waiting to be filed as GitHub issues (@kithtown/worker/feedback).
create table if not exists feedback (
  id integer primary key autoincrement,
  sender text not null,
  source text not null,
  kind text not null,
  text text,
  page text,
  created_at integer not null,
  issue integer,
  attempts integer not null default 0,
  filing_since integer
);
create index if not exists feedback_by_sender on feedback (sender, created_at);
create index if not exists feedback_by_created on feedback (created_at);
`

const DAY = 86_400_000

/** A note that could not be filed for this long is dropped rather than held. */
const GIVE_UP_AFTER = 7 * DAY

/** How long one filing holds its note: a second sweep never posts it while the first runs. */
const CLAIM_FOR = 15 * 60_000

/** How long one GitHub call may take: a whole batch stays well inside a claim. */
const POST_TIMEOUT = 20_000

/** The most notes one sweep files: a backlog drains over a few hours, never in one burst. */
const SWEEP_BATCH = 25

/** Every issue wears this label, plus `bug` for a report or `enhancement` for a suggestion. */
const FEEDBACK_LABEL = 'feedback'

/**
 * The page a note was sent from, as the issue names it: a site path (`/build/`)
 * and nothing else. Anything that is not one (spaces, a line break, a mention)
 * is dropped, since the caller sends it and the issue may be public.
 */
export function feedbackPage(raw: string | undefined): string | null {
  if (raw === undefined) return null
  return /^\/[\w\-./~%?=&+]{0,199}$/.test(raw) ? raw : null
}

/** Neutralise what GitHub would act on in a stranger's words: mentions and issue links. */
function quoteNote(text: string): string {
  return text
    .replace(/@/g, '@​')
    .replace(/#(\d)/g, '#​$1')
    .split('\n')
    .map(line => `> ${line}`)
    .join('\n')
}

/** The issue a note becomes: title, body, labels. */
function feedbackIssue(
  note: Pick<FeedbackNote, 'kind' | 'source' | 'text' | 'page'>,
  sources: Readonly<Record<string, string>>
): { title: string; body: string; labels: string[] } {
  const firstLine = note.text.split('\n')[0]?.trim() ?? ''
  const lead = note.kind === 'report' ? 'Report' : 'Suggestion'
  // Cut by code points, so an emoji is never split in two.
  const chars = Array.from(firstLine)
  const title = `${lead}: ${chars.length > 70 ? `${chars.slice(0, 69).join('')}…` : firstLine}`
  const from = Object.hasOwn(sources, note.source) ? sources[note.source] : 'this site'
  // Only a site path is named: anything else could break out of the code span.
  const page = feedbackPage(note.page ?? undefined)
  const where = page === null ? '' : `\n\nPage: \`${page.replace(/`/g, '')}\``
  return {
    title,
    body: `${quoteNote(note.text)}\n\nSent from ${from}.${where}`,
    labels: [FEEDBACK_LABEL, note.kind === 'report' ? 'bug' : 'enhancement']
  }
}

type Waiting = Pick<FeedbackNote, 'kind' | 'source' | 'text' | 'page'> & { id: number }

type Fetch = (input: string, init?: RequestInit) => Promise<Response>

/** The rows a D1 write changed, from its `meta` (bun:sqlite's `changes` in a test). */
function changes(result: unknown): number {
  const r = result as { meta?: { changes?: number }; changes?: number } | undefined
  return r?.meta?.changes ?? r?.changes ?? 0
}

/** A site's feedback desk. */
export interface FeedbackDesk {
  /** Check a note and its sender's day, and write it to wait for the sweep; null once it is in. */
  accept(db: D1Like, note: FeedbackNote, now?: number): Promise<FeedbackRefusal | null>
  /**
   * The hourly sweep: delete filed rows a day old and notes that waited a
   * week, then file what is waiting with `token` (one that may open issues on
   * the repo). Without a token nothing is filed and the notes wait. Throws,
   * after the batch, when a filed note could not be marked filed.
   */
  sweep(
    db: D1Like,
    token: string | undefined,
    fetchImpl?: Fetch,
    now?: number
  ): Promise<SweepResult>
  /** Every note these senders sent: their account is going. */
  dropOf(db: D1Like, senders: readonly string[]): Promise<void>
  /** The issue a note becomes. */
  issueFor(note: Pick<FeedbackNote, 'kind' | 'source' | 'text' | 'page'>): {
    title: string
    body: string
    labels: string[]
  }
}

/** A site's desk over its D1 (`FEEDBACK_SQL`), filing into `options.repo`. */
export function feedbackDesk(options: FeedbackDeskOptions): FeedbackDesk {
  const min = options.min ?? FEEDBACK_DEFAULTS.min
  const max = options.max ?? FEEDBACK_DEFAULTS.max
  const dailyLimit = options.dailyLimit ?? FEEDBACK_DEFAULTS.dailyLimit
  const issueFor: FeedbackDesk['issueFor'] = note => feedbackIssue(note, options.sources)

  async function fileOne(note: Waiting, token: string, fetchImpl: Fetch): Promise<number> {
    const response = await fetchImpl(`https://api.github.com/repos/${options.repo}/issues`, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': options.userAgent,
        'X-GitHub-Api-Version': '2022-11-28'
      },
      body: JSON.stringify(issueFor(note)),
      signal: AbortSignal.timeout(POST_TIMEOUT)
    })
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
    // Filed is filed: an unreadable answer still marks it, so it is never posted twice.
    const body = (await response.json().catch(() => null)) as { number?: unknown } | null
    return typeof body?.number === 'number' ? body.number : 0
  }

  return {
    issueFor,
    async accept(db, note, now = Date.now()) {
      const text = note.text.trim()
      if (text.length < min) return 'short'
      if (text.length > max) return 'long'
      // One statement counts the sender's day and writes, so notes sent at
      // once can't all slip under the limit.
      const written = await db
        .prepare(
          `insert into feedback (sender, source, kind, text, page, created_at)
           select ?1, ?2, ?3, ?4, ?5, ?6
           where (select count(*) from feedback where sender = ?1 and created_at >= ?7) < ?8`
        )
        .bind(
          note.sender,
          note.source,
          note.kind,
          text,
          feedbackPage(note.page ?? undefined),
          now,
          now - DAY,
          dailyLimit
        )
        .run()
      return changes(written) > 0 ? null : 'limit'
    },
    async dropOf(db, senders) {
      if (senders.length === 0) return
      await db.batch(
        senders.map(sender => db.prepare('delete from feedback where sender = ?1').bind(sender))
      )
    },
    async sweep(db, token, fetchImpl = fetch, now = Date.now()) {
      const [filedOld, stale] = await db.batch([
        db
          .prepare('delete from feedback where issue is not null and created_at < ?1')
          .bind(now - DAY),
        db
          .prepare('delete from feedback where issue is null and created_at < ?1')
          .bind(now - GIVE_UP_AFTER)
      ])
      if (changes(stale) > 0)
        reportError(
          new Error('Feedback notes were deleted: a week went by and none could be filed'),
          {
            step: 'feedback-dropped',
            notes: changes(stale)
          }
        )
      const result = { filed: 0, failed: 0, dropped: changes(filedOld) + changes(stale) }
      if (!token) return result

      const { results } = await db
        .prepare(
          `update feedback set filing_since = ?1
           where id in (select id from feedback where issue is null and text is not null
             and (filing_since is null or filing_since < ?2)
             order by attempts, created_at limit ${SWEEP_BATCH})
           returning id, kind, source, text, page, attempts, created_at`
        )
        .bind(now, now - CLAIM_FOR)
        .all<Waiting & { attempts: number; created_at: number }>()
      const unmarked: number[] = []
      let refusal: unknown
      // `returning` keeps no order: the least-tried, oldest note goes first.
      results.sort((a, b) => a.attempts - b.attempts || a.created_at - b.created_at)
      for (const note of results) {
        const issue = await fileOne(note, token, fetchImpl).catch(err => {
          refusal ??= err
          return null
        })
        if (issue === null) {
          result.failed += 1
          // Not filed: if this write fails too, the claim lapses and the note waits anyway.
          const retry = () =>
            db
              .prepare(
                'update feedback set attempts = attempts + 1, filing_since = null where id = ?1'
              )
              .bind(note.id)
              .run()
          await retry()
            .catch(retry)
            .catch(() => undefined)
        } else {
          result.filed += 1
          // Filed on GitHub: a failed write here is retried rather than ending
          // the sweep, so the notes after it still go.
          const mark = () =>
            db
              .prepare(
                'update feedback set issue = ?2, text = null, filing_since = null where id = ?1'
              )
              .bind(note.id, issue)
              .run()
          await mark()
            .catch(mark)
            .catch(() => unmarked.push(note.id))
        }
      }
      // Once a sweep, however many notes GitHub refused: why, before a week drops them.
      if (refusal !== undefined)
        reportError(refusal, { step: 'feedback-file', notes: result.failed })
      // Filed but not marked: the database said no twice. Said loudly, after
      // the rest of the batch went, since a later sweep could post them again.
      if (unmarked.length > 0)
        throw new Error(
          `feedback sweep: filed note(s) ${unmarked.join(', ')} on GitHub but could not mark them`
        )
      return result
    }
  }
}
