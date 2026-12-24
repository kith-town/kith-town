import { takesSql } from '../campaigns/seats-taken.ts'
import { and, asc, eq, inArray, ne } from 'drizzle-orm'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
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
import { askState } from '../campaigns/join-requests.ts'
import { serverStatusFor } from './server-invite.ts'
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
  /** Whether people may ask to join it from its page: its GM's switch, until it ends. */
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
  mine: 'in' | 'waitlisted' | 'interested' | 'asked' | 'declined' | null
  /** Always false: no signup waits on a Discord server now. Kept for the sites that read it. */
  held: boolean
  /**
   * The viewer's invite to the table's circle's Discord server, while they are in
   * the campaign and not there yet (`src/hub/server-invite.ts`).
   */
  invite: string | null
  /**
   * A campaign's own scheduling channel in Discord, for somebody
   * in it: where the site points them next.
   */
  channelUrl: string | null
  /** The circle whose table it is: on the hub, every circle's tables are listed together. */
  circle: { id: string; name: string; slug: string | null }
}

type CampaignRow = typeof schema.campaigns.$inferSelect
type GameRow = typeof schema.games.$inferSelect

/** Every campaign accepting signups that the viewer may see: not a running one with no seat free. */
export async function openListings(env: Env, viewer: Viewer): Promise<Listing[]> {
  const d = db(env)
  const campaigns = await d
    .select({ campaign: schema.campaigns, game: schema.games })
    .from(schema.campaigns)
    .leftJoin(schema.games, eq(schema.campaigns.gameId, schema.games.id))
    .where(and(eq(schema.campaigns.acceptingSignups, 1), ne(schema.campaigns.state, 'CONCLUDED')))
    .orderBy(asc(schema.campaigns.name))
    .all()

  const out: Listing[] = []
  for (const row of campaigns) {
    const listing = await campaignListing(env, row.campaign, row.game, viewer)
    if (listing?.open) out.push(listing)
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
  const [claims, members, room] = await Promise.all([
    d
      .select({ userId: schema.signups.userId, state: schema.signups.state })
      .from(schema.signups)
      .where(
        and(
          eq(schema.signups.targetType, 'campaign_forming'),
          eq(schema.signups.targetId, campaign.id),
          inArray(schema.signups.state, ['in', 'waitlisted', 'interested'])
        )
      )
      .all(),
    d
      .select({ member: schema.campaignMembers, user: schema.users })
      .from(schema.campaignMembers)
      .innerJoin(schema.users, eq(schema.campaignMembers.userId, schema.users.id))
      .where(eq(schema.campaignMembers.campaignId, campaign.id))
      .all(),
    // Its own limit, or a lower one of a game site it is linked to.
    env.DB.prepare(`SELECT ${takesSql('?1')} AS takes`)
      .bind(campaign.id)
      .first<{ takes: number | null }>()
  ])
  const capacity = room?.takes ?? null

  const forming = campaign.state === 'FORMING'
  const roster = members.map(({ member }) => member)
  const signedUp = signedUpTo(roster, forming ? claims : [])
  // Somebody on its roster is past the queue, and past being only interested.
  const waiting = claims.filter(c => !roster.some(seat => seat.userId === c.userId))
  const mineClaim = claims.find(c => c.userId === viewer.userId)
  const full = capacity !== null && signedUp.size >= capacity
  const mySeat = roster.find(seat => seat.userId === viewer.userId)
  // The same answer isMemberOf gives: whoever is only Interested is not in it.
  const isMember =
    mySeat !== undefined || (mineClaim !== undefined && mineClaim.state !== 'interested')
  if (
    !canSee(
      siteVisibility(campaign.visibility, campaign.staging),
      viewer,
      isMember,
      circleOf(campaign)
    )
  )
    return undefined

  // Once it has started there is no queue, nor interest to take back: whoever was left out asks.
  const claim = forming ? mineClaim?.state : undefined
  const gm = members.find(m => m.member.role === 'gm')
  const circleId = circleOf(campaign)
  // None needs another's answer, so they are asked at once (`campaignHome`).
  const [circle, mine, words, startsAt, invite, channelUrl] = await Promise.all([
    d
      .select({
        id: schema.circles.id,
        name: schema.circles.name,
        slug: schema.circles.slug,
        staging: schema.circles.staging
      })
      .from(schema.circles)
      .where(eq(schema.circles.id, circleId))
      .get(),
    standing(env, campaign.id, viewer.userId, claim, signedUp),
    // Its words come from its words entry, or D1's older copy until it has one (docs/CMS.md).
    cmsGame(env, campaign.id).then(entry => campaignWordsOf(env, entry, campaign)),
    campaign.intervalWeeks === null
      ? campaign.recurrenceAnchor
      : campaignZone(env, campaign).then(zone => nextEvening(campaign, zone)?.startsAt ?? null),
    // Its own circle's invite, made afresh when the last one ran out.
    isMember && viewer.userId && campaign.state !== 'CONCLUDED'
      ? serverStatusFor(env, viewer.userId, circleId).then(status => status.invite)
      : null,
    // Its channel, for whoever is in it or runs its circle: a game site reads it through the gateway to post a linked
    // table's rolls there.
    isMember || runsCircle(viewer, circleId)
      ? channelLink(env, campaign.discordChannelId, circleId)
      : null
  ])
  return {
    kind: 'campaign',
    id: campaign.id,
    name: campaign.name,
    state: campaign.state,
    visibility: campaign.visibility,
    // A full one still forming keeps a waitlist; once it runs, there is no seat to ask for.
    open: campaign.acceptingSignups === 1 && campaign.state !== 'CONCLUDED' && (forming || !full),
    game: gameOf(game),
    ...words,
    lead: gm ? personFrom(gm.user) : null,
    capacity,
    // While forming, the roster's players and the signups; once it runs, the roster.
    taken: signedUp.size,
    waitlist: waiting.filter(c => c.state === 'waitlisted').length,
    interested: waiting.filter(c => c.state === 'interested').length,
    when: {
      startsAt,
      endsAt: null,
      intervalWeeks: campaign.intervalWeeks
    },
    where: campaign.locationType === 'voice' ? 'voice' : null,
    mine,
    held: false,
    invite,
    channelUrl,
    circle: {
      id: circleId,
      name: circle?.name ?? '',
      // A test circle has no public page.
      slug: circle?.staging === 0 ? circle.slug : null
    }
  }
}

/** Where the viewer stands: a place first, then an ask of theirs, then only being Interested. */
async function standing(
  env: Env,
  campaignId: string,
  userId: PersonId | undefined,
  claim: string | undefined,
  signedUp: ReadonlySet<PersonId>
): Promise<Listing['mine']> {
  if (!userId) return null
  if (signedUp.has(userId)) return 'in'
  if (claim === 'waitlisted') return 'waitlisted'
  const ask = await askState(env, campaignId, userId)
  if (ask === 'pending') return 'asked'
  if (ask === 'declined') return 'declined'
  return claim === 'interested' ? 'interested' : null
}

function gameOf(game: GameRow | null): Listing['game'] {
  return game ? { id: game.id, name: game.name, category: game.category } : null
}
