import { eq, sql } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import type { PersonId } from '../people.ts'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { refusedOn } from '../db/refused.ts'
import { mintId } from '../db/ids.ts'
import { circleOf } from '../circles/index.ts'
import { isProjectable } from '../projection/target.ts'
import { rearmStatement } from '../jobs/arm.ts'
import { assumeJob } from '../attendance/assume.ts'
import { dayOfClock, dayOfJob } from '../attendance/day-of.ts'
import {
  DEFAULT_DURATION_MINUTES,
  placeholderLocation,
  freeSlotId,
  usedUp
} from '../campaigns/materialise.ts'
import { occurrencesFrom } from '../campaigns/recurrence.ts'
import { campaignZone } from '../campaigns/clock.ts'
import { enforceEventCap } from '../campaigns/event-cap.ts'

/**
 * A session added by hand: a Session 0, a special, or the next evening of a
 * table that meets when it can. It is a campaign session like any the cadence
 * makes, so its reminder, attendance, calendar entries and recap are the same
 * machinery; only who decided its date differs.
 *
 * - **Named** ("Session 0"): it goes by its name and takes no number, so the
 *   cadence's count and the table's maximum never notice it.
 * - **Unnamed**, at a table with no cadence: it is the table's next number.
 *   With a cadence the numbers belong to the anchor's arithmetic
 *   (`src/campaigns/recurrence.ts`), so there it has to be named. A table still
 *   getting ready starts with its first number (`src/campaigns/begin.ts`), so a
 *   Session 0 there, or each of several, goes by its name.
 *
 * Its id is minted, unless it is added in one of the cadence's own evenings
 * not made yet: then it takes that evening's id, so it is that evening
 * wherever it moves, and called off it stays off. A table still forming has no
 * regular evenings yet, so there it is only ever itself.
 */
export const ADDED_TITLE_MAX = 60
export const YEAR_SECONDS = 365 * 86_400

export interface NewSession extends Place {
  startsAt: number
  durationMinutes?: number | undefined
  title?: string | undefined
}

/** Where a session meets: somewhere in words, a voice channel, or neither for its campaign's usual place. */
export interface Place {
  /** Somewhere else than the campaign's usual place, in words. */
  location?: string | undefined
  /** A voice channel of its own; the caller has checked it is one of the server's. */
  voiceChannel?: { id: string; name: string; joinable: boolean } | undefined
}

export type AddOutcome =
  | { ok: true; sessionId: string }
  | { ok: false; why: 'not-running' | 'past' | 'too-far' | 'needs-name' | 'taken' }

export async function addSession(
  env: Env,
  campaign: typeof schema.campaigns.$inferSelect,
  input: NewSession,
  /** Null once whoever asked for it is gone. */
  actor: PersonId | null,
  now = new Date(),
  /** Written with it, or not at all. */
  along: (sessionId: string) => BatchItem<'sqlite'>[] = () => []
): Promise<AddOutcome> {
  // A paused or finished table's sessions are neither published nor reminded.
  if (!isProjectable({ campaign })) return { ok: false, why: 'not-running' }
  const { startsAt } = input
  const nowUnix = Math.floor(now.getTime() / 1000)
  if (startsAt <= nowUnix) return { ok: false, why: 'past' }
  // The plan looks a year ahead: further out, it would be made and never shown.
  if (startsAt > nowUnix + YEAR_SECONDS) return { ok: false, why: 'too-far' }

  const title = input.title?.replace(/\s+/g, ' ').trim() || null
  const hasCadence = campaign.recurrenceAnchor !== null && campaign.intervalWeeks !== null
  if (!title && hasCadence) return { ok: false, why: 'needs-name' }

  const d = db(env)
  const circleId = circleOf(campaign)
  const sessionId = (await openSlot(env, campaign, startsAt)) ?? mintId()
  const endsAt = startsAt + (input.durationMinutes ?? (await usualMinutes(env, campaign))) * 60
  const place = placeFor(campaign, input)

  // One batch: a session without its jobs is one nobody is ever told about.
  const dayOf = (await dayOfClock(env, campaign))(startsAt)
  const batch = d.batch([
    d.insert(schema.sessions).values({
      id: sessionId,
      kind: 'campaign_session',
      campaignId: campaign.id,
      number: title ? null : nextNumber(campaign),
      title,
      startsAt,
      endsAt: unlessTaken(campaign.id, startsAt, endsAt),
      ...place
    }),
    rearmStatement(d, [
      {
        id: `session.project:${sessionId}`,
        kind: 'session.project',
        payload: { sessionId },
        runAt: nowUnix
      },
      dayOfJob(sessionId, dayOf),
      assumeJob(sessionId, endsAt)
    ]),
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: actor,
      action: 'session.add',
      targetType: 'session',
      targetId: sessionId,
      detail: {
        after: { campaignId: campaign.id, title, startsAt, endsAt, location: place.location }
      }
    }),
    ...along(sessionId)
  ])

  try {
    await batch
  } catch (error) {
    if (isTaken(error)) return { ok: false, why: 'taken' }
    throw error
  }

  // It may be one of the next two now, which puts another out of Discord's
  // horizon. The hourly tick does this again, so a failure here only waits.
  await enforceEventCap(env, campaign.id, now).catch((error: unknown) =>
    console.error('event cap after adding a session', campaign.id, error)
  )
  return { ok: true, sessionId }
}

/** What a session's row says of its place, once its GM has said. */
export function placeFor(
  campaign: typeof schema.campaigns.$inferSelect,
  { location, voiceChannel }: Place
) {
  const typed = location?.trim()
  return {
    // The channel's name is the location too, so everywhere that names a place names it.
    location: voiceChannel?.name ?? (typed || placeholderLocation(campaign)),
    // Said here, it stays its own wherever the campaign plays later. Discord takes no event in a channel the bot can't join: then the event is an outside one that names it.
    locationType: voiceChannel?.joinable
      ? ('voice' as const)
      : voiceChannel || typed
        ? ('external' as const)
        : null,
    discordVoiceChannelId: voiceChannel?.joinable ? voiceChannel.id : null
  }
}

/** The id of the regular evening that starts then, if there is one and nothing has it yet. */
async function openSlot(
  env: Env,
  campaign: typeof schema.campaigns.$inferSelect,
  startsAt: number
): Promise<string | undefined> {
  if (campaign.state === 'FORMING') return undefined
  if (campaign.recurrenceAnchor === null || campaign.intervalWeeks === null) return undefined
  const [evening] = occurrencesFrom({
    anchor: campaign.recurrenceAnchor,
    intervalWeeks: campaign.intervalWeeks,
    firstSessionNumber: campaign.firstSessionNumber,
    from: startsAt,
    count: 1,
    timezone: await campaignZone(env, campaign),
    durationMinutes: 0
  })
  if (evening?.startsAt !== startsAt) return undefined
  const { specials, numbers } = await usedUp(env, campaign.id)
  return numbers.has(evening.number) ? undefined : freeSlotId(campaign.id, evening.number, specials)
}

/** One past the highest number still standing, or the table's first. A session called off gives its number back. */
export function nextNumber(campaign: { id: string; firstSessionNumber: number }) {
  const { sessions } = schema
  return sql<number>`(SELECT coalesce(max(${sessions.number}) + 1, ${campaign.firstSessionNumber}) FROM ${sessions} WHERE ${sessions.campaignId} = ${campaign.id} AND ${sessions.state} <> 'CANCELLED')`
}

/**
 * `endsAt`, or null when the table has a session standing at that time: one
 * table can't sit down twice at once. The column refuses a null, which takes
 * the whole batch back, so two adds at once (a click sent twice) make one
 * session where a read beforehand would let both through.
 */
export function unlessTaken(
  campaignId: string,
  startsAt: number,
  endsAt: number,
  /** One that is being moved: it is in nobody's way but its own. */
  except = ''
) {
  const { sessions } = schema
  return sql<number>`CASE WHEN EXISTS (SELECT 1 FROM ${sessions} WHERE ${sessions.campaignId} = ${campaignId} AND ${sessions.startsAt} = ${startsAt} AND ${sessions.state} <> 'CANCELLED' AND ${sessions.id} <> ${except}) THEN NULL ELSE ${endsAt} END`
}

/** The same for one that has its length: null when anything else standing at the table runs into it. */
export function unlessOverlapping(campaignId: string, startsAt: number, endsAt: number) {
  const { sessions } = schema
  return sql<number>`CASE WHEN EXISTS (SELECT 1 FROM ${sessions} WHERE ${sessions.campaignId} = ${campaignId} AND ${sessions.startsAt} < ${endsAt} AND ${sessions.endsAt} > ${startsAt} AND ${sessions.state} <> 'CANCELLED') THEN NULL ELSE ${endsAt} END`
}

/** Whether the batch failed on that null, or on a slot's id somebody took first. */
export const isTaken = (error: unknown): boolean =>
  refusedOn(error, 'sessions.ends_at', 'sessions.id')

/** How long its regular sessions run, or its game usually does, or four hours. */
export async function usualMinutes(
  env: Env,
  campaign: { gameId: string | null; durationMinutes: number | null }
): Promise<number> {
  if (campaign.durationMinutes !== null) return campaign.durationMinutes
  if (!campaign.gameId) return DEFAULT_DURATION_MINUTES
  const game = await db(env)
    .select({ minutes: schema.games.defaultDurationMinutes })
    .from(schema.games)
    .where(eq(schema.games.id, campaign.gameId))
    .get()
  return game?.minutes ?? DEFAULT_DURATION_MINUTES
}
