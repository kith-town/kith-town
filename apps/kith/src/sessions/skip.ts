import { and, asc, eq, gt, notInArray } from 'drizzle-orm'
import { campaignZone } from '../campaigns/clock.ts'
import { daysAfter, isDay } from '../campaigns/days.ts'
import {
  freeSlotId,
  heldTimes,
  isHeld,
  numberedSessions,
  regularSession,
  usedUp
} from '../campaigns/materialise.ts'
import { occurrencesFrom, type Occurrence } from '../campaigns/recurrence.ts'
import { remainingSessions } from '../campaigns/roster.ts'
import { dayOf } from '../console/agenda.ts'
import { SESSION_CANCELLED } from '../db/audit.ts'
import { db, schema } from '../db/index.ts'
import { refusedOn } from '../db/refused.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { campaignTarget, sessionName } from '../projection/target.ts'
import { usualMinutes } from './add.ts'
import { cancelSession } from './lifecycle.ts'

/**
 * A range of dates a campaign doesn't play: holidays, a month away. Every session planned on them
 * is called off as its GM would one by one (`cancelSession`), and each regular evening too far out
 * to be made yet is made called off, which is what keeps the clock from making it
 * (`heldTimes`). So nothing remembers the range itself, and any one of them can go back on.
 */
export interface DateRange {
  /** Both YYYY-MM-DD in the campaign's own zone, and both skipped. */
  from: string
  until: string
}

export interface Skipped {
  /** Null for a regular evening not made yet. */
  sessionId: string | null
  /** "Session 5". */
  name: string
  startsAt: number
}

export const SKIP_REFUSED = {
  'not-running': 'A campaign that is on a break or has ended has no dates to skip.',
  forming: 'It has no regular sessions yet. Call off a Session 0 on its own.',
  invalid: 'That isn’t a date.',
  backwards: 'The last date is before the first.',
  past: 'Those dates have already gone by.',
  'too-far': 'That’s more than a year away.',
  changed: 'Its regular time has just changed. Look again at what falls on those dates.'
} as const
export type SkipRefusal = keyof typeof SKIP_REFUSED

type CampaignRow = typeof schema.campaigns.$inferSelect

/** What is on in that range, or why it can't be skipped: the question before `skipDates`. */
export async function sessionsIn(
  env: Env,
  campaign: CampaignRow,
  range: DateRange,
  now = new Date()
): Promise<Skipped[] | SkipRefusal> {
  const zone = await campaignZone(env, campaign)
  const refused = refusal(campaign, range, zone, now)
  if (refused) return refused
  const evenings = await notMade(env, campaign, range, zone, now)
  return [
    ...(await planned(env, campaign, range, zone, now)),
    ...evenings.map(({ number, startsAt }) => ({
      sessionId: null,
      name: `Session ${number}`,
      startsAt
    }))
  ].sort((a, b) => a.startsAt - b.startsAt)
}

/** Calls all of that off. Answers what it called off. */
export async function skipDates(
  env: Env,
  campaign: CampaignRow,
  range: DateRange,
  actor: PersonId,
  now = new Date()
): Promise<Skipped[] | SkipRefusal> {
  const zone = await campaignZone(env, campaign)
  const refused = refusal(campaign, range, zone, now)
  if (refused) return refused
  const d = db(env)
  const evenings = await notMade(env, campaign, range, zone, now)
  const { specials } = await usedUp(env, campaign.id)
  // These first: one the clock makes meanwhile is among those planned, below.
  const made = evenings.map(evening => ({
    evening,
    id: freeSlotId(campaign.id, evening.number, specials)
  }))
  const rows = made.flatMap(({ evening, id }) => [
    d
      .insert(schema.sessions)
      .values({ ...regularSession(campaign, id, evening), state: 'CANCELLED' as const })
      .onConflictDoNothing(),
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: actor,
      action: SESSION_CANCELLED,
      targetType: 'session',
      targetId: id,
      detail: { before: 'SCHEDULED', after: 'CANCELLED' }
    })
  ])
  const [first, ...rest] = rows
  if (first) {
    try {
      await d.batch([first, ...rest])
    } catch (error) {
      if (refusedOn(error, 'sessions.ends_at')) return 'changed'
      throw error
    }
  }
  const off: Skipped[] = made.map(({ evening, id }) => ({
    sessionId: id,
    name: `Session ${evening.number}`,
    startsAt: evening.startsAt
  }))
  for (const session of await planned(env, campaign, range, zone, now)) {
    const outcome = await cancelSession(env, session.sessionId, actor, { noticeLater: true })
    if (outcome === 'cancelled') off.push(session)
  }
  const once = new Map(off.map(session => [session.sessionId, session]))
  return [...once.values()].sort((a, b) => a.startsAt - b.startsAt)
}

function refusal(
  campaign: CampaignRow,
  { from, until }: DateRange,
  zone: string,
  now: Date
): SkipRefusal | undefined {
  if (campaign.state === 'FORMING') return 'forming'
  if (campaign.state !== 'RUNNING') return 'not-running'
  if (!isDay(from) || !isDay(until)) return 'invalid'
  if (until < from) return 'backwards'
  const today = dayOf(Math.floor(now.getTime() / 1000), zone)
  if (until < today) return 'past'
  if (until > daysAfter(today, 365)) return 'too-far'
  return undefined
}

/** The sessions planned on those dates and still to come. */
async function planned(
  env: Env,
  campaign: CampaignRow,
  { from, until }: DateRange,
  zone: string,
  now: Date
) {
  const { sessions } = schema
  const rows = await db(env)
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.campaignId, campaign.id),
        gt(sessions.startsAt, Math.floor(now.getTime() / 1000)),
        notInArray(sessions.state, ['CANCELLED', 'PLAYED'])
      )
    )
    .orderBy(asc(sessions.startsAt))
    .all()
  return rows
    .filter(({ startsAt }) => within(dayOf(startsAt, zone), from, until))
    .map(session => ({
      sessionId: session.id,
      name: sessionName(campaignTarget(session, campaign)),
      startsAt: session.startsAt
    }))
}

const within = (day: string, from: string, until: string) => from <= day && day <= until

/** The regular evenings on those dates the clock would still make, by its own rules (`materialiseOne`). */
async function notMade(
  env: Env,
  campaign: CampaignRow,
  { from, until }: DateRange,
  zone: string,
  now: Date
): Promise<Occurrence[]> {
  const { recurrenceAnchor: anchor, intervalWeeks, firstSessionNumber } = campaign
  if (anchor === null || intervalWeeks === null) return []
  const remaining = remainingSessions(campaign, await numberedSessions(env, campaign.id))
  const held = await heldTimes(env, campaign.id, now)
  const { numbers } = await usedUp(env, campaign.id)
  const ahead = occurrencesFrom({
    anchor,
    intervalWeeks,
    firstSessionNumber,
    from: Math.floor(now.getTime() / 1000),
    // A year of them and one over, which is as far as a range goes.
    count: Math.ceil(53 / intervalWeeks) + 1,
    timezone: zone,
    durationMinutes: await usualMinutes(env, campaign)
  })
  return (
    ahead
      .filter(evening => !isHeld(held, evening) && !numbers.has(evening.number))
      // The evenings before the range take their share of a campaign with an end in sight.
      .slice(0, remaining ?? undefined)
      .filter(({ startsAt }) => within(dayOf(startsAt, zone), from, until))
  )
}
