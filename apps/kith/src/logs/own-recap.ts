import { and, eq, or, isNotNull, gte, sql } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { hasPlace } from '../campaigns/claims.ts'
import { normaliseLogBody } from './session-log.ts'

/**
 * A player's own recap of a session, under the GM's (Jrvs, 2026-12-25): one each, on the campaign's
 * page alone. It is not posted in Discord, DMed, or taken for the GM's, who is still asked for one.
 */
export type OwnRecap =
  { outcome: 'written'; body: string } | { outcome: 'nothing-written' | 'not-yours' | 'already' }

/**
 * The played sessions of a campaign that somebody plays in and wasn't marked away from. With nothing
 * marked, they were at those since they joined.
 */
export async function playedBy(
  env: Env,
  campaignId: string,
  person: PersonId,
  sessionId?: string
): Promise<Set<string>> {
  const { attendance, campaignMembers, sessions, signups } = schema
  const d = db(env)
  const [seat, signup] = await Promise.all([
    d
      .select({
        role: campaignMembers.role,
        ghost: campaignMembers.ghost,
        joinedAt: campaignMembers.joinedAt
      })
      .from(campaignMembers)
      .where(and(eq(campaignMembers.campaignId, campaignId), eq(campaignMembers.userId, person)))
      .get(),
    // A Session 0 is played by those signed up to a campaign still forming.
    d
      .select({
        state: schema.campaigns.state,
        since: signups.createdAt
      })
      .from(signups)
      .innerJoin(schema.campaigns, eq(schema.campaigns.id, signups.targetId))
      .where(and(eq(signups.targetId, campaignId), eq(signups.userId, person), hasPlace()))
      .get()
  ])
  if (seat ? seat.role !== 'player' || seat.ghost !== 0 : signup?.state !== 'FORMING')
    return new Set()
  // Signed up before they had a seat, they were in it from then.
  const since = Math.min(seat?.joinedAt ?? Infinity, signup?.since ?? Infinity)
  const rows = await d
    .select({ id: sessions.id })
    .from(sessions)
    .leftJoin(attendance, and(eq(attendance.sessionId, sessions.id), eq(attendance.userId, person)))
    .where(
      and(
        eq(sessions.campaignId, campaignId),
        eq(sessions.state, 'PLAYED'),
        sql`coalesce(${attendance.attended}, 1) != 0`,
        or(isNotNull(attendance.attended), gte(sessions.endsAt, since)),
        sessionId === undefined ? undefined : eq(sessions.id, sessionId)
      )
    )
    .all()
  return new Set(rows.map(row => row.id))
}

export async function writeOwnRecap(
  env: Env,
  entry: { sessionId: string; authorId: PersonId; body: string }
): Promise<OwnRecap> {
  const { sessionLogs, sessions } = schema
  const d = db(env)
  const session = await d
    .select({ campaignId: sessions.campaignId })
    .from(sessions)
    .where(eq(sessions.id, entry.sessionId))
    .get()
  if (!session?.campaignId) return { outcome: 'not-yours' }
  const played = await playedBy(env, session.campaignId, entry.authorId, entry.sessionId)
  if (!played.has(entry.sessionId)) return { outcome: 'not-yours' }
  const body = normaliseLogBody(entry.body)
  if (!body) return { outcome: 'nothing-written' }
  // One statement, so two sent at once leave one.
  const [log] = await d
    .insert(sessionLogs)
    .select(
      sql`SELECT NULL, ${entry.sessionId}, ${entry.authorId}, ${body}, 1, unixepoch()
        WHERE NOT EXISTS (
          SELECT 1 FROM session_logs
          WHERE session_id = ${entry.sessionId} AND author = ${entry.authorId}
        )`
    )
    .returning()
  if (log) return { outcome: 'written', body }
  const theirs = await d
    .select({ body: sessionLogs.body })
    .from(sessionLogs)
    .where(and(eq(sessionLogs.sessionId, entry.sessionId), eq(sessionLogs.author, entry.authorId)))
    .all()
  // A click whose answer was lost, pressed again.
  return theirs.some(log => log.body === body)
    ? { outcome: 'written', body }
    : { outcome: 'already' }
}
