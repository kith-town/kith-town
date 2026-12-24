/**
 * A site's feedback desk: a player's "suggest or report" note, from the site
 * or its bot, waits in the site's D1, then an hourly sweep emails it to the
 * site's own address with no name on it.
 *
 * A note is written first and sent after, so a mail outage or a missing
 * binding loses nothing: the next sweep sends whatever is still waiting. The
 * text goes once sent, and the row once it is a day old, which is as long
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
  sent: number
  failed: number
  dropped: number
}

/** A site's desk: where its notes go and how it holds a note. */
export interface FeedbackDeskOptions {
  /** The address the notes go to: `feedback@lantern.example`. */
  to: string
  /** The address they come from, on a domain onboarded to Cloudflare Email Sending. Default `to`. */
  from?: string
  /** The sender's name in the inbox: `Lantern feedback`. */
  name: string
  /** Each source's "Sent from …" words in the email: `{ app: "the app's Suggest or report" }`. */
  sources: Readonly<Record<string, string>>
  /** The note's length bounds, in characters. Default 10 and 2000. */
  min?: number
  max?: number
  /** Notes one sender may send in a day. Default 5. */
  dailyLimit?: number
}

/** The email a note becomes. */
export interface FeedbackMail {
  subject: string
  text: string
}

/** A Cloudflare Email Sending binding's `send`, the part used. */
export interface FeedbackMailBinding {
  send(
    message: FeedbackMail & { from: { email: string; name: string }; to: string }
  ): Promise<unknown>
}

/**
 * A note's bounds and the desk's defaults.
 * @internal
 */
export const FEEDBACK_DEFAULTS = { min: 10, max: 2000, dailyLimit: 5 } as const

/** The feedback table, for a site's migrations. */
export const FEEDBACK_SQL = `-- Feedback notes waiting to be emailed (@kithtown/worker/feedback). Sent once issue is set.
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

/** A note that could not be sent for this long is dropped rather than held. */
const GIVE_UP_AFTER = 7 * DAY

/** How long one sending holds its note: a second sweep never sends it while the first runs. */
const CLAIM_FOR = 15 * 60_000

/** The most notes one sweep sends: a backlog drains over a few hours, never in one burst. */
const SWEEP_BATCH = 25

/**
 * The page a note was sent from, as the email names it: a site path (`/build/`)
 * and nothing else. Anything that is not one (spaces, a line break) is dropped,
 * since the caller sends it.
 */
export function feedbackPage(raw: string | undefined): string | null {
  if (raw === undefined) return null
  return /^\/[\w\-./~%?=&+]{0,199}$/.test(raw) ? raw : null
}

/** The email a note becomes: its subject and its plain text. */
function feedbackMail(
  note: Pick<FeedbackNote, 'kind' | 'source' | 'text' | 'page'>,
  sources: Readonly<Record<string, string>>
): FeedbackMail {
  // One line with no control characters: it goes in a mail header.
  const firstLine = (note.text.split(/[\r\n]/)[0] ?? '').replace(/\p{Cc}/gu, ' ').trim()
  const lead = note.kind === 'report' ? 'Report' : 'Suggestion'
  // Cut by code points, so an emoji is never split in two.
  const chars = Array.from(firstLine)
  const subject = `${lead}: ${chars.length > 70 ? `${chars.slice(0, 69).join('')}…` : firstLine}`
  const from = Object.hasOwn(sources, note.source) ? sources[note.source] : 'this site'
  const page = feedbackPage(note.page ?? undefined)
  const where = page === null ? '' : `\nPage: ${page}`
  return { subject, text: `${note.text}\n\n--\nSent from ${from}.${where}\n` }
}

type Waiting = Pick<FeedbackNote, 'kind' | 'source' | 'text' | 'page'> & { id: number }

/** The rows a D1 write changed, from its `meta` (bun:sqlite's `changes` in a test). */
function changes(result: unknown): number {
  const r = result as { meta?: { changes?: number }; changes?: number } | undefined
  return r?.meta?.changes ?? r?.changes ?? 0
}

/** How one sweep runs. */
export interface FeedbackSweepOptions {
  now?: number
  /** Whether this is the site's staging: its subjects then start "[staging]". */
  staging?: boolean
}

/** A site's feedback desk. */
export interface FeedbackDesk {
  /** Check a note and its sender's day, and write it to wait for the sweep; null once it is in. */
  accept(db: D1Like, note: FeedbackNote, now?: number): Promise<FeedbackRefusal | null>
  /**
   * The hourly sweep: delete sent rows a day old and notes that waited a
   * week, then send what is waiting through `mail` (the site's `send_email`
   * binding). Without it nothing is sent and the notes wait. Throws, after the
   * batch, when a sent note could not be marked sent.
   */
  sweep(
    db: D1Like,
    mail: FeedbackMailBinding | undefined,
    options?: FeedbackSweepOptions
  ): Promise<SweepResult>
  /** Every note these senders sent: their account is going. */
  dropOf(db: D1Like, senders: readonly string[]): Promise<void>
  /** The email a note becomes. */
  mailFor(note: Pick<FeedbackNote, 'kind' | 'source' | 'text' | 'page'>): FeedbackMail
}

/** A site's desk over its D1 (`FEEDBACK_SQL`), sending to `options.to`. */
export function feedbackDesk(options: FeedbackDeskOptions): FeedbackDesk {
  const min = options.min ?? FEEDBACK_DEFAULTS.min
  const max = options.max ?? FEEDBACK_DEFAULTS.max
  const dailyLimit = options.dailyLimit ?? FEEDBACK_DEFAULTS.dailyLimit
  const from = { email: options.from ?? options.to, name: options.name }
  const mailFor: FeedbackDesk['mailFor'] = note => feedbackMail(note, options.sources)

  return {
    mailFor,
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
    async sweep(db, mail, { now = Date.now(), staging = false } = {}) {
      const [sentOld, stale] = await db.batch([
        db
          .prepare('delete from feedback where issue is not null and created_at < ?1')
          .bind(now - DAY),
        db
          .prepare('delete from feedback where issue is null and created_at < ?1')
          .bind(now - GIVE_UP_AFTER)
      ])
      if (changes(stale) > 0)
        reportError(
          new Error('Feedback notes were deleted: a week went by and none could be sent'),
          {
            step: 'feedback-dropped',
            notes: changes(stale)
          }
        )
      const result = { sent: 0, failed: 0, dropped: changes(sentOld) + changes(stale) }
      if (!mail) return result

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
        const { subject, text } = mailFor(note)
        // No timeout: a send given up on may still arrive, and would go again next hour.
        const sent = await mail
          .send({
            from,
            to: options.to,
            subject: staging ? `[staging] ${subject}` : subject,
            text
          })
          .then(
            () => true,
            err => {
              refusal ??= err
              return false
            }
          )
        if (!sent) {
          result.failed += 1
          // Not sent: if this write fails too, the claim lapses and the note waits anyway.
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
          result.sent += 1
          // Sent: a failed write here is retried rather than ending
          // the sweep, so the notes after it still go.
          const mark = () =>
            db
              .prepare(
                'update feedback set issue = 0, text = null, filing_since = null where id = ?1'
              )
              .bind(note.id)
              .run()
          await mark()
            .catch(mark)
            .catch(() => unmarked.push(note.id))
        }
      }
      // Once a sweep, however many notes were refused: why, before a week drops them.
      if (refusal !== undefined)
        reportError(refusal, { step: 'feedback-send', notes: result.failed })
      // Sent but not marked: the database said no twice. Said loudly, after
      // the rest of the batch went, since a later sweep could send them again.
      if (unmarked.length > 0)
        throw new Error(
          `feedback sweep: sent note(s) ${unmarked.join(', ')} but could not mark them`
        )
      return result
    }
  }
}
