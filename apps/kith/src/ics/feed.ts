import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { loadProjectionTarget } from '../projection/target.ts'
import { placesOf } from '../campaigns/claims.ts'
import { feedZone, icsEventFor } from './event.ts'
import { serialise, type IcsEvent } from './serialise.ts'
import { listingFor } from '../hub/listings.ts'

/**
 * What one person's feed contains.
 *
 * The token is the only credential these feeds accept — a calendar client cannot
 * log in, which is the whole reason `users.feed_token` has existed since phase 0.
 * Nothing on this path reads a cookie, and nothing on it writes.
 *
 * **An unknown token and an unauthorised campaign are the same answer.** Both
 * come back `undefined` here and both become an empty 404 above. Distinguishing
 * them would confirm which tokens are real to somebody trying them, which is the
 * one thing a credential in a URL must not do.
 */
export interface Feed {
  name: string
  events: IcsEvent[]
}

/** What an event leaves out for somebody not in the campaign: where it meets, and its GM's note. */
const PARTY_ONLY = { location: null, description: null }

/**
 * Whose feed a token opens: their own token, or one they had before a merge
 * (`feed_aliases`), so a calendar subscribed then still updates.
 */
async function holderOf(env: Env, feedToken: string): Promise<{ discordId: string } | undefined> {
  const own = await db(env)
    .select({ discordId: schema.users.id })
    .from(schema.users)
    .where(and(eq(schema.users.feedToken, feedToken), isNull(schema.users.offAt)))
    .get()
  if (own) return own
  return db(env)
    .select({ discordId: schema.feedAliases.userId })
    .from(schema.feedAliases)
    .innerJoin(schema.users, eq(schema.users.id, schema.feedAliases.userId))
    .where(and(eq(schema.feedAliases.token, feedToken), isNull(schema.users.offAt)))
    .get()
}

export async function feedFor(
  env: Env,
  feedToken: string,
  campaignId?: string
): Promise<Feed | undefined> {
  const holder = await holderOf(env, feedToken)
  if (!holder) return undefined

  // A test table reaches nobody's calendar but its GMs': players on its roster
  // are testers, and a subscribed feed is a calendar, not the site.
  const seats = await db(env)
    .select({
      id: schema.campaignMembers.campaignId,
      role: schema.campaignMembers.role,
      staging: schema.campaigns.staging
    })
    .from(schema.campaignMembers)
    .innerJoin(schema.campaigns, eq(schema.campaigns.id, schema.campaignMembers.campaignId))
    .where(eq(schema.campaignMembers.userId, holder.discordId))
    .all()
  const places = await placesOf(env, holder.discordId)
  const onRosters = [
    ...seats,
    ...places.map(place => ({ id: place.campaignId, role: 'player', staging: place.staging }))
  ]
  const campaigns = onRosters.filter(feedShows).map(row => row.id)
  // A test table's own feed, subscribed to before it was kept off, still answers (an old address never 404s), empty.
  if (campaignId !== undefined && onRosters.some(row => row.id === campaignId && !feedShows(row))) {
    return { name: `Kith.town — ${campaignId}`, events: [] }
  }

  // One campaign's feed is for whoever the site would show the campaign to:
  // its roster, or anybody at all once it is public. Read as a plain member,
  // never an organiser: a token is not a session and carries no role.
  if (campaignId !== undefined && !campaigns.includes(campaignId)) {
    const listing = await listingFor(env, 'campaign', campaignId, {
      userId: holder.discordId,
      organiser: false
    })
    if (!listing) return undefined
  }

  const mine = campaignId === undefined ? campaigns : [campaignId]

  const sessionIds =
    mine.length > 0
      ? await db(env)
          .select({ id: schema.sessions.id })
          .from(schema.sessions)
          .where(inArray(schema.sessions.campaignId, mine))
          .orderBy(asc(schema.sessions.startsAt))
          .all()
          .then(rows => rows.map(row => row.id))
      : []

  // Somebody not at this public table: like its own calendar, without what is for the party.
  const placeless = campaignId !== undefined && !campaigns.includes(campaignId)
  const events: IcsEvent[] = []
  for (const id of sessionIds) {
    const target = await loadProjectionTarget(env, id)
    if (!target) continue
    const event = await icsEventFor(target)
    events.push(placeless ? { ...event, ...PARTY_ONLY } : event)
  }

  return {
    name: campaignId === undefined ? 'Kith.town' : `Kith.town — ${campaignId}`,
    events
  }
}

/**
 * One table's own calendar, for anybody (`/ics/table/<id>.ics`, phase 11): the
 * calendar its Settings and Overview offer. Only a public table that
 * is no test has one; any other is not found, as on the site. Members of a
 * members-only table subscribe through their own token's feed instead.
 */
export async function tableFeedFor(env: Env, campaignId: string): Promise<Feed | undefined> {
  const campaign = await db(env)
    .select({
      name: schema.campaigns.name,
      visibility: schema.campaigns.visibility,
      staging: schema.campaigns.staging
    })
    .from(schema.campaigns)
    .where(and(eq(schema.campaigns.id, campaignId), isNull(schema.campaigns.offAt)))
    .get()
  if (!campaign || campaign.visibility !== 'public' || campaign.staging === 1) return undefined
  const sessionIds = await db(env)
    .select({ id: schema.sessions.id })
    .from(schema.sessions)
    .where(eq(schema.sessions.campaignId, campaignId))
    .orderBy(asc(schema.sessions.startsAt))
    .all()
  const events: IcsEvent[] = []
  for (const { id } of sessionIds) {
    const target = await loadProjectionTarget(env, id)
    // Anyone can subscribe to this feed, so it leaves out what is for the party.
    if (target) events.push({ ...(await icsEventFor(target)), ...PARTY_ONLY })
  }
  return { name: campaign.name, events }
}

/** Whether a roster place puts a table in someone's feeds: any table but a test one, which only its GMs get. */
export function feedShows(row: { role: string; staging: number }): boolean {
  return row.staging === 0 || row.role === 'gm'
}

/**
 * The whole response, text and headers.
 *
 * `private` on the cache header, not `public`: the token is in the path, so a
 * shared cache holding this response is a shared cache holding the credential.
 */
/**
 * A board game's feed (`/ics/<token>/game/<id>.ics`) listed its game days.
 * Game days are gone, but calendars already subscribed to one keep asking, so
 * a real token gets a valid, empty calendar under the game's name rather than
 * a 404 that some clients report as a broken subscription.
 */
export async function retiredGameFeedFor(
  env: Env,
  feedToken: string,
  gameId: string
): Promise<Feed | undefined> {
  const holder = await holderOf(env, feedToken)
  if (!holder) return undefined
  const game = await db(env)
    .select({ name: schema.games.name })
    .from(schema.games)
    .where(eq(schema.games.id, gameId))
    .get()
  if (!game) return undefined
  return { name: `Kith.town — ${game.name}`, events: [] }
}

export async function icsResponse(
  env: Env,
  feed: Feed,
  stampedAt: number
): Promise<{ body: string; headers: Record<string, string> }> {
  const timeZone = await feedZone(env)
  return {
    body: serialise({ name: feed.name, timeZone, events: feed.events, stampedAt }),
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'cache-control': 'private, max-age=900'
    }
  }
}
