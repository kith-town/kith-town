import { and, asc, eq, inArray } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { circleOf } from '../circles/index.ts'
import { signedUpTo } from '../campaigns/claims.ts'
import { campaignZone } from '../campaigns/clock.ts'
import { nextEvening } from '../campaigns/recurrence.ts'
import type { Visibility } from '../db/schema.ts'
import { personFrom, type Person } from './people.ts'
import { canSee, runsCircle, type Viewer } from './visibility.ts'
import { cmsGame } from '../cms/content.ts'
import { campaignWordsOf } from '../cms/game-words.ts'
import { siteVisibility } from '../projection/staging.ts'
import { isProvisional, serverStatusFor } from './server-door.ts'
import { channelLink } from './game-role.ts'

/**
 * What the site says about a table people can join: a campaign (a one-shot is
 * a campaign of one session), as the home bases, the front page and the splash
 * page render it.
 */
export interface Listing {
  kind: 'campaign'
  id: string
  name: string
  state: string
  visibility: Visibility
  /** True while it takes signups: a FORMING campaign. */
  open: boolean
  game: { id: string; name: string; category: 'ttrpg' | 'board' } | null
  tagline: string | null
  pitch: string | null
  heroUrl: string | null
  /** A game's logo: its cover in the words table (a campaign's crest, a board game's box). */
  logoUrl: string | null
  /** The system it plays, as its words name it: "Daggerheart". */
  system: string | null
  soundUrl: string | null
  /** The campaign's GM. */
  lead: Person | null
  capacity: number | null
  taken: number
  waitlist: number
  /** Signed up as Interested: no seat held. */
  interested: number
  /**
   * The campaign's cadence, in unix seconds: its day and usual time, read off the next
   * evening it has them, since an old one can read an hour off in another zone. Not its
   * next session, which can be moved, called off, or on a night the clocks change.
   */
  when: {
    startsAt: number | null
    endsAt: number | null
    intervalWeeks: number | null
  }
  /** "voice", a venue, or nothing said. */
  where: string | null
  /** Where the viewer stands: null is "not signed up", or not signed in. */
  mine: 'in' | 'waitlisted' | 'interested' | null
  /**
   * The viewer's signup is held for them until they're let into the table's
   * circle's server (src/hub/server-door.ts).
   */
  held: boolean
  /**
   * The viewer's invite to the table's circle's server, when they signed up,
   * were let in and haven't arrived yet. Read, never made here: the session's
   * own status makes a fresh one for the first circle.
   */
  invite: string | null
  /**
   * A campaign's own scheduling channel in Discord, for somebody signed up and
   * not held at the door: where the site points them next.
   */
  channelUrl: string | null
  /** The circle whose table it is: on the hub, every circle's tables are listed together. */
  circle: { id: string; name: string }
}

type CampaignRow = typeof schema.campaigns.$inferSelect
type GameRow = typeof schema.games.$inferSelect

/** Every open table the viewer may see, campaigns first. */
export async function openListings(env: Env, viewer: Viewer): Promise<Listing[]> {
  const d = db(env)
  const campaigns = await d
    .select({ campaign: schema.campaigns, game: schema.games })
    .from(schema.campaigns)
    .leftJoin(schema.games, eq(schema.campaigns.gameId, schema.games.id))
    .where(eq(schema.campaigns.state, 'FORMING'))
    .orderBy(asc(schema.campaigns.name))
    .all()

  const out: Listing[] = []
  for (const row of campaigns) {
    const listing = await campaignListing(env, row.campaign, row.game, viewer)
    if (listing) out.push(listing)
  }
  return out
}

/** One listing, for its splash page. Undefined is both "no such thing" and "not yours to see". */
export async function listingFor(
  env: Env,
  kind: Listing['kind'],
  id: string,
  viewer: Viewer
): Promise<Listing | undefined> {
  const row = await db(env)
    .select({ campaign: schema.campaigns, game: schema.games })
    .from(schema.campaigns)
    .leftJoin(schema.games, eq(schema.campaigns.gameId, schema.games.id))
    .where(eq(schema.campaigns.id, id))
    .get()
  return row ? campaignListing(env, row.campaign, row.game, viewer) : undefined
}

async function campaignListing(
  env: Env,
  campaign: CampaignRow,
  game: GameRow | null,
  viewer: Viewer
): Promise<Listing | undefined> {
  // Switched off with its GM's account: nobody's to see until they are back.
  if (campaign.offAt !== null) return undefined
  const d = db(env)
  const claims = await d
    .select({ userId: schema.signups.userId, state: schema.signups.state })
    .from(schema.signups)
    .where(
      and(
        eq(schema.signups.targetType, 'campaign_forming'),
        eq(schema.signups.targetId, campaign.id),
        inArray(schema.signups.state, ['in', 'waitlisted', 'interested'])
      )
    )
    .all()
  const members = await d
    .select({ member: schema.campaignMembers, user: schema.users })
    .from(schema.campaignMembers)
    .innerJoin(schema.users, eq(schema.campaignMembers.userId, schema.users.id))
    .where(eq(schema.campaignMembers.campaignId, campaign.id))
    .all()

  const forming = campaign.state === 'FORMING'
  const roster = members.map(({ member }) => member)
  const signedUp = signedUpTo(roster, forming ? claims : [])
  // Somebody on its roster is past the queue, and past being only interested.
  const waiting = claims.filter(c => !roster.some(seat => seat.userId === c.userId))
  const mineClaim = claims.find(c => c.userId === viewer.userId)
  // A held signup is a place, not membership: the same answer isMemberOf gives.
  const held = mineClaim ? await isProvisional(env, viewer.userId, circleOf(campaign)) : false
  const isMember =
    (mineClaim !== undefined && !held) || members.some(m => m.member.userId === viewer.userId)
  if (
    !canSee(
      siteVisibility(campaign.visibility, campaign.staging),
      viewer,
      isMember,
      circleOf(campaign)
    )
  )
    return undefined
  const circle = await d
    .select({ id: schema.circles.id, name: schema.circles.name })
    .from(schema.circles)
    .where(eq(schema.circles.id, circleOf(campaign)))
    .get()

  const gm = members.find(m => m.member.role === 'gm')
  // Its words come from its words entry, or D1's older copy until it has one (docs/CMS.md).
  const words = await campaignWordsOf(env, await cmsGame(env, campaign.id), campaign)
  return {
    kind: 'campaign',
    id: campaign.id,
    name: campaign.name,
    state: campaign.state,
    visibility: campaign.visibility,
    open: campaign.state === 'FORMING',
    game: gameOf(game),
    ...words,
    lead: gm ? personFrom(gm.user) : null,
    capacity: campaign.capacity,
    // While forming, the roster's players and the signups; once it runs, the roster.
    taken: signedUp.size,
    waitlist: waiting.filter(c => c.state === 'waitlisted').length,
    interested: waiting.filter(c => c.state === 'interested').length,
    when: {
      startsAt:
        campaign.intervalWeeks === null
          ? campaign.recurrenceAnchor
          : (nextEvening(campaign, await campaignZone(env, campaign))?.startsAt ?? null),
      endsAt: null,
      intervalWeeks: campaign.intervalWeeks
    },
    where: campaign.locationType === 'voice' ? 'voice' : null,
    mine: mineClaim
      ? signedUp.has(mineClaim.userId)
        ? 'in'
        : (mineClaim.state as Listing['mine'])
      : null,
    held,
    // Its own circle's invite, made afresh when the last one ran out.
    invite:
      mineClaim && viewer.userId
        ? (await serverStatusFor(env, viewer.userId, circleOf(campaign))).invite
        : null,
    // Its channel, for whoever sits at it or runs its circle (never a signup still
    // held at the door): a game site reads it through the gateway to post a linked
    // table's rolls there.
    channelUrl:
      (isMember || runsCircle(viewer, circleOf(campaign))) && !held
        ? await channelLink(env, campaign.discordChannelId, circleOf(campaign))
        : null,
    circle: circle ?? { id: circleOf(campaign), name: '' }
  }
}

function gameOf(game: GameRow | null): Listing['game'] {
  return game ? { id: game.id, name: game.name, category: game.category } : null
}
