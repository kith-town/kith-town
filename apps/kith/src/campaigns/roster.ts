import { and, asc, eq, isNull } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { placesAt } from './claims.ts'
import { notGhost } from './ghosts.ts'
import { type PersonId, unnamed, type DiscordId } from '../people.ts'

/**
 * Who a campaign is for.
 *
 * It comes from two different places depending on where the campaign is in its
 * life, and that is #22's structural claim rather than a convenience: a campaign
 * entered straight into RUNNING — which is all four of the real ones — never had
 * signups and must not be asked for them. Started campaigns skip stages 1 and 2,
 * and this is what that means once something has to answer "who".
 *
 * A FORMING campaign's roster is whoever its GM has put on it already, who count as
 * signed up without a signup of their own, and the people who have claimed a place.
 * The moment it starts, `transition` converts those into members and this function
 * stops looking at signups at all.
 */
export interface RosterMember {
  userId: PersonId
  /** Who to mention, or null for somebody without Discord. */
  discordId: DiscordId | null
  /** The cache in `users`, never the identity. Falls back to a mention. */
  name: string
  /** Null for a signup: they have no seat until the campaign starts. */
  role: 'gm' | 'player' | null
  characterName: string | null
}

export async function rosterOf(env: Env, campaignId: string): Promise<RosterMember[]> {
  const campaign = await db(env)
    .select({ state: schema.campaigns.state })
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, campaignId))
    .get()

  if (!campaign) return []
  const seated = await members(env, campaignId)
  if (campaign.state !== 'FORMING') return seated
  // Every seat, a ghost's too: whoever is on the roster is who it says they are there.
  const onRoster = await db(env)
    .select({ userId: schema.campaignMembers.userId })
    .from(schema.campaignMembers)
    .where(eq(schema.campaignMembers.campaignId, campaignId))
    .all()
  const claimed = await claimants(env, campaignId)
  return [...seated, ...claimed.filter(row => !onRoster.some(seat => seat.userId === row.userId))]
}

/**
 * Who a session is for. `rosterOf`, except before the table starts: then it is
 * whoever is on its roster already (its GM) and everybody with a place.
 */
export async function sessionRosterOf(env: Env, campaignId: string): Promise<RosterMember[]> {
  const seated = await members(env, campaignId)
  const places = new Set((await placesAt(env, [campaignId])).map(place => place.userId))
  if (places.size === 0) return seated
  const claimed = await claimants(env, campaignId)
  return [...seated, ...claimed.filter(row => places.has(row.userId))]
}

/** How many a date poll is put to. A first day asks the seated GM as well as everybody with a place. */
export async function pollRosterSize(
  env: Env,
  poll: { campaignId: string | null }
): Promise<number | null> {
  if (!poll.campaignId) return null
  return (await sessionRosterOf(env, poll.campaignId)).length
}

async function members(env: Env, campaignId: string): Promise<RosterMember[]> {
  const rows = await db(env)
    .select({
      userId: schema.campaignMembers.userId,
      role: schema.campaignMembers.role,
      characterName: schema.campaignMembers.characterName,
      username: schema.users.username,
      globalName: schema.users.globalName,
      discordId: schema.users.discordId
    })
    .from(schema.campaignMembers)
    .leftJoin(schema.users, eq(schema.campaignMembers.userId, schema.users.id))
    // Ghosts hold a seat but no longer play: whatever asks "who is this for" never meets them.
    .where(and(eq(schema.campaignMembers.campaignId, campaignId), notGhost))
    .orderBy(asc(schema.campaignMembers.joinedAt), asc(schema.campaignMembers.userId))
    .all()

  return rows.map(row => ({
    userId: row.userId,
    discordId: row.discordId,
    name: displayName(row),
    role: row.role,
    characterName: row.characterName
  }))
}

async function claimants(env: Env, campaignId: string): Promise<RosterMember[]> {
  const rows = await db(env)
    .select({
      userId: schema.signups.userId,
      characterName: schema.signups.characterName,
      username: schema.users.username,
      globalName: schema.users.globalName,
      discordId: schema.users.discordId
    })
    .from(schema.signups)
    .leftJoin(schema.users, eq(schema.signups.userId, schema.users.id))
    .where(
      and(
        eq(schema.signups.targetType, 'campaign_forming'),
        eq(schema.signups.targetId, campaignId),
        // The waitlist is not the roster. It is the queue behind it.
        eq(schema.signups.state, 'in')
      )
    )
    .orderBy(asc(schema.signups.createdAt), asc(schema.signups.userId))
    .all()

  return rows.map(row => ({
    userId: row.userId,
    discordId: row.discordId,
    name: displayName(row),
    role: null,
    characterName: row.characterName
  }))
}

function displayName(row: {
  discordId: DiscordId | null
  username: string | null
  globalName: string | null
}): string {
  return row.globalName ?? row.username ?? unnamed(row.discordId)
}

/**
 * How many more sessions this campaign should produce, or null for "as many as
 * it keeps wanting".
 *
 * Reaching `max_sessions` stops materialisation. It does **not** conclude the
 * campaign: CONCLUDED is terminal, and nothing terminal should be entered by a
 * cron job on a Tuesday morning. The materialiser simply stops adding, the
 * console shows nothing remaining, and concluding stays the organiser's click.
 */
export function remainingSessions(
  campaign: { maxSessions: number | null },
  materialised: number
): number | null {
  if (campaign.maxSessions === null) return null
  return Math.max(0, campaign.maxSessions - materialised)
}

/** Whether the campaign has produced everything it was ever going to. */
export function isExhausted(
  campaign: { maxSessions: number | null },
  materialised: number
): boolean {
  return remainingSessions(campaign, materialised) === 0
}

/**
 * Whoever is running it. The first `gm` on the roster whose account is on, or nobody — a campaign
 * can be entered without one, and a notice that invents a name is worse than one
 * that says "whoever is running it".
 *
 * It lives here, below both of phase 3's forks, because both of them want it:
 * the jeopardy notice names the GM, and the correction post is theirs alone.
 */
export async function gmOf(env: Env, campaignId: string): Promise<PersonId | undefined> {
  const row = await db(env)
    .select({ userId: schema.campaignMembers.userId })
    .from(schema.campaignMembers)
    .innerJoin(schema.users, eq(schema.users.id, schema.campaignMembers.userId))
    .where(
      and(
        eq(schema.campaignMembers.campaignId, campaignId),
        eq(schema.campaignMembers.role, 'gm'),
        isNull(schema.users.offAt)
      )
    )
    .orderBy(asc(schema.campaignMembers.joinedAt))
    .get()

  return row?.userId
}

/** Whether this person is the one who decides for this campaign. */
export async function isGm(env: Env, campaignId: string, userId: PersonId): Promise<boolean> {
  return (await gmOf(env, campaignId)) === userId
}
