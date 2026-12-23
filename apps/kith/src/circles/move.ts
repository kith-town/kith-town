import type { PersonId } from '../people.ts'
import { and, eq, ne, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { stagingIsSettled } from '../projection/staging.ts'
import { FIRST_CIRCLE_ID, circleOf } from './index.ts'

/**
 * Move a table to another circle its GM runs (Jrvs, 2026-12-16: a circle is
 * one Discord server; some GMs keep a server per game, some one for every
 * game). A table made in the wrong circle, or every table a back-port put in a
 * GM's one new circle, goes to the server its game is played on.
 *
 * Only before it has anything scheduled, as with a test flag
 * (`stagingIsSettled`): once it has sessions or a poll, Kith has posted
 * them in the old circle's server, and moving would strand them there. Its
 * Discord channel, role and voice channel are the old server's, so they are
 * cleared for the new circle's own to be picked; its game is one of the old
 * circle's games, so it is cleared too. Everything else (roster, signups,
 * pages, links) is the table's own and goes with it, and the rows that name
 * their circle beside the table's (its words, its surveys) move with it.
 *
 * Not once anybody but its GMs has signed up or has a seat: they were invited
 * to the old server and have its role, and would be nobody in the new one. A table is moved while it is
 * still being set up: made in the wrong circle, or put in one by a back-port.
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
  if (await stagingIsSettled(env, { campaignId })) throw new MoveRefused(SETTLED)
  if (await hasPlayers(env, campaignId)) throw new MoveRefused(PEOPLE)
  // A test table stays a test wherever it goes, and anything in a test circle is one.
  const staging = to.staging === 1 ? 1 : campaign.staging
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
  // One write: the checks again inside the update, so a poll, session or signup made since is
  // never moved past, and the rest only where the table did move.
  const [moved] = await d.batch([
    d
      .update(schema.campaigns)
      .set({
        circleId: to.id,
        gameId: null,
        discordChannelId: null,
        discordRoleId: null,
        discordVoiceChannelId: null,
        locationType: 'external',
        staging,
        updatedAt: sql`(unixepoch())`
      })
      .where(
        and(
          eq(schema.campaigns.id, campaignId),
          sql`coalesce(${schema.campaigns.circleId}, ${FIRST_CIRCLE_ID}) = ${from}`,
          sql`NOT EXISTS (SELECT 1 FROM sessions WHERE campaign_id = ${campaignId})`,
          sql`NOT EXISTS (SELECT 1 FROM date_polls WHERE campaign_id = ${campaignId})`,
          sql`NOT EXISTS (SELECT 1 FROM signups WHERE target_type = 'campaign_forming' AND target_id = ${campaignId} AND state <> 'out')`,
          sql`NOT EXISTS (SELECT 1 FROM join_requests WHERE campaign_id = ${campaignId} AND state = 'pending')`,
          sql`NOT EXISTS (SELECT 1 FROM interest_claims WHERE target_type = 'campaign_forming' AND target_id = ${campaignId})`,
          sql`NOT EXISTS (SELECT 1 FROM campaign_members WHERE campaign_id = ${campaignId} AND role <> 'gm')`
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
    // The table's own history goes with it. `before` and `after` make the line read "move a → b".
    audit('campaign', campaignId, { before: from, after: to.id }),
    // The old circle keeps a line saying it left, with the old server's wiring that was cleared.
    audit('circle', from, {
      campaignId,
      name: campaign.name,
      before: from,
      after: to.id,
      gameId: campaign.gameId,
      discordChannelId: campaign.discordChannelId,
      discordRoleId: campaign.discordRoleId,
      discordVoiceChannelId: campaign.discordVoiceChannelId
    })
  ])
  if (moved.length === 0)
    throw new MoveRefused('It changed while it was being moved. Look again, then try once more.')
  return 'moved'
}

const SETTLED =
  'It already has sessions or a poll posted in its circle’s server, so it stays where it is.'
const PEOPLE =
  'People have signed up to it in its circle’s server already, so it stays where it is: they would not be in the new one.'

/** Anybody on it but its GMs: a live signup, a name left as interested, or a roster seat. */
async function hasPlayers(env: Env, campaignId: string): Promise<boolean> {
  const d = db(env)
  const [signup, seat, ask, claim] = await Promise.all([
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
      .get(),
    d
      .select({ id: schema.interestClaims.id })
      .from(schema.interestClaims)
      .where(
        and(
          eq(schema.interestClaims.targetType, 'campaign_forming'),
          eq(schema.interestClaims.targetId, campaignId)
        )
      )
      .get()
  ])
  return signup !== undefined || seat !== undefined || ask !== undefined || claim !== undefined
}
