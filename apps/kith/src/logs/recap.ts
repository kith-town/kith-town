import { fingerprint } from '../projection/fingerprint.ts'
import type { PersonId } from '../people.ts'
import type { Env } from '../env.ts'
import { isGm } from '../campaigns/roster.ts'
import { escapeMarkdown } from '../discord/markdown.ts'
import { postNoticeOnce } from '../attendance/notice.ts'
import { loadProjectionTarget, sessionTitle } from '../projection/target.ts'
import { addSessionLog, normaliseLogBody } from './session-log.ts'
import { dmPlayers } from '../attendance/player-dm.ts'
import { db, schema } from '../db/index.ts'
import { rearm } from '../jobs/arm.ts'
import { and, eq, sql } from 'drizzle-orm'
import { withoutLinks } from '../wiki-words.ts'
import { armNews } from '../notify/news-job.ts'
import { recapReaders, recapUnread } from './unread-recap.ts'

export const RECAP_POST_JOB = 'recap.post'
export const RECAP_DM_JOB = 'recap.dm'

/**
 * How often a recap is tried: each try waits a minute longer than the last, so
 * about two days, for somebody to mend the channel. Sending it again starts over.
 */
export const RECAP_POST_TRIES = 75

/** What Discord takes in one message. */
const MESSAGE_MAX = 2000

/**
 * Writing a recap: the whole of what one is, with one caller today.
 *
 * #46 names two doors into this — the modal on the correction post, and the
 * console form — and a shared function with one caller is a smaller review than
 * the same code written inside `handleModal` and lifted out a PR later. The
 * reviewer of the second door would then have to read a move and a feature at
 * once.
 *
 * It stores first and posts second, from a job (`postRecap`), so a post Discord
 * won't take is tried again without asking the GM to write it twice. The same
 * words sent again (a click whose answer was lost) are the same recap.
 *
 * That order is the point. The row is the
 * record; the message is the announcement. A post that went up without a row
 * behind it would be a recap nobody can find again, and the whole reason
 * `session_logs` exists is that Discord messages are not a database.
 */
export type RecapOutcome =
  | { outcome: 'written'; body: string }
  | { outcome: 'nothing-written' }
  | { outcome: 'no-session' }
  | { outcome: 'not-yours' }

export async function writeRecap(
  env: Env,
  entry: { sessionId: string; authorId: PersonId; body: string }
): Promise<RecapOutcome> {
  const target = await loadProjectionTarget(env, entry.sessionId)
  if (!target) return { outcome: 'no-session' }

  const may = await mayRecap(env, target.session.campaignId, entry.sessionId, entry.authorId)
  if (may !== 'yes') return { outcome: 'not-yours' }

  const log = (await sameRecap(env, entry)) ?? (await addSessionLog(env, entry))
  // An empty box is not an error and is not an empty row. A recap is appended,
  // never replaced, so there is no "clear it" to express and nothing to say.
  if (!log) return { outcome: 'nothing-written' }

  const post = `${RECAP_POST_JOB}:${log.id}`
  if (target.campaign) {
    const readers = await recapReaders(env, target.campaign.id, entry.authorId)
    await recapUnread(env, log.id, readers, post)
    // Sent again, for its post to be tried again: no news to them.
    if (!(await hasJob(env, post))) await armNews(env, { what: 'recap', logId: log.id }, true)
  }
  await rearm(db(env), [
    {
      id: post,
      kind: RECAP_POST_JOB,
      payload: { logId: log.id },
      runAt: Math.floor(Date.now() / 1000)
    }
  ])
  return { outcome: 'written', body: log.body }
}

const hasJob = async (env: Env, id: string): Promise<boolean> =>
  (await db(env)
    .select({ id: schema.jobs.id })
    .from(schema.jobs)
    .where(eq(schema.jobs.id, id))
    .get()) !== undefined

/** This recap, when its author already wrote the very same words for this session. */
async function sameRecap(env: Env, entry: { sessionId: string; authorId: PersonId; body: string }) {
  const { jobs, sessionLogs } = schema
  const body = normaliseLogBody(entry.body) ?? ''
  return db(env)
    .select()
    .from(sessionLogs)
    .where(
      and(
        eq(sessionLogs.sessionId, entry.sessionId),
        eq(sessionLogs.author, entry.authorId),
        eq(sessionLogs.body, body),
        // Not one of their own from when they played.
        eq(sessionLogs.byPlayer, 0),
        // One put right since (`rewriteRecap`) went out in other words: these are new to Discord.
        sql`NOT EXISTS (SELECT 1 FROM ${jobs} WHERE ${jobs.id} = ${`${RECAP_POST_JOB}:`} || ${sessionLogs.id}
          AND json_extract(${jobs.payload}, '$.sent') <> ${await fingerprint(body)})`
      )
    )
    .get()
}

/**
 * A recap, posted in its session's thread, in as many messages as it takes. Each
 * is its own notice, so a try after one was refused goes on from there rather
 * than starting over.
 */
export async function postRecap(env: Env, logId: number): Promise<void> {
  const log = await db(env)
    .select()
    .from(schema.sessionLogs)
    .where(eq(schema.sessionLogs.id, logId))
    .get()
  const target = log && (await loadProjectionTarget(env, log.sessionId))
  if (!target) return

  // **New messages**, never a rewrite of the correction post. The post has
  // toggles on it that everybody else is still using, and a recap is a message
  // of its own — which is also why the body keeps the newlines a note would
  // lose.
  const head = `**Recap** — ${escapeMarkdown(sessionTitle(target))}\n\n`
  const parts = inParts(escapeMarkdown(withoutLinks(log.body)), MESSAGE_MAX - head.length)
  for (const [n, part] of parts.entries()) {
    await postNoticeOnce(env, target, `recap:${log.id}:${n}`, {
      content: n === 0 ? head + part : part,
      components: [],
      allowed_mentions: { parse: [], roles: [] }
    })
  }

  // Its players hear it by DM too, when the GM or they asked for that: from a job, off
  // the interaction's three seconds.
  if (target.campaign) {
    await rearm(db(env), [
      {
        id: `${RECAP_DM_JOB}:${log.id}`,
        kind: RECAP_DM_JOB,
        payload: { logId: log.id },
        runAt: Math.floor(Date.now() / 1000)
      }
    ])
  }
}

/**
 * Text cut into pieces of at most `max` characters, between paragraphs, lines
 * or words where it can be. A cut never lands inside an escape or an emoji.
 */
export function inParts(text: string, max: number): string[] {
  const parts: string[] = []
  let rest = text
  while (rest.length > max) {
    const room = rest.slice(0, max + 1)
    // Only in the second half, so one early break doesn't leave a stub of a message.
    let at = ['\n\n', '\n', ' '].map(gap => room.lastIndexOf(gap)).find(i => i > max / 2) ?? max
    if (/[\uD800-\uDBFF]$/.test(rest.slice(0, at))) at--
    // An odd run of backslashes at the end is an escape cut from what it escapes.
    if ((/\\+$/.exec(rest.slice(0, at))?.[0].length ?? 0) % 2) at--
    parts.push(rest.slice(0, at).trimEnd())
    rest = rest.slice(at).trimStart()
  }
  return [...parts, rest]
}

/**
 * Who may write one.
 *
 * A campaign session's GM's, read off `campaign_members`. A session with no
 * campaign has nobody to write one.
 */
export async function mayRecap(
  env: Env,
  campaignId: string | null,
  _sessionId: string,
  userId: PersonId
): Promise<'yes' | 'no'> {
  if (!campaignId) return 'no'
  return (await isGm(env, campaignId, userId)) ? 'yes' : 'no'
}

/** A recap, DMed to its table's players (`dmPlayers`): once each, for each recap. */
export async function dmRecap(env: Env, logId: number): Promise<void> {
  const log = await db(env)
    .select()
    .from(schema.sessionLogs)
    .where(eq(schema.sessionLogs.id, logId))
    .get()
  if (!log) return
  const target = await loadProjectionTarget(env, log.sessionId)
  if (!target?.campaign) return
  // Escaped first, then cut, so the DM stays inside Discord's 2000 characters however much markdown it had.
  const head = `**Recap**: ${escapeMarkdown(sessionTitle(target))}\n\n`
  const room = 1990 - head.length
  const escaped = escapeMarkdown(withoutLinks(log.body))
  // A cut never ends on a lone backslash, which would escape the ellipsis.
  const body =
    escaped.length > room
      ? `${escaped.slice(0, room - 1).replace(/\\+$/, s => (s.length % 2 ? s.slice(1) : s))}…`
      : escaped
  await dmPlayers(env, {
    signedUp: true,
    campaignId: target.campaign.id,
    targetId: target.session.id,
    label: `recap-dm:${log.id}`,
    content: head + body
  })
}
