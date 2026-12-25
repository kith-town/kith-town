import {
  and,
  countDistinct,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  notInArray,
  sql
} from 'drizzle-orm'
import type { Env } from '../env.ts'
import { SESSION_CANCELLED, SESSION_MOVED } from '../db/audit.ts'
import { refusedOn } from '../db/refused.ts'
import { daysMoved } from './days-moved.ts'
import { db, schema } from '../db/index.ts'
import { SETTING_DEFAULTS, SETTING_KEYS, settingOr } from '../db/settings.ts'
import { circleOf } from '../circles/index.ts'
import { circleZone } from './clock.ts'
import { armAssume } from '../attendance/assume.ts'
import { armDayOf, dayOfInstant, dayOfJob } from '../attendance/day-of.ts'
import { enforceEventCap } from './event-cap.ts'
import { occurrencesFrom, type Occurrence } from './recurrence.ts'
import { remainingSessions } from './roster.ts'
import { PUBLISHED } from '../projection/target.ts'

/**
 * The hourly tick: every RUNNING campaign with a cadence gets sessions out to
 * the horizon, and each new one gets its jobs armed. One with no cadence makes
 * none, but the sessions added to it by hand (`src/sessions/add.ts`) still need
 * their reminders kept and their Discord events rolled forward.
 *
 * Three rules, and all three are about what it must *not* do:
 *
 * - **It inserts and never updates.** A session whose `starts_at` has moved was
 *   moved by a person, or by phase 4's date poll. A materialiser that overwrote
 *   it would undo that every hour, which is the worst kind of bug: correct-
 *   looking, and silently reverting somebody's decision.
 * - **Idempotency is the id, not a flag.** `${campaignId}-s${number}` is derived
 *   from the cadence, so the second run of the same tick conflicts on the
 *   primary key and does nothing. There is no "already materialised" column to
 *   get out of step with reality.
 * - **HIATUS and CONCLUDED are simply not selected.** That is the whole of
 *   "HIATUS pauses materialisation, RUNNING resumes it from the anchor" — the
 *   anchor never moved, so resuming needs no memory of when it stopped.
 */
export interface MaterialisedSession {
  campaignId: string
  sessionId: string
  number: number
  startsAt: number
}

export async function materialiseHorizon(
  env: Env,
  now: Date,
  /** This campaign alone, as when it starts: its sessions are there at once, not within the hour. */
  only?: string
): Promise<MaterialisedSession[]> {
  const made: MaterialisedSession[] = []
  const settings = new Map<string, CircleSettings>()

  for (const row of await published(env, only)) {
    // One campaign's bad cadence must not stop the others' from being made.
    try {
      // Each campaign runs on its own circle's horizon and clock.
      const circleId = circleOf(row.campaign)
      // Read once a circle, so a circle's tenth campaign costs no more reads of them.
      const circle = settings.get(circleId) ?? (await circleSettings(env, circleId))
      settings.set(circleId, circle)
      made.push(...(await materialiseOne(env, row, { now, ...circle })))
      await healDayOf(env, row.campaign.id, now, circleId, circle)
      // Every one of them, not only the ones that gained a session: the
      // Discord horizon moves when a session *passes*, not only when one is made.
      await enforceEventCap(env, row.campaign.id, now)
    } catch (error) {
      console.error('materialising', row.campaign.id, error)
    }
  }

  return made
}

/** The id of the evening the cadence numbers `n`: whoever has it, that evening is made. */
export function slotId(campaignId: string, n: number | ''): string {
  return `${campaignId}-s${n}`
}

/**
 * That id, or the first of its spares no special has. A special that took the
 * number's id holds another evening once the slot has changed, and this one is
 * still owed.
 */
export function freeSlotId(campaignId: string, n: number, specials: Set<string>): string {
  let id = slotId(campaignId, n)
  while (specials.has(id)) id += 'b'
  return id
}

interface CircleSettings {
  horizon: number
  timezone: string
  dayOfHour: number
}

async function circleSettings(env: Env, circleId: string): Promise<CircleSettings> {
  const [horizon, timezone, dayOfHour] = await Promise.all([
    settingOr<number>(
      env,
      SETTING_KEYS.horizonSessions,
      SETTING_DEFAULTS['horizon.sessions'],
      circleId
    ),
    circleZone(env, circleId),
    settingOr<number>(
      env,
      SETTING_KEYS.dayOfHour,
      SETTING_DEFAULTS[SETTING_KEYS.dayOfHour],
      circleId
    )
  ])
  return { horizon, timezone, dayOfHour }
}

interface Settings extends CircleSettings {
  now: Date
}

type CampaignRow = {
  campaign: typeof schema.campaigns.$inferSelect
  defaultDurationMinutes: number | null
}

async function materialiseOne(
  env: Env,
  { campaign, defaultDurationMinutes }: CampaignRow,
  { now, horizon, timezone }: Settings
): Promise<MaterialisedSession[]> {
  // One still forming has only what its GM adds, a Session 0: the clock starts with the table.
  if (campaign.state !== 'RUNNING') return []
  // A cadence is both columns or neither. With none, its sessions are added by hand.
  if (campaign.recurrenceAnchor === null || campaign.intervalWeeks === null) return []

  const existing = await numberedSessions(env, campaign.id)
  const remaining = remainingSessions(campaign, existing)
  if (remaining === 0) return []

  const occurrences = occurrencesFrom({
    anchor: campaign.recurrenceAnchor,
    intervalWeeks: campaign.intervalWeeks,
    firstSessionNumber: campaign.firstSessionNumber,
    from: Math.floor(now.getTime() / 1000),
    count: horizon,
    timezone: campaign.timezone ?? timezone,
    durationMinutes: campaign.durationMinutes ?? defaultDurationMinutes ?? DEFAULT_DURATION_MINUTES
  })

  const held = await heldTimes(env, campaign.id, now)
  const { specials, numbers } = await usedUp(env, campaign.id)
  const made: MaterialisedSession[] = []

  for (const occurrence of occurrences) {
    // A capped campaign is materialised no further than its cap, however far the
    // horizon reaches.
    if (remaining !== null && made.length >= remaining) break
    // Its evening is spoken for already: never a second session in one night.
    if (isHeld(held, occurrence)) continue
    // Nor two with one number: whoever has it, added by hand or not, that evening is made.
    if (numbers.has(occurrence.number)) continue
    const sessionId = freeSlotId(campaign.id, occurrence.number, specials)

    const inserted = await db(env)
      .insert(schema.sessions)
      .values(regularSession(campaign, sessionId, occurrence))
      // Never `do update`. See the note at the top: an existing session was
      // moved by somebody, and this runs every hour.
      .onConflictDoNothing()
      .returning({ id: schema.sessions.id })
      .catch((error: unknown) => {
        if (refusedOn(error, 'sessions.ends_at')) return undefined
        throw error
      })
    // The next run makes the new one's.
    if (!inserted) break

    if (inserted.length === 0) continue

    await armJobs(env, sessionId, occurrence.startsAt, occurrence.endsAt, circleOf(campaign))
    made.push({
      campaignId: campaign.id,
      sessionId,
      number: occurrence.number,
      startsAt: occurrence.startsAt
    })
  }

  return made
}

/** The row of a regular evening, made ahead or called off before it was (`src/sessions/skip.ts`). */
export function regularSession(
  campaign: typeof schema.campaigns.$inferSelect,
  id: string,
  { number, startsAt, endsAt }: Occurrence
) {
  const { campaigns } = schema
  return {
    id,
    kind: 'campaign_session' as const,
    campaignId: campaign.id,
    number,
    startsAt,
    // Its regular day changed since the campaign was read: the null refuses an evening of the old one.
    endsAt: sql<number>`(SELECT CASE WHEN ${campaigns.recurrenceAnchor} = ${campaign.recurrenceAnchor}
      AND ${campaigns.intervalWeeks} = ${campaign.intervalWeeks} THEN ${endsAt} END
      FROM ${campaigns} WHERE ${campaigns.id} = ${campaign.id})`,
    // As it is now, not as it was read: a new usual place moves only the sessions already there.
    location: sql<string | null>`(SELECT CASE WHEN ${campaigns.locationType} = 'voice' THEN NULL
      ELSE coalesce(${campaigns.usualPlace}, ${PLACEHOLDER_LOCATION}) END
      FROM ${campaigns} WHERE ${campaigns.id} = ${campaign.id})`
  }
}

/**
 * Four hours, when neither the campaign nor its game says. It is a placeholder in the
 * only sense that matters — the Discord event and the calendar feeds both carry an
 * end time, and a wrong one is better than a missing one, which Discord rejects.
 */
export const DEFAULT_DURATION_MINUTES = 240

/** An EXTERNAL Discord event needs somewhere; the console is where it gets a real one. */
export const PLACEHOLDER_LOCATION = 'To be confirmed'

/** A session's place when nobody has said: its campaign's usual one, or none for a voice table, whose channel is the place. */
export function placeholderLocation(campaign: {
  locationType: 'external' | 'voice'
  usualPlace: string | null
}) {
  return campaign.locationType === 'voice' ? null : (campaign.usualPlace ?? PLACEHOLDER_LOCATION)
}

/**
 * The standing jobs for a new session. The projection goes out now; the post
 * waits for the morning of — a running campaign takes no signups ahead of time,
 * so the only thing it is asked is whether tonight still stands, on the day, in
 * its own channel (`src/attendance/day-of.ts`). It is a job and not a post made
 * here because a post is the one thing that cannot be taken back.
 *
 * No reminder ladder: the day-of post *is* the reminder, and a DM three days out
 * asking somebody to answer a post that does not exist yet would be nonsense.
 */
async function armJobs(
  env: Env,
  sessionId: string,
  startsAt: number,
  endsAt: number,
  circleId: string
): Promise<void> {
  await db(env)
    .insert(schema.jobs)
    .values({
      id: `session.project:${sessionId}`,
      kind: 'session.project',
      payload: { sessionId },
      idempotencyKey: `session.project:${sessionId}`,
      runAt: sql`(unixepoch())`
    })
    .onConflictDoNothing()

  // Armed separately because these are the jobs whose time moves when the
  // session does, so they upsert their `run_at` rather than being written once
  // and forgotten. A session materialised on its own day posts on the next
  // drain rather than being skipped for having a run_at in the past.
  await armDayOf(env, sessionId, startsAt, circleId)
  // No jeopardy check either: a day out, nobody has been asked yet, so there is
  // no tally to be short of. A roster member's `I can't make it` opens the date
  // poll from the click itself (`SessionLock.setIntent`).
  // And the register, when it is over.
  await armAssume(env, sessionId, endsAt)
}

/**
 * Every upcoming session of a campaign has its day-of job.
 *
 * The sessions materialised before the day-of reminder existed were armed with
 * a signup post and a ladder instead, and some of those posts already went up.
 * Inserts a missing job, and moves a pending one to the hour it should go out
 * at now (a circle's or a table's reminder hour changed). One that has run, or
 * is running, is left as it is: one that is `done` has posted.
 */
export async function healDayOf(
  env: Env,
  campaignId: string,
  now: Date,
  circleId: string,
  known?: CircleSettings
): Promise<void> {
  const upcoming = await db(env)
    .select({
      id: schema.sessions.id,
      startsAt: schema.sessions.startsAt,
      tableHour: schema.campaigns.dayOfHour,
      tableZone: schema.campaigns.timezone
    })
    .from(schema.sessions)
    .innerJoin(schema.campaigns, eq(schema.campaigns.id, schema.sessions.campaignId))
    .where(
      and(
        eq(schema.sessions.campaignId, campaignId),
        // Not started yet: a reminder for an evening already under way is noise.
        gt(schema.sessions.startsAt, Math.floor(now.getTime() / 1000)),
        notInArray(schema.sessions.state, ['CANCELLED', 'PLAYED'])
      )
    )
    .all()
  if (upcoming.length === 0) return

  const { timezone, dayOfHour } = known ?? (await circleSettings(env, circleId))
  const jobs = upcoming.map(row =>
    dayOfJob(
      row.id,
      dayOfInstant(row.startsAt, row.tableZone ?? timezone, row.tableHour ?? dayOfHour)
    )
  )
  // Ten at a time: D1 binds a hundred values a statement, and a row is seven.
  for (let from = 0; from < jobs.length; from += 10) {
    await db(env)
      .insert(schema.jobs)
      .values(jobs.slice(from, from + 10).map(job => ({ ...job, idempotencyKey: job.id })))
      // A reminder that has not gone out yet follows the hour it should go out
      // at, so changing the reminder hour moves every pending one within the
      // hour. One that has run, or is running, is left exactly as it is: moving
      // it back to pending would post it twice.
      .onConflictDoUpdate({
        target: schema.jobs.id,
        set: { runAt: sql`excluded.run_at` },
        setWhere: sql`${schema.jobs.state} = 'pending' AND ${schema.jobs.runAt} <> excluded.run_at`
      })
  }
}

/** A time that is spoken for, by a regular session or by a special. */
interface Held {
  startsAt: number
  endsAt: number
  regular: boolean
  /** How near it another start is the same evening, where that isn't `SAME_EVENING_SECONDS`. */
  near?: number
}

/**
 * How near a regular session another start is the same evening, so a slot moved from 14:00 to
 * 19:00 doesn't make a second session on a day that has its own.
 */
const SAME_EVENING_SECONDS = 8 * 60 * 60
export const HALF_WEEK_SECONDS = 3.5 * 86_400

/**
 * The times a campaign's sessions hold against the regular evenings still to be
 * made. A numbered one, or a special that took a regular evening's id, is that
 * evening: called off, the evening stays off. Any other special only keeps out
 * an evening it would run into, and only while it stands there. A regular one
 * moved also holds the time it was made for, or the evening the table just left would come back;
 * a time it only passed through on the way is free again.
 *
 * Since a new regular day took the sessions along, one that stayed behind holds its week
 * of the new one instead of its evening of the old.
 */
export async function heldTimes(env: Env, campaignId: string, now: Date): Promise<Held[]> {
  const { sessions, auditLog } = schema
  const rows = await db(env)
    .select({
      id: sessions.id,
      number: sessions.number,
      state: sessions.state,
      startsAt: sessions.startsAt,
      endsAt: sessions.endsAt
    })
    .from(sessions)
    .where(eq(sessions.campaignId, campaignId))
    .all()
  const moves = await db(env)
    .select({
      sessionId: sessions.id,
      action: auditLog.action,
      detail: auditLog.detail,
      row: sql<number>`${auditLog}.rowid`
    })
    .from(sessions)
    .innerJoin(
      auditLog,
      and(
        eq(auditLog.targetType, 'session'),
        eq(auditLog.targetId, sessions.id),
        inArray(auditLog.action, [SESSION_MOVED, SESSION_CANCELLED])
      )
    )
    .where(eq(sessions.campaignId, campaignId))
    // Newest first, so the first move made is the last one kept below.
    .orderBy(desc(auditLog.createdAt), desc(sql`${auditLog}.rowid`))
    .all()
  const { last, kept } = await daysMoved(env, campaignId)
  const since = moves.filter(({ row }) => row > last)
  const firstDays = (some: typeof moves) =>
    new Map(
      some
        .filter(({ action }) => action === SESSION_MOVED)
        .map(({ sessionId, detail }) => [
          sessionId,
          (detail as { before?: { startsAt?: number } } | null)?.before?.startsAt
        ])
    )
  const madeFor = firstDays(since)
  const everMadeFor = firstDays(moves)
  const calledOff = new Set(
    since.filter(({ action }) => action === SESSION_CANCELLED).map(({ sessionId }) => sessionId)
  )
  return rows
    .flatMap(row => {
      const regular = row.number !== null || row.id.startsWith(slotId(campaignId, ''))
      const length = row.endsAt - row.startsAt
      // A special in an evening's place has no number to keep: while it stands, that week is its own on any day.
      if (regular && row.number === null) {
        const startsAt = everMadeFor.get(row.id) ?? row.startsAt
        const near = row.state === 'CANCELLED' ? SAME_EVENING_SECONDS : HALF_WEEK_SECONDS
        const week = { startsAt, endsAt: startsAt + length, regular, near }
        return [week, { startsAt: row.startsAt, endsAt: row.endsAt, regular }]
      }
      if (row.state === 'CANCELLED' && !regular) return []
      const made = row.number !== null && row.id.startsWith(slotId(campaignId, ''))
      // Its week of the new day, over one picked by hand before that.
      const first = (made ? kept.get(row.number as number) : undefined) ?? madeFor.get(row.id)
      const gone = row.state === 'CANCELLED' && last > 0 && !calledOff.has(row.id)
      const times = [...(gone ? [] : [row.startsAt]), ...(regular && first ? [first] : [])]
      return times.map(startsAt => ({
        startsAt,
        endsAt: startsAt + length,
        regular
      }))
    })
    .filter(
      ({ startsAt, endsAt, near = SAME_EVENING_SECONDS }: Held) =>
        Math.max(startsAt + near, endsAt) >= now.getTime() / 1000
    )
}

export function isHeld(held: Held[], evening: { startsAt: number; endsAt: number }): boolean {
  return held.some(({ startsAt, endsAt, regular, near = SAME_EVENING_SECONDS }) =>
    regular
      ? Math.abs(startsAt - evening.startsAt) < near
      : startsAt < evening.endsAt && evening.startsAt < endsAt
  )
}

/** What its sessions have used up: the ids its specials have, and the numbers of the rest. */
export async function usedUp(env: Env, campaignId: string) {
  const rows = await db(env)
    .select({ id: schema.sessions.id, number: schema.sessions.number })
    .from(schema.sessions)
    .where(eq(schema.sessions.campaignId, campaignId))
    .all()
  return {
    specials: new Set(rows.filter(row => row.number === null).map(row => row.id)),
    numbers: new Set(rows.map(row => row.number))
  }
}

/**
 * How many numbered sessions a campaign has, which is what its maximum counts:
 * a Session 0 or a special added beside the regular ones takes none of them,
 * and one called off and added again counts once.
 */
export function numberedSessions(env: Env, campaignId: string): Promise<number> {
  return db(env)
    .select({ n: countDistinct(schema.sessions.number) })
    .from(schema.sessions)
    .where(eq(schema.sessions.campaignId, campaignId))
    .get()
    .then(row => row?.n ?? 0)
}

/** Those whose sessions go out (`isProjectable`), with a cadence or without. */
function published(env: Env, only?: string): Promise<CampaignRow[]> {
  return db(env)
    .select({
      campaign: schema.campaigns,
      defaultDurationMinutes: schema.games.defaultDurationMinutes
    })
    .from(schema.campaigns)
    .leftJoin(schema.games, eq(schema.campaigns.gameId, schema.games.id))
    .where(
      and(
        inArray(schema.campaigns.state, PUBLISHED),
        isNull(schema.campaigns.offAt),
        only === undefined ? undefined : eq(schema.campaigns.id, only)
      )
    )
    .all()
}
