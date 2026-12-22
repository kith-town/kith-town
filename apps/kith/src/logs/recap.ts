import type { PersonId } from '../people.ts'
import type { Env } from '../env.ts'
import { isGm } from '../campaigns/roster.ts'
import { escapeMarkdown } from '../discord/markdown.ts'
import { postToSession } from '../attendance/thread.ts'
import { loadProjectionTarget, sessionTitle } from '../projection/target.ts'
import { addSessionLog } from './session-log.ts'
import { dmPlayers } from '../attendance/player-dm.ts'
import { db, schema } from '../db/index.ts'
import { rearm } from '../jobs/arm.ts'
import { eq } from 'drizzle-orm'

export const RECAP_DM_JOB = 'recap.dm'

/**
 * Writing a recap: the whole of what one is, with one caller today.
 *
 * #46 names two doors into this — the modal on the correction post, and the
 * console form — and a shared function with one caller is a smaller review than
 * the same code written inside `handleModal` and lifted out a PR later. The
 * reviewer of the second door would then have to read a move and a feature at
 * once.
 *
 * It stores first and posts second, and that order is the point. The row is the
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

  const log = await addSessionLog(env, entry)
  // An empty box is not an error and is not an empty row. A recap is appended,
  // never replaced, so there is no "clear it" to express and nothing to say.
  if (!log) return { outcome: 'nothing-written' }

  // A **new message**, never a rewrite of the correction post. The post has
  // toggles on it that everybody else is still using, and a recap is a message
  // of its own — which is also why the body keeps the newlines a note would
  // lose.
  await postToSession(env, target, {
    content: [
      `**Recap** — ${escapeMarkdown(sessionTitle(target))}`,
      '',
      escapeMarkdown(log.body)
    ].join('\n'),
    components: [],
    allowed_mentions: { parse: [], roles: [] }
  })

  // Its players hear it by DM too, when the GM asked for that: from a job, off
  // the interaction's three seconds.
  if (target.campaign?.playerDms === 1) {
    await rearm(db(env), [
      {
        id: `${RECAP_DM_JOB}:${log.id}`,
        kind: RECAP_DM_JOB,
        payload: { logId: log.id },
        runAt: Math.floor(Date.now() / 1000)
      }
    ])
  }

  return { outcome: 'written', body: log.body }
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
  const escaped = escapeMarkdown(log.body)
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
