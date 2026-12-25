import { takesSql } from '../campaigns/seats-taken.ts'
import { type SQL, and, asc, eq, inArray, ne, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { chunks } from '../db/chunks.ts'
import { db, schema } from '../db/index.ts'
import { circleOf } from '../circles/index.ts'
import { signedUpTo } from '../campaigns/claims.ts'
import { circleZones } from '../campaigns/clock.ts'
import { nextEvening } from '../campaigns/recurrence.ts'
import type { Visibility } from '../db/schema.ts'
import { personFrom, type Person } from './people.ts'
import { canSee, runsCircle, type Viewer } from './visibility.ts'
import { isQuiet } from '../circles/own.ts'
import { wordsOfCampaigns } from '../cms/game-words.ts'
import { siteVisibility } from '../projection/staging.ts'
import { asksOf } from '../campaigns/join-requests.ts'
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
  /** On a break, the day it comes back by itself: YYYY-MM-DD in its own zone. */
  backOn: string | null
  /** The circle whose table it is: on the hub, every circle's tables are listed together. */
  circle: { id: string; name: string; slug: string | null }
}

type CampaignRow = typeof schema.campaigns.$inferSelect
type GameRow = typeof schema.games.$inferSelect

/** Every campaign accepting signups that the viewer may see: not a running one with no seat free. */
export async function openListings(env: Env, viewer: Viewer): Promise<Listing[]> {
  const rows = await campaignRows(
    env,
    and(eq(schema.campaigns.acceptingSignups, 1), ne(schema.campaigns.state, 'CONCLUDED'))
  )
  return listed(
    env,
    (await seenRows(env, rows, viewer)).filter(row => row.open),
    viewer
  )
}

/** One listing, for its splash page. Undefined is both "no such thing" and "not yours to see". */
export async function listingFor(
  env: Env,
  _kind: Listing['kind'],
  id: string,
  viewer: Viewer
): Promise<Listing | undefined> {
  const rows = await campaignRows(env, eq(schema.campaigns.id, id))
  const [listing] = await listed(env, await seenRows(env, rows, viewer), viewer)
  return listing
}

/** Every campaign the viewer may see, for the hub: a listing without its Discord links. */
export async function campaignCards(env: Env, viewer: Viewer): Promise<SeenCampaign[]> {
  return cardsOf(env, await seenRows(env, await campaignRows(env), viewer), viewer)
}

type Row = { campaign: CampaignRow; game: GameRow | null }

function campaignRows(env: Env, which?: SQL): Promise<Row[]> {
  return db(env)
    .select({ campaign: schema.campaigns, game: schema.games })
    .from(schema.campaigns)
    .leftJoin(schema.games, eq(schema.campaigns.gameId, schema.games.id))
    .where(which)
    .orderBy(asc(schema.campaigns.name))
    .all()
}

/** One campaign the viewer may see, and where they stand in it. */
export interface SeenCampaign {
  card: Omit<Listing, 'invite' | 'channelUrl'>
  /** On its roster, signed up or waitlisted: the answer `isMemberOf` gives. */
  member: boolean
  /** A GM of it. */
  gm: boolean
  /** Unix seconds of their ask to join, while nobody has answered it. */
  askedAt: number | null
  channelId: string | null
  guildId: string | null
}

/**
 * The rows the viewer may see, as they see them. Read for all of them at once,
 * never a campaign at a time: each read crosses to the database's region and
 * back, so a list that asked row by row kept the home waiting eight seconds
 * (`test/list-reads.test.ts`).
 */
async function seenRows(env: Env, all: Row[], viewer: Viewer) {
  // Switched off with its GM's account: nobody's to see until they are back.
  const rows = all.filter(({ campaign }) => campaign.offAt === null)
  if (rows.length === 0) return []
  const d = db(env)
  const { campaignMembers, campaigns, signups, users } = schema
  const { userId } = viewer
  const groups = chunks(rows.map(({ campaign }) => campaign.id))
  const [allClaims, allMembers, rooms, asks] = await Promise.all([
    Promise.all(
      groups.map(ids =>
        d
          .select({ campaignId: signups.targetId, userId: signups.userId, state: signups.state })
          .from(signups)
          .where(
            and(
              eq(signups.targetType, 'campaign_forming'),
              inArray(signups.targetId, ids),
              inArray(signups.state, ['in', 'waitlisted', 'interested'])
            )
          )
          .all()
      )
    ),
    Promise.all(
      groups.map(ids =>
        d
          .select({ member: campaignMembers, user: users })
          .from(campaignMembers)
          .innerJoin(users, eq(campaignMembers.userId, users.id))
          .where(inArray(campaignMembers.campaignId, ids))
          .all()
      )
    ),
    // Its own limit, or a lower one of a game site it is linked to.
    Promise.all(
      groups.map(ids =>
        d
          .select({
            id: campaigns.id,
            takes: sql<number | null>`${sql.raw(takesSql('campaigns.id'))}`
          })
          .from(campaigns)
          .where(inArray(campaigns.id, ids))
          .all()
      )
    ),
    userId ? asksOf(env, userId) : undefined
  ])
  const claimsOf = groupedBy(allClaims.flat(), claim => claim.campaignId)
  const membersOf = groupedBy(allMembers.flat(), ({ member }) => member.campaignId)
  const takes = new Map(rooms.flat().map(room => [room.id, room.takes]))

  return rows.flatMap(({ campaign, game }) => {
    const claims = claimsOf.get(campaign.id) ?? []
    const members = membersOf.get(campaign.id) ?? []
    const mineClaim = claims.find(c => c.userId === userId)
    const mySeat = members.find(({ member }) => member.userId === userId)?.member
    // The same answer isMemberOf gives: whoever is only Interested is not in it.
    const member =
      mySeat !== undefined || (mineClaim !== undefined && mineClaim.state !== 'interested')
    const visibility = siteVisibility(campaign.visibility, campaign.staging)
    if (!canSee(visibility, viewer, member, circleOf(campaign))) return []
    const forming = campaign.state === 'FORMING'
    const capacity = takes.get(campaign.id) ?? null
    const signedUp = signedUpTo(
      members.map(row => row.member),
      forming ? claims : []
    )
    const full = capacity !== null && signedUp.size >= capacity
    return [
      {
        campaign,
        game,
        claims,
        members,
        member,
        capacity,
        signedUp,
        gm: mySeat?.role === 'gm',
        ask: asks?.get(campaign.id),
        // Once it has started there is no queue, nor interest to take back: whoever was left out asks.
        claim: forming ? mineClaim?.state : undefined,
        // A full one still forming keeps a waitlist; once it runs, there is no seat to ask for.
        open:
          campaign.acceptingSignups === 1 && campaign.state !== 'CONCLUDED' && (forming || !full)
      }
    ]
  })
}

type SeenRow = Awaited<ReturnType<typeof seenRows>>[number]

/** What a campaign's card says of it, for each of these. */
async function cardsOf(env: Env, seen: SeenRow[], { userId }: Viewer): Promise<SeenCampaign[]> {
  if (seen.length === 0) return []
  const { circles } = schema
  const circleIds = [...new Set(seen.map(({ campaign }) => circleOf(campaign)))]
  // None needs another's answer, so they are asked at once (`campaignHome`).
  const [circleRows, words, zones] = await Promise.all([
    Promise.all(
      chunks(circleIds).map(ids =>
        db(env)
          .select({
            id: circles.id,
            name: circles.name,
            slug: circles.slug,
            staging: circles.staging,
            guildId: circles.guildId
          })
          .from(circles)
          .where(inArray(circles.id, ids))
          .all()
      )
    ),
    // Its words come from its words entry, or D1's older copy until it has one (docs/CMS.md).
    wordsOfCampaigns(
      env,
      seen.map(({ campaign }) => campaign)
    ),
    circleZones(
      env,
      seen
        .filter(({ campaign }) => campaign.intervalWeeks !== null && campaign.timezone === null)
        .map(({ campaign }) => circleOf(campaign))
    )
  ])
  const circleById = new Map(circleRows.flat().map(circle => [circle.id, circle]))

  return seen.map(row => {
    const { campaign, claims, members, member, signedUp, ask } = row
    const circleId = circleOf(campaign)
    const circle = circleById.get(circleId)
    // Somebody on its roster is past the queue, and past being only interested.
    const waiting = claims.filter(c => !members.some(seat => seat.member.userId === c.userId))
    const lead = members.find(seat => seat.member.role === 'gm')
    return {
      card: {
        kind: 'campaign',
        id: campaign.id,
        name: campaign.name,
        state: campaign.state,
        visibility: campaign.visibility,
        open: row.open,
        game: gameOf(row.game),
        ...words.get(campaign.id)!,
        lead: lead ? personFrom(lead.user) : null,
        capacity: row.capacity,
        // While forming, the roster's players and the signups; once it runs, the roster.
        taken: signedUp.size,
        waitlist: waiting.filter(c => c.state === 'waitlisted').length,
        interested: waiting.filter(c => c.state === 'interested').length,
        when: {
          startsAt:
            campaign.intervalWeeks === null
              ? campaign.recurrenceAnchor
              : (nextEvening(campaign, campaign.timezone ?? zones(circleId))?.startsAt ?? null),
          endsAt: null,
          intervalWeeks: campaign.intervalWeeks
        },
        where: campaign.locationType === 'voice' ? 'voice' : null,
        mine: standing(userId, row.claim, signedUp, ask?.state),
        held: false,
        backOn: campaign.backOn,
        circle: {
          id: circleId,
          name: circle && !isQuiet(circle) ? circle.name : '',
          // A test circle has no public page, and one nobody named has none to go to.
          slug: circle?.staging === 0 && !isQuiet(circle) ? circle.slug : null
        }
      },
      member,
      gm: row.gm,
      askedAt: !member && ask?.state === 'pending' ? ask.askedAt : null,
      channelId: campaign.discordChannelId,
      guildId: circle?.guildId ?? null
    }
  })
}

/** The listings of these: each its card, and what the viewer may reach in Discord. */
async function listed(env: Env, seen: SeenRow[], viewer: Viewer): Promise<Listing[]> {
  const [cards, invites] = await Promise.all([
    cardsOf(env, seen, viewer),
    invitesFor(env, seen, viewer)
  ])
  return cards.map(({ card, member, channelId, guildId }) => ({
    ...card,
    invite: member && card.state !== 'CONCLUDED' ? (invites.get(card.circle.id) ?? null) : null,
    // Its channel, for whoever is in it or runs its circle: a game site reads it through the gateway to post a linked
    // table's rolls there.
    channelUrl:
      member || runsCircle(viewer, card.circle.id) ? channelLink(channelId, guildId) : null
  }))
}

/**
 * The viewer's invite to each circle they are in a live campaign of, made afresh when the
 * last one ran out: asked once for a circle, however many of its campaigns they are in.
 */
async function invitesFor(
  env: Env,
  seen: SeenRow[],
  { userId }: Viewer
): Promise<Map<string, string | null>> {
  if (!userId) return new Map()
  const theirs = seen.filter(row => row.member && row.campaign.state !== 'CONCLUDED')
  const circleIds = [...new Set(theirs.map(row => circleOf(row.campaign)))]
  return new Map(
    await Promise.all(
      circleIds.map(
        async id => [id, (await serverStatusFor(env, userId, id)).invite] as [string, string | null]
      )
    )
  )
}

/** Where the viewer stands: a place first, then an ask of theirs, then only being Interested. */
function standing(
  userId: PersonId | undefined,
  claim: string | undefined,
  signedUp: ReadonlySet<PersonId>,
  ask: string | undefined
): Listing['mine'] {
  if (!userId) return null
  if (signedUp.has(userId)) return 'in'
  if (claim === 'waitlisted') return 'waitlisted'
  if (ask === 'pending') return 'asked'
  if (ask === 'declined') return 'declined'
  return claim === 'interested' ? 'interested' : null
}

function groupedBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const group = groups.get(key(item))
    if (group) group.push(item)
    else groups.set(key(item), [item])
  }
  return groups
}

function gameOf(game: GameRow | null): Listing['game'] {
  return game ? { id: game.id, name: game.name, category: game.category } : null
}
