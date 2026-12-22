import type { PersonId } from '../people.ts'
import { eq, sql } from 'drizzle-orm'
import { FIRST_CIRCLE_ID } from '../circles/index.ts'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import type { Visibility } from '../db/schema.ts'
import { getSetting, SETTING_KEYS } from '../db/settings.ts'
import { placeOf, type ProjectionTarget } from './target.ts'

/**
 * Test games, and the one rule for where they may show up.
 *
 * A campaign or a board game marked `staging` is a test: it exists so an
 * organiser can watch Kith work without anybody else seeing it. So:
 *
 * - anything that would post in the **scheduling channel** posts in the
 *   Staging copy of it instead (`discord.staging_channel_id`). With that unset
 *   it has nowhere to post, and its jobs retry: a test never falls back to the
 *   real channel.
 * - a test game's **own** channel is used as it is. It is the organiser who
 *   points it at a channel under Staging, the same way a real game is pointed
 *   at its own.
 * - nothing goes on the **Google calendar**, which people subscribe to.
 * - a **Discord scheduled event** goes up only as a voice event in the test
 *   campaign's own voice channel (`src/sessions/places.ts` offers no other). Discord shows an event only to people who
 *   can see its channel, so one in a Staging voice channel stays there; an
 *   external event is shown to the whole server, so a test never makes one.
 * - on the **site**, only organisers see it.
 *
 * A test is chosen before anything is scheduled and then stays
 * what it is (`stagingIsSettled`), so nothing already posted is left behind in
 * the wrong place.
 *
 * A **test circle** (`circles.staging`) is a second server connected for
 * testing: everything made in it is a test, and since its scheduling channel
 * is a test server's, a test there falls back to it when the circle names no
 * Staging channel. Kith's own circle is never one.
 */
export function isStaging(target: Pick<ProjectionTarget, 'campaign'>): boolean {
  return target.campaign?.staging === 1
}

/** The same question, for a caller holding ids rather than a target. */
export async function isStagingParent(
  env: Env,
  parent: { campaignId?: string | null | undefined; gameId?: string | null | undefined }
): Promise<boolean> {
  const d = db(env)
  // A campaign decides for itself, as in `isStaging`: its sessions never ask
  // its game, so neither does anything else of the campaign's.
  if (parent.campaignId) {
    const row = await d
      .select({ staging: schema.campaigns.staging })
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, parent.campaignId))
      .get()
    return row?.staging === 1
  }
  if (parent.gameId) {
    const row = await d
      .select({ staging: schema.games.staging })
      .from(schema.games)
      .where(eq(schema.games.id, parent.gameId))
      .get()
    if (row?.staging === 1) return true
  }
  return false
}

/**
 * A circle's scheduling channel, or its Staging copy for a test.
 *
 * Every read of the scheduling channel goes through here. Undefined for a test
 * with no Staging channel set, which every caller already treats as "nowhere
 * to post".
 */
export async function schedulingChannel(
  env: Env,
  staging: boolean,
  circleId: string
): Promise<string | undefined> {
  const channel = await getSetting<string>(
    env,
    staging ? SETTING_KEYS.stagingChannelId : SETTING_KEYS.schedulingChannelId,
    circleId
  )
  if (channel || !staging || !(await circleIsStaging(env, circleId))) return channel
  // A test circle's server is a test server: its scheduling channel is safe.
  return getSetting<string>(env, SETTING_KEYS.schedulingChannelId, circleId)
}

/**
 * Where a campaign's own business goes in Discord: its own channel, never the
 * one its whole server reads (Jrvs, Dec 22). With none, it is on Kith.town alone.
 * A test's goes to Staging.
 */
export async function campaignChannel(
  env: Env,
  own: string | null | undefined,
  staging: boolean,
  circleId: string
): Promise<string | undefined> {
  return own ?? (staging ? await schedulingChannel(env, true, circleId) : undefined)
}

/** Whether a circle is a test circle: everything made in it is a test. */
export async function circleIsStaging(env: Env, circleId: string): Promise<boolean> {
  const row = await db(env)
    .select({ staging: schema.circles.staging })
    .from(schema.circles)
    .where(eq(schema.circles.id, circleId))
    .get()
  return row?.staging === 1
}

export class CircleStagingRefused extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CircleStagingRefused'
  }
}

/**
 * Make a circle a test circle, or a real one again, under `actor`'s name.
 *
 * Only before any of its tables or games has anything scheduled, for the same
 * reason as `stagingIsSettled`. Becoming a test makes every table and game in
 * it a test too, and becoming real makes them all real again (none of them has
 * anything scheduled, so none has posted anywhere yet). Kith's own circle is
 * never a test.
 */
export async function setCircleStaging(
  env: Env,
  circleId: string,
  staging: boolean,
  actor: PersonId
): Promise<void> {
  if (circleId === FIRST_CIRCLE_ID)
    throw new CircleStagingRefused('Kith.town’s own circle can’t be a test circle.')
  const d = db(env)
  const circle = await d.select().from(schema.circles).where(eq(schema.circles.id, circleId)).get()
  if (!circle) throw new CircleStagingRefused('There is no such circle.')
  if ((circle.staging === 1) === staging) return

  const [campaigns, games] = await Promise.all([
    d
      .select({ id: schema.campaigns.id })
      .from(schema.campaigns)
      .where(eq(schema.campaigns.circleId, circleId))
      .all(),
    d
      .select({ id: schema.games.id })
      .from(schema.games)
      .where(eq(schema.games.circleId, circleId))
      .all()
  ])
  for (const { id } of campaigns) {
    if (await stagingIsSettled(env, { campaignId: id })) {
      throw new CircleStagingRefused(
        'One of its campaigns already has sessions or a poll, so the circle stays as it is.'
      )
    }
  }
  for (const { id } of games) {
    if (await stagingIsSettled(env, { gameId: id })) {
      throw new CircleStagingRefused(
        'One of its games already has a poll, so the circle stays as it is.'
      )
    }
  }

  await d.batch([
    d
      .update(schema.circles)
      .set({ staging: staging ? 1 : 0, updatedAt: sql`(unixepoch())` })
      .where(eq(schema.circles.id, circleId)),
    d
      .update(schema.campaigns)
      .set({ staging: staging ? 1 : 0 })
      .where(eq(schema.campaigns.circleId, circleId)),
    d
      .update(schema.games)
      .set({ staging: staging ? 1 : 0 })
      .where(eq(schema.games.circleId, circleId)),
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: actor,
      action: 'circle.staging',
      targetType: 'circle',
      targetId: circleId,
      detail: { before: circle.staging === 1, after: staging }
    })
  ])
}

/** Whether a test may be published to this surface at all. Real games always may. */
export function publishesTo(target: ProjectionTarget, surface: 'discord' | 'google'): boolean {
  if (!isStaging(target)) return true
  if (surface === 'google') return false
  const place = placeOf(target)
  return place.locationType === 'voice' && Boolean(place.voiceChannelId)
}

/**
 * Who may see it on the site: a test is organisers-only whatever its listing
 * says, so a test game born public in the CMS still stays out of sight.
 */
export function siteVisibility(
  visibility: Visibility,
  staging: number | null | undefined
): Visibility {
  return staging === 1 ? 'organisers' : visibility
}

/**
 * Whether a campaign or game may still be turned into a test, or back.
 *
 * Only before it has anything scheduled. Once it has sessions, game days or a
 * poll, Kith has already posted in channels, threads and calendars chosen by
 * what it was, and flipping the flag would leave those behind: a test's
 * reminders landing in a real thread, a real game's events gone stale. A test
 * stays a test; make a new one instead.
 */
export async function stagingIsSettled(
  env: Env,
  parent: { campaignId: string } | { gameId: string }
): Promise<boolean> {
  const d = db(env)
  if ('campaignId' in parent) {
    const [session, poll] = await Promise.all([
      d
        .select({ id: schema.sessions.id })
        .from(schema.sessions)
        .where(eq(schema.sessions.campaignId, parent.campaignId))
        .get(),
      d
        .select({ id: schema.datePolls.id })
        .from(schema.datePolls)
        .where(eq(schema.datePolls.campaignId, parent.campaignId))
        .get()
    ])
    return session !== undefined || poll !== undefined
  }
  const [day, poll] = await Promise.all([
    d
      .select({ id: schema.gameDays.id })
      .from(schema.gameDays)
      .where(eq(schema.gameDays.gameId, parent.gameId))
      .get(),
    d
      .select({ id: schema.datePolls.id })
      .from(schema.datePolls)
      .where(eq(schema.datePolls.gameId, parent.gameId))
      .get()
  ])
  return day !== undefined || poll !== undefined
}
