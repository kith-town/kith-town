import { and, eq, sql, type SQL } from 'drizzle-orm'
import { SESSION_NO_RECAP } from '../db/audit.ts'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import { fingerprint } from '../projection/fingerprint.ts'
import type { PersonId } from '../people.ts'
import { publicationId } from '../projection/publications.ts'
import { isPlayingIn } from '../hub/membership.ts'
import { mayRecap, RECAP_POST_JOB, type RecapOutcome } from './recap.ts'

/** Its GM said there won't be a recap of it: the Inbox stops asking for one. */
export function recapWaived(): SQL {
  const { auditLog, sessions } = schema
  return sql`EXISTS (SELECT 1 FROM ${auditLog} WHERE ${auditLog.targetType} = 'session'
    AND ${auditLog.targetId} = ${sessions.id} AND ${auditLog.action} = ${SESSION_NO_RECAP})`
}

/** No recap for this one. One can still be written later, from its page. */
export async function waiveRecap(env: Env, sessionId: string, actor: PersonId): Promise<boolean> {
  const { sessions, auditLog } = schema
  const session = await playedOf(env, sessionId, actor)
  if (!session) return false
  await db(
    env
  ).run(sql`INSERT INTO ${auditLog} (id, actor_user_id, action, target_type, target_id, detail)
    SELECT ${crypto.randomUUID()}, ${actor}, ${SESSION_NO_RECAP}, 'session', ${sessions.id}, '{}'
    FROM ${sessions} WHERE ${sessions.id} = ${sessionId} AND NOT ${recapWaived()}`)
  return true
}

/**
 * Its own author's words, put right where the site shows them. What was posted
 * in Discord stays as it was: a bot's post there is never rewritten. Refused while
 * only some of it has gone up there, or the rest would be cut from other words.
 */
export async function rewriteRecap(
  env: Env,
  entry: { sessionId: string; logId: number; author: PersonId; body: string | null }
): Promise<RecapOutcome | { outcome: 'going-out' }> {
  if (
    !(await playedOf(env, entry.sessionId, entry.author)) &&
    !(await ownOf(env, entry.sessionId, entry.author))
  )
    return { outcome: 'not-yours' }
  if (!entry.body) return { outcome: 'nothing-written' }
  const { jobs, publications, sessionLogs } = schema
  const theirOwn = and(
    eq(sessionLogs.id, entry.logId),
    eq(sessionLogs.sessionId, entry.sessionId),
    eq(sessionLogs.author, entry.author)
  )
  const firstPart = publicationId({
    surface: 'discord',
    kind: 'message',
    targetId: entry.sessionId,
    label: `recap:${entry.logId}:0`
  })
  const posted = sql`EXISTS (SELECT 1 FROM ${publications} WHERE ${publications.id} = ${firstPart})`
  const goingOut = sql`EXISTS (SELECT 1 FROM ${jobs} WHERE ${jobs.id} = ${`${RECAP_POST_JOB}:${entry.logId}`}
    AND (${jobs.state} = 'claimed' OR (${jobs.state} = 'pending'
      AND ${posted})))`
  const database = db(env)
  const was = await database
    .select({ body: sessionLogs.body })
    .from(sessionLogs)
    .where(theirOwn)
    .get()
  if (!was) return { outcome: 'not-yours' }
  const sent = await fingerprint(was.body)
  const [, [row]] = await database.batch([
    // What Discord was sent, by its hash and kept once: `sameRecap` goes by it. Not up
    // yet, the new words go.
    database
      .update(jobs)
      .set({ payload: sql`json_set(${jobs.payload}, '$.sent', ${sent})` })
      .where(
        and(
          eq(jobs.id, `${RECAP_POST_JOB}:${entry.logId}`),
          posted,
          sql`json_extract(${jobs.payload}, '$.sent') IS NULL`,
          sql`EXISTS (SELECT 1 FROM ${sessionLogs}
            WHERE ${sessionLogs.id} = ${entry.logId} AND ${sessionLogs.body} = ${was.body})`,
          sql`NOT ${goingOut}`
        )
      ),
    database
      .update(sessionLogs)
      .set({ body: entry.body })
      .where(and(theirOwn, sql`NOT ${goingOut}`))
      .returning({ body: sessionLogs.body })
  ])
  if (row) return { outcome: 'written', body: row.body }
  return { outcome: 'going-out' }
}

/** A session that was played, of a campaign they GM. */
async function playedOf(env: Env, sessionId: string, person: PersonId) {
  const { sessions } = schema
  const session = await db(env)
    .select({ campaignId: sessions.campaignId, state: sessions.state })
    .from(sessions)
    .where(eq(sessions.id, sessionId))
    .get()
  if (session?.state !== 'PLAYED') return undefined
  return (await mayRecap(env, session.campaignId, sessionId, person)) === 'yes'
    ? session
    : undefined
}

/** Whether they play in the session's campaign, and so may put right what they wrote about it. */
async function ownOf(env: Env, sessionId: string, person: PersonId): Promise<boolean> {
  const { sessions } = schema
  const session = await db(env)
    .select({ campaignId: sessions.campaignId })
    .from(sessions)
    .where(eq(sessions.id, sessionId))
    .get()
  // Marked away since, they still wrote it.
  return Boolean(
    session?.campaignId && (await isPlayingIn(env, 'campaign', session.campaignId, person))
  )
}
