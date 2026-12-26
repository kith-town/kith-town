import type { PersonId } from '../people.ts'
import { and, eq, ne, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { getSetting, SETTING_KEYS } from '../db/settings.ts'
import { movingWith } from '../hub/server-invite.ts'
import { rearmStatements } from '../jobs/arm.ts'
import { circleHour } from '../attendance/day-of.ts'
import { circleZone } from '../campaigns/clock.ts'
import { FIRST_CIRCLE_ID, circleOf } from './index.ts'

/**
 * Move a table to another circle its GM runs (Jrvs, 2026-12-16: a circle is
 * one Discord server; some GMs keep a server per game, some one for every
 * game). A table made in the wrong circle, or every table a back-port put in a
 * GM's one new circle, goes to the server its game is played on.
 *
 * Out of a circle with a server, only before it has anything scheduled: once it has sessions or a poll, Kith has posted
 * them in the old circle's server, and moving would strand them there. Its
 * Discord channel, role and voice channel are the old server's, so they are
 * cleared for the new circle's own to be picked. Everything else (roster, signups,
 * pages, links) is the table's own and goes with it, and the rows that name
 * their circle beside the table's (its words, its surveys) move with it.
 *
 * Not once anybody but its GMs has signed up or has a seat: they were invited
 * to the old server and have its role, and would be nobody in the new one.
 *
 * Neither holds for a circle with no server, where every table a game site
 * makes begins: Kith posted nothing, and invited nobody. Such a table moves with
 * its players, sessions and polls, and its players are invited to the new server. It keeps the length, time zone
 * and reminder hour it took from its old circle, so nothing scheduled changes.
 *
 * The caller has checked that `actor` may run both circles (`canAct`).
 */
export class MoveRefused extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MoveRefused'
  }
}

export async function moveTable(
  env: Env,
  campaignId: string,
  toCircleId: string,
  actor: PersonId
): Promise<'moved' | 'unchanged'> {
  const d = db(env)
  const [campaign, to] = await Promise.all([
    d.select().from(schema.campaigns).where(eq(schema.campaigns.id, campaignId)).get(),
    d.select().from(schema.circles).where(eq(schema.circles.id, toCircleId)).get()
  ])
  if (!campaign || !to) throw new MoveRefused('There is no such campaign or circle.')
  const from = circleOf(campaign)
  if (from === to.id) return 'unchanged'
  const scheduled = await isScheduled(env, campaignId)
  const noServer = !(await getSetting<string>(env, SETTING_KEYS.guildId, from))
  if (scheduled && !noServer) throw new MoveRefused(SETTLED)
  const players = await hasPlayers(env, campaignId)
  if (players && !noServer) throw new MoveRefused(PEOPLE)
  const [zoneHere, zoneThere, hourHere, hourThere] = await Promise.all([
    circleZone(env, from),
    circleZone(env, to.id),
    circleHour(env, from),
    circleHour(env, to.id)
  ])
  const hasTime = noServer && (scheduled || campaign.recurrenceAnchor !== null)
  const timezone = campaign.timezone ?? (hasTime && zoneHere !== zoneThere ? zoneHere : null)
  const dayOfHour = campaign.dayOfHour ?? (hasTime && hourHere !== hourThere ? hourHere : null)
  const here = sql`EXISTS (SELECT 1 FROM campaigns WHERE id = ${campaignId} AND circle_id = ${to.id})`
  const audit = (targetType: string, targetId: string, detail: Record<string, unknown>) =>
    d.insert(schema.auditLog).select(
      d
        .select({
          id: sql<string>`${crypto.randomUUID()}`.as('id'),
          actorUserId: sql<string>`${actor}`.as('actor_user_id'),
          action: sql<string>`'campaign.move'`.as('action'),
          targetType: sql<string>`${targetType}`.as('target_type'),
          targetId: sql<string>`${targetId}`.as('target_id'),
          detail: sql<string>`${JSON.stringify(detail)}`.as('detail'),
          createdAt: sql<number>`unixepoch()`.as('created_at')
        })
        .from(schema.campaigns)
        .where(and(eq(schema.campaigns.id, campaignId), eq(schema.campaigns.circleId, to.id)))
    )
  // Whether or not it has a server: one connected meanwhile didn't see them, and the job looks.
  const invites = await movingWith(env, campaignId, to.id)
  // One write: the checks again inside the update, so a poll, session or signup made since is
  // never moved past, and the rest only where the table did move.
  const [moved] = await d.batch([
    d
      .update(schema.campaigns)
      .set({
        circleId: to.id,
        timezone,
        dayOfHour,
        discordChannelId: null,
        discordRoleId: null,
        discordVoiceChannelId: null,
        locationType: 'external',
        updatedAt: sql`(unixepoch())`
      })
      .where(
        and(
          eq(schema.campaigns.id, campaignId),
          sql`coalesce(${schema.campaigns.circleId}, ${FIRST_CIRCLE_ID}) = ${from}`,
          ...(noServer
            ? [sql`EXISTS (SELECT 1 FROM circles WHERE id = ${from} AND guild_id IS NULL)`]
            : []),
          ...(noServer ? [] : untouched(campaignId)),
          // What the time zone above was worked out from.
          sql`${schema.campaigns.timezone} IS ${campaign.timezone}`,
          sql`${schema.campaigns.dayOfHour} IS ${campaign.dayOfHour}`,
          sql`${schema.campaigns.recurrenceAnchor} IS ${campaign.recurrenceAnchor}`,
          ...(scheduled ? [] : unscheduled(campaignId))
        )
      )
      .returning({ id: schema.campaigns.id }),
    // Its page's words and its surveys name their circle too (`A row knows its circle`).
    d
      .update(schema.words)
      .set({ circleId: to.id })
      .where(and(eq(schema.words.collection, 'games'), eq(schema.words.slug, campaignId), here)),
    d
      .update(schema.surveys)
      .set({ circleId: to.id })
      .where(and(eq(schema.surveys.campaignId, campaignId), here)),
    d
      .update(schema.datePolls)
      .set({ circleId: to.id })
      .where(and(eq(schema.datePolls.campaignId, campaignId), here)),
    // The table's own history goes with it. `before` and `after` make the line read "move a → b".
    audit('campaign', campaignId, { before: from, after: to.id }),
    // The old circle keeps a line saying it left, with the old server's wiring that was cleared.
    audit('circle', from, {
      campaignId,
      name: campaign.name,
      before: from,
      after: to.id,
      discordChannelId: campaign.discordChannelId,
      discordRoleId: campaign.discordRoleId,
      discordVoiceChannelId: campaign.discordVoiceChannelId
    }),
    ...rearmStatements(d, invites)
  ])
  if (moved.length === 0)
    throw new MoveRefused('It changed while it was being moved. Look again, then try once more.')
  return 'moved'
}

/** Whether it has a session or a poll. */
async function isScheduled(env: Env, campaignId: string): Promise<boolean> {
  const d = db(env)
  const [session, poll] = await Promise.all([
    d
      .select({ id: schema.sessions.id })
      .from(schema.sessions)
      .where(eq(schema.sessions.campaignId, campaignId))
      .get(),
    d
      .select({ id: schema.datePolls.id })
      .from(schema.datePolls)
      .where(eq(schema.datePolls.campaignId, campaignId))
      .get()
  ])
  return session !== undefined || poll !== undefined
}

/** No session or poll. */
const unscheduled = (campaignId: string) => [
  sql`NOT EXISTS (SELECT 1 FROM sessions WHERE campaign_id = ${campaignId})`,
  sql`NOT EXISTS (SELECT 1 FROM date_polls WHERE campaign_id = ${campaignId})`
]

/** Nothing scheduled, and nobody but its GMs on it. */
const untouched = (campaignId: string) => [
  ...unscheduled(campaignId),
  sql`NOT EXISTS (SELECT 1 FROM signups WHERE target_type = 'campaign_forming' AND target_id = ${campaignId} AND state <> 'out')`,
  sql`NOT EXISTS (SELECT 1 FROM join_requests WHERE campaign_id = ${campaignId} AND state = 'pending')`,
  sql`NOT EXISTS (SELECT 1 FROM campaign_members WHERE campaign_id = ${campaignId} AND role <> 'gm')`
]

const SETTLED =
  'It already has sessions or a poll posted in its circle’s server, so it stays where it is.'
const PEOPLE =
  'People have signed up to it in its circle’s server already, so it stays where it is: they would not be in the new one.'

/** Anybody on it but its GMs: a live signup, an ask to join, or a roster seat. */
async function hasPlayers(env: Env, campaignId: string): Promise<boolean> {
  const d = db(env)
  const [signup, seat, ask] = await Promise.all([
    d
      .select({ userId: schema.signups.userId })
      .from(schema.signups)
      .where(
        and(
          eq(schema.signups.targetType, 'campaign_forming'),
          eq(schema.signups.targetId, campaignId),
          ne(schema.signups.state, 'out')
        )
      )
      .get(),
    d
      .select({ userId: schema.campaignMembers.userId })
      .from(schema.campaignMembers)
      .where(
        and(
          eq(schema.campaignMembers.campaignId, campaignId),
          ne(schema.campaignMembers.role, 'gm')
        )
      )
      .get(),
    d
      .select({ id: schema.joinRequests.id })
      .from(schema.joinRequests)
      .where(
        and(
          eq(schema.joinRequests.campaignId, campaignId),
          eq(schema.joinRequests.state, 'pending')
        )
      )
      .get()
  ])
  return signup !== undefined || seat !== undefined || ask !== undefined
}
