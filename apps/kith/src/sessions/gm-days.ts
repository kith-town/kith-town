import { and, eq, gt, isNull, lt, ne, notInArray, sql } from 'drizzle-orm'
import { targetZone } from '../campaigns/clock.ts'
import { RESCHEDULE_CHOSEN } from '../db/audit.ts'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import type { ParsedDate } from '../polls/parse-dates.ts'
import { openRescheduleFor, proposalsFor, RESCHEDULE_JOB } from '../polls/reschedule.ts'
import { type ProjectionTarget, sessionTitle } from '../projection/target.ts'

/** Another session of theirs, for a day they may not have free. */
export interface Busy {
  name: string
  startsAt: number
  endsAt: number
  /** Whether they run it. */
  runs: boolean
}

/** How far ahead their other sessions are looked up: past any day a poll is likely to ask about. */
const BUSY_DAYS = 90

/**
 * The days Kith.town would ask the table about, to change before anybody is
 * asked, and the evenings whoever picks has something else on.
 */
export async function daysToOffer(
  env: Env,
  target: ProjectionTarget,
  person: PersonId,
  now: Date
): Promise<{
  suggested: { startsAt: number; endsAt: number }[]
  /** How long the session runs. */
  minutes: number
  busy: Busy[]
}> {
  const { session } = target
  const { campaigns, campaignMembers, sessions } = schema
  const seconds = Math.floor(now.getTime() / 1000)
  const theirs = await db(env)
    .select({ session: sessions, campaign: campaigns, role: campaignMembers.role })
    .from(sessions)
    .innerJoin(campaigns, eq(sessions.campaignId, campaigns.id))
    .innerJoin(campaignMembers, eq(campaignMembers.campaignId, campaigns.id))
    .where(
      and(
        eq(campaignMembers.userId, person),
        eq(campaignMembers.ghost, 0),
        ne(sessions.id, session.id),
        // On a break, or switched off: nothing is on.
        notInArray(campaigns.state, ['CONCLUDED', 'HIATUS']),
        isNull(campaigns.offAt),
        notInArray(sessions.state, ['CANCELLED', 'PLAYED']),
        gt(sessions.endsAt, seconds),
        lt(sessions.startsAt, seconds + BUSY_DAYS * 86_400)
      )
    )
    .orderBy(sessions.startsAt)
    .all()
  return {
    minutes: Math.round((session.endsAt - session.startsAt) / 60),
    suggested: proposalsFor(session, { timezone: await targetZone(env, target), now }).map(
      ({ startsAt, endsAt }) => ({ startsAt, endsAt })
    ),
    busy: theirs.map(({ session: other, campaign, role }) => ({
      name:
        campaign.id === session.campaignId
          ? sessionTitle({ session: other, campaign })
          : campaign.name,
      startsAt: other.startsAt,
      endsAt: other.endsAt,
      runs: role === 'gm'
    }))
  }
}

/** How long the poll has to open before the drain opens it instead. */
const OPENING_SECONDS = 60

/**
 * Asks the table about the days its GM picked, there and then.
 *
 * It holds the job that opens a poll of the bot's own days, as the drain would:
 * "Play without them" waits for it (`opening`), and a press that dies halfway is
 * finished by the drain, about the same days. Let go of, the job finds the poll
 * open and tells the campaign's channel why.
 */
export async function askAbout(
  env: Env,
  {
    sessionId,
    startsAt,
    days,
    actorId,
    by
  }: {
    sessionId: string
    startsAt: number
    days: ParsedDate[]
    actorId: PersonId
    /** Whose "out" it is about. */
    by: PersonId | undefined
  }
): Promise<
  { outcome: 'asking'; days: number } | { outcome: 'poll-open' | 'nothing-to-decide' | 'busy' }
> {
  const { auditLog, jobs } = schema
  const d = db(env)
  const now = Math.floor(Date.now() / 1000)
  const id = `${RESCHEDULE_JOB}:${sessionId}`
  const holding = {
    state: 'claimed' as const,
    claimedUntil: now + OPENING_SECONDS,
    payload: { sessionId, by, days },
    runAt: now,
    attempts: 0,
    lastError: null
  }
  const held = await d
    .insert(jobs)
    .values({ id, kind: RESCHEDULE_JOB, idempotencyKey: id, ...holding })
    .onConflictDoUpdate({
      target: jobs.id,
      set: holding,
      setWhere: sql`${jobs.state} <> 'claimed' OR ${jobs.claimedUntil} <= ${now}`
    })
    .returning({ id: jobs.id })
  if (held.length === 0) return { outcome: 'busy' }
  // Before the poll: whoever chose this may settle it (`wasAsked`).
  const chosen = crypto.randomUUID()
  await d.insert(auditLog).values({
    id: chosen,
    actorUserId: actorId,
    action: RESCHEDULE_CHOSEN,
    targetType: 'session',
    targetId: sessionId,
    detail: { startsAt, days: days.map(day => day.startsAt) }
  })
  const opened = await openRescheduleFor(env, sessionId, { by, now: new Date(), dates: days })
  await d.batch([
    d
      .update(jobs)
      .set({
        state: opened.ok || opened.reason === 'already-open' ? 'pending' : 'cancelled',
        claimedUntil: null,
        // Without the days: this poll closed, the next one asked for is about its own.
        payload: { sessionId, by }
      })
      .where(
        and(eq(jobs.id, id), eq(jobs.state, 'claimed'), eq(jobs.claimedUntil, holding.claimedUntil))
      ),
    // No poll of theirs came of it, so the next one isn't theirs to settle.
    ...(opened.ok ? [] : [d.delete(auditLog).where(eq(auditLog.id, chosen))])
  ])
  if (opened.ok) return { outcome: 'asking', days: days.length }
  if (opened.reason === 'already-open') return { outcome: 'poll-open' }
  return { outcome: opened.reason === 'no-veto' ? 'nothing-to-decide' : 'busy' }
}
