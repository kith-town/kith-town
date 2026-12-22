import { and, eq } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { circleOf } from '../circles/index.ts'
import { db, schema } from '../db/index.ts'
import { dmOnce } from '../discord/admin-dm.ts'
import { rememberDmState } from './dm.ts'
import { placesAt } from '../campaigns/claims.ts'
import { notGhost } from '../campaigns/ghosts.ts'
import { asDiscordFailure } from '../discord/rest.ts'

/** Discord's refusal to DM somebody who shares no server with the bot. */
const NO_SHARED_SERVER = 50278

/**
 * A table's players, DMed as well as told in its channel (phase 11, Jrvs
 * 2026-12-12): the day-of reminder, a date poll opening, and a recap. Only
 * when the table's GM turned it on (`campaigns.player_dms`, its Reminders
 * tab), never for a test table, and never to somebody who said no on Account
 * (`users.bot_dms`) or whose DMs are shut. The channel post is still the
 * thing itself; a DM only points at it, so a missed one loses nothing.
 *
 * Once per person per `label` (`dmOnce`), so the job that calls this may run
 * again after a failure without anybody hearing twice.
 */
export async function dmPlayers(
  env: Env,
  {
    campaignId,
    targetId,
    label,
    content,
    signedUp = false
  }: {
    campaignId: string
    /** What the DM is about (a session, a poll, a log), for the once-only ledger. */
    targetId: string
    label: string
    content: string
    /** Everybody with a place too, while the table is still forming: it is about a session. */
    signedUp?: boolean
  }
): Promise<string[]> {
  const d = db(env)
  const campaign = await d
    .select({
      playerDms: schema.campaigns.playerDms,
      staging: schema.campaigns.staging,
      circleId: schema.campaigns.circleId,
      offAt: schema.campaigns.offAt
    })
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, campaignId))
    .get()
  if (!campaign || campaign.playerDms !== 1 || campaign.staging === 1) return []
  if (campaign.offAt !== null) return []
  const circleId = circleOf(campaign)

  const seated = await d
    .select({
      userId: schema.campaignMembers.userId,
      botDms: schema.users.botDms,
      dmState: schema.users.dmState,
      offAt: schema.users.offAt
    })
    .from(schema.campaignMembers)
    .leftJoin(schema.users, eq(schema.users.id, schema.campaignMembers.userId))
    .where(
      and(
        eq(schema.campaignMembers.campaignId, campaignId),
        eq(schema.campaignMembers.role, 'player'),
        notGhost
      )
    )
    .all()

  const places = signedUp ? await placesAt(env, [campaignId]) : []
  const waiting = new Set(places.map(place => place.userId))
  const players = [...seated, ...places]
  const sent: string[] = []
  let failed: unknown
  for (const player of players) {
    // Somebody who never signed in has said nothing either way: the roster is the GM's word that they play.
    if (player.botDms === 0 || player.dmState === 'closed' || player.offAt) continue
    // One player Discord refuses never keeps the DM from the rest. The job fails
    // after them all, and its retry reaches only whoever missed it (`dmOnce`).
    try {
      const outcome = await dmOnce(env, {
        to: player.userId,
        targetId,
        label: `${label}:${player.userId}`,
        circleId,
        payload: { content, components: [], allowed_mentions: { parse: [], roles: [] } }
      })
      // Somebody signed up may not be in the server yet, which refuses a DM too.
      if (outcome.outcome === 'closed' && !waiting.has(player.userId))
        await rememberDmState(env, player.userId, 'closed')
      if (outcome.outcome === 'sent') sent.push(player.userId)
    } catch (error) {
      // In no server with the bot yet, so there is nowhere to reach them. Not
      // their setting, so it isn't remembered, and not worth trying again.
      if (asDiscordFailure(error)?.code === NO_SHARED_SERVER) continue
      console.error('player DM failed', label, player.userId, error)
      failed ??= error
    }
  }
  if (failed !== undefined) throw failed
  return sent
}

/** A Discord message's address, for a DM that points at it. */
export function messageUrl(guildId: string, channelId: string, messageId: string): string {
  return `https://discord.com/channels/${guildId}/${channelId}/${messageId}`
}
