import type { PersonId } from '../people.ts'
import { and, asc, count, desc, eq, inArray, lte, notInArray } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { chunks } from '../db/chunks.ts'
import { db, schema } from '../db/index.ts'
import { agendaFor, type HubAgendaRow } from './agenda.ts'
import { linksOf, linksSeen, summaryOf, type PageSummary, type TableLink } from './knowledge.ts'
import { campaignCards, listingFor, type Listing } from './listings.ts'
import { isPlayingIn } from './membership.ts'
import { personFrom, type Person } from './people.ts'
import { canAct, runsCircle, type Viewer } from './visibility.ts'
import { type AfterSession, afterSession, leftAfter } from './after.ts'
import { SITE_IDS, type Site } from '../sites/index.ts'
import { type Played, charactersOn } from '../sites/characters.ts'
import { playedBy } from '../logs/own-recap.ts'
import { withoutLinks } from '../wiki-words.ts'
import { type Reader, wikiAsIs, wordsFor } from './wiki-pages.ts'

/**
 * Every game's home base, at `/campaigns/<slug>`.
 *
 * There are only ever a handful of games, so the site is a hub of them rather
 * than a place to go looking. A game is a campaign (a one-shot is a campaign of
 * one session), slugged by its id: the table, its roster of players and
 * characters, and its next sessions. Visibility is never decided here: every
 * campaign goes through `listingFor`, which goes through `canSee`.
 */

/** How far ahead a home base looks for sessions. */
const HORIZON_DAYS = 120

/** One seat at a table: a person (when the viewer may see who) and who they play. */
export interface Seat {
  /**
   * Null unless the viewer is on the table or an organiser: anyone else sees the
   * characters, not the people. A campaign's GM is always shown, as the listing's
   * lead already is.
   */
  person: Person | null
  character: string | null
  /** The character's sheet: the player's own link, or the words table's. Null wherever `person` is, but on your own. */
  sheetUrl: string | null
  /** This seat is the viewer's own, and its character theirs to write. */
  mine: boolean
  /** On the viewer's own: the game site its character is from, or was saved from. */
  characterSite?: Site
  /** The game site anybody's is from. Kith's own to know: the API leaves it out. */
  characterFrom?: Site
  /** The game site that couldn't say whom they play just now, by its name. */
  characterAway?: string
  /** It couldn't say whether this one's sheet is still shared. Kith's own to know too. */
  sheetAway?: true
  /** Held by a signup while the campaign forms, not yet on its roster. */
  signup?: true
  role: 'gm' | 'player'
  /** `in` is on the table; `waitlisted` is queued behind capacity. */
  state: 'in' | 'waitlisted'
}

export interface CampaignHome {
  kind: 'campaign'
  slug: string
  listing: Listing
  member: boolean
  canEdit: boolean
  /** The roster once it runs; the signups while it forms. GMs first. */
  roster: Seat[]
  upcoming: HubAgendaRow[]
  /** The one being played right now, begun and not over yet. */
  underway: HubAgendaRow | null
  /** One whose time came while it was on hold, until its end: a table may be playing it all the same. */
  held: HubAgendaRow | null
  /**
   * The sessions already played, newest first, each with its episode name if
   * it has one. Empty signed out: the public page says nothing about when.
   * Signed in, it goes wherever the upcoming sessions already go.
   */
  past: PastSession[]
  /** The last session, until the next, for the people in it. */
  after: AfterSession | null
  /** The viewer may name past sessions: the table's GM, or an organiser. */
  canName: boolean
  /** The viewer's own subscribable feed of this game; null signed out, or when the feed would refuse them. */
  calendarUrl: string | null
  links: TableLink[]
  pages: PageSummary[]
}

/** One evening already played, as the game page lists it. */
export interface PastSession {
  sessionId: string
  /** Session number within the campaign, when it has one. Display only. */
  number: number | null
  startsAt: number
  /** The episode's name, given afterwards. */
  title: string | null
  /**
   * What was written about it, the GM's before the players' own and each oldest first; only for
   * those at the table or running its circle.
   */
  recaps: Recap[]
  /** The viewer played it and has written nothing about it yet. */
  mayRecap: boolean
}

/** One recap of a session: who wrote it and their words. */
export interface Recap {
  id: number
  author: Person
  /** With `[[links]]` to the campaign's wiki, for the site's own pages; plain words elsewhere. */
  body: string
  writtenAt: number
  /** A player's own, not its GM's. */
  byPlayer: boolean
  /** The viewer wrote it. */
  mine: boolean
}

/** Enough for years of a fortnightly game, without letting one page grow forever. */
const PAST_LIMIT = 200

export type HomeBase = CampaignHome

/** A card on the `/campaigns` hub. */
export interface GameSummary {
  kind: 'campaign'
  slug: string
  name: string
  /** The campaign's state. */
  state: string
  /** "Daggerheart". */
  label: string | null
  tagline: string | null
  /** The longer description, in Markdown: what the slideshow shows under the tagline. */
  pitch: string | null
  imageUrl: string | null
  /** A campaign's logo, worn on its card over the image. */
  logoUrl: string | null
  lead: Person | null
  /** The game's theme: a link or uploaded file, played only when someone asks. */
  soundUrl: string | null
  /** How many players the roster holds. */
  players: number
  capacity: number | null
  /** Unix seconds of the next session, if one is on the calendar. */
  next: number | null
  /** How many sessions a concluded campaign of the viewer's played. Null for any other. */
  played: number | null
  /** The viewer is on it: roster or signup. */
  mine: boolean
  /** Unix seconds of the viewer's ask to join, while nobody has answered it. */
  askedAt: number | null
  /** The viewer is a GM of it. */
  runs: boolean
  /** Takes signups right now: a FORMING campaign. */
  open: boolean
}

export async function homeBase(
  env: Env,
  slug: string,
  viewer: Viewer,
  origin: string,
  now = new Date(),
  /** Leave links to the wiki in its recaps: for the site's own pages, which draw them. */
  wikiLinks = false
): Promise<HomeBase | undefined> {
  // The listing first: what comes after waits on it. The rest needs only the address, so it is
  // asked beside it, and whoever may not see the campaign hears that without waiting for it.
  const listing = listingFor(env, 'campaign', slug, viewer)
  const asked = askedOf(env, slug, viewer, origin, now)
  asked.catch(() => {})
  const campaign = await listing
  return campaign ? campaignHome(env, campaign, viewer, asked, wikiLinks, origin) : undefined
}

/** What a home base reads that its listing has no say in. Nobody is shown any of it before `listingFor`. */
const askedOf = (env: Env, id: string, viewer: Viewer, origin: string, now: Date) =>
  Promise.all([
    agendaFor(env, viewer, 'public', now, HORIZON_DAYS, { campaignId: id, underway: true }),
    calendarUrlFor(env, viewer, origin, id),
    rosterAt(env, id),
    linksOf(env, 'campaign', id),
    viewer.userId ? playedAt(env, id, now, viewer.userId) : undefined
  ])

/**
 * The viewer's own feed URL for one campaign, from their feed token, offered
 * only to the players in it (`isPlayingIn`). Everyone else, organisers
 * included, gets no link.
 */
async function calendarUrlFor(
  env: Env,
  viewer: Viewer,
  origin: string,
  id: string
): Promise<string | null> {
  if (!viewer.userId) return null
  const [playingIn, holder] = await Promise.all([
    isPlayingIn(env, 'campaign', id, viewer.userId),
    db(env)
      .select({ feedToken: schema.users.feedToken })
      .from(schema.users)
      .where(eq(schema.users.id, viewer.userId))
      .get()
  ])
  if (!playingIn || !holder) return null
  return `${origin}/ics/${encodeURIComponent(holder.feedToken)}/campaign/${encodeURIComponent(id)}.ics`
}

/**
 * Whether to offer the rename control: `canAct` on the campaign's circle, as
 * the write itself asks (`canNameSessionsOf`), but without asking Discord for
 * a role on every page view. The site's cached organiser flag stands in for
 * the role on `HOME_CIRCLE`'s campaigns.
 */
async function mayName(
  env: Env,
  campaignId: string,
  circleId: string,
  viewer: Viewer
): Promise<boolean> {
  if (!viewer.userId) return false
  if (runsCircle(viewer, circleId)) return true
  return canAct(env, viewer.userId, { circleId, campaignId })
}

/** Whether a session whose time has come is still on, held up or not. */
const on = (row: HubAgendaRow): boolean => row.state !== 'CANCELLED' && row.state !== 'PLAYED'

/** Whether a session whose time has come is being played. */
const playing = (row: HubAgendaRow): boolean => !row.inJeopardy && on(row)

/**
 * What does not need another's answer is asked at once: each read crosses to
 * the database's region and back, so one after another they kept a GM in
 * Europe waiting three seconds.
 */
async function campaignHome(
  env: Env,
  listing: Listing,
  viewer: Viewer,
  asked: ReturnType<typeof askedOf>,
  wikiLinks: boolean,
  origin: string
): Promise<CampaignHome> {
  const circleId = listing.circle.id
  const runs = runsCircle(viewer, circleId)
  const [[{ asOf, rows }, calendarUrl, seats, links, played], canName, wiki] = await Promise.all([
    asked,
    mayName(env, listing.id, circleId, viewer),
    viewer.userId ? wikiAsIs(env, { id: listing.id, circleId }, viewer.userId) : undefined
  ])
  // Who counts as "the people on it" for `members` visibility: its roster and its signups, whoever is
  // waitlisted among them. Not somebody only Interested, whom nobody has let in (Jrvs, 2026-12-22).
  const member = [
    ...seats.members.map(seat => seat.member),
    ...seats.claims.map(claim => claim.signup)
  ].some(row => row.userId === viewer.userId)
  const underway = rows.find(row => row.startsAt < asOf && playing(row))
  const held = rows.find(row => row.startsAt < asOf && row.inJeopardy && on(row))
  // One that starts this second is still to come, as on every calendar here.
  const upcoming = rows.filter(row => row.startsAt >= asOf)
  const past =
    viewer.userId && played
      ? pastSessions(played, member || runs, viewer.userId, wikiLinks, wiki)
      : []
  return {
    kind: 'campaign',
    slug: listing.id,
    listing,
    member,
    canEdit: runs,
    roster: seatsOf(seats, listing, runs || member, viewer.userId),
    upcoming,
    // Nobody is asked about a session they are in the middle of: a late Out would put it on hold.
    underway: underway ? { ...underway, canAnswer: false } : null,
    held: held ? { ...held, canAnswer: false } : null,
    past,
    after:
      member && played && !underway && !held
        ? afterSession(played.played, {
            state: listing.state,
            past,
            upcoming,
            page: `${origin}/campaigns/${encodeURIComponent(listing.id)}`
          })
        : null,
    canName,
    calendarUrl,
    links: linksSeen(links, viewer, member, circleId),
    pages: wiki?.pages.map(summaryOf) ?? []
  }
}

/** A session that began by then and wasn't called off or left on hold (`wasPlayed` in src/sessions/title.ts). */
const happened = (nowUnix: number) =>
  and(
    notInArray(schema.sessions.state, ['CANCELLED', 'JEOPARDY']),
    lte(schema.sessions.startsAt, nowUnix)
  )

/** How many sessions each of these campaigns has played, by its id. */
async function playedIn(env: Env, ids: string[], now: Date): Promise<Map<string, number>> {
  const nowUnix = Math.floor(now.getTime() / 1000)
  const rows = await Promise.all(
    chunks(ids).map(some =>
      db(env)
        .select({ id: schema.sessions.campaignId, n: count() })
        .from(schema.sessions)
        .where(and(inArray(schema.sessions.campaignId, some), happened(nowUnix)))
        .groupBy(schema.sessions.campaignId)
        .all()
    )
  )
  return new Map(rows.flat().flatMap(row => (row.id === null ? [] : [[row.id, row.n] as const])))
}

/**
 * Every session of the campaign that has started and was not called off or
 * left in JEOPARDY (`wasPlayed` in src/sessions/title.ts), newest first. A session the clock
 * has not yet marked PLAYED still counts once it has begun: the evening happened, and its GM may want to name it that night.
 */
async function playedAt(env: Env, campaignId: string, now: Date, viewer: PersonId) {
  const { sessionLogs, sessions, users } = schema
  const d = db(env)
  const nowUnix = Math.floor(now.getTime() / 1000)
  const began = and(eq(sessions.campaignId, campaignId), happened(nowUnix))
  const [played, logs, mayWrite] = await Promise.all([
    d
      .select({
        sessionId: sessions.id,
        number: sessions.number,
        startsAt: sessions.startsAt,
        title: sessions.title,
        after: leftAfter(nowUnix, viewer)
      })
      .from(sessions)
      .innerJoin(schema.campaigns, eq(schema.campaigns.id, sessions.campaignId))
      .where(began)
      .orderBy(desc(sessions.startsAt))
      .limit(PAST_LIMIT)
      .all(),
    d
      .select({ log: sessionLogs, user: users })
      .from(sessionLogs)
      .innerJoin(sessions, eq(sessions.id, sessionLogs.sessionId))
      .innerJoin(users, eq(sessionLogs.author, users.id))
      .where(began)
      .orderBy(asc(sessionLogs.byPlayer), asc(sessionLogs.createdAt), asc(sessionLogs.id))
      .all(),
    playedBy(env, campaignId, viewer)
  ])
  return { played, logs, mayWrite }
}

/** Those sessions as the viewer may read them: their recaps are for the table and whoever runs its circle. */
function pastSessions(
  read: Awaited<ReturnType<typeof playedAt>>,
  withRecaps: boolean,
  viewer: PersonId,
  wikiLinks: boolean,
  wiki: Reader | undefined
): PastSession[] {
  const { played } = read
  const logs = withRecaps ? read.logs : []
  const mayWrite = withRecaps ? read.mayWrite : new Set<string>()
  const words = (body: string, mine: boolean) => {
    if (!wikiLinks || !wiki) return withoutLinks(body)
    return mine ? body : wordsFor(wiki, body)
  }
  return played.map(({ after: _, ...session }) => ({
    ...session,
    mayRecap:
      mayWrite.has(session.sessionId) &&
      !logs.some(row => row.log.sessionId === session.sessionId && row.log.author === viewer),
    recaps: logs
      .filter(row => row.log.sessionId === session.sessionId)
      .map(row => ({
        id: row.log.id,
        author: personFrom(row.user),
        body: words(row.log.body, row.log.author === viewer),
        writtenAt: row.log.createdAt,
        byPlayer: row.log.byPlayer === 1,
        mine: row.log.author === viewer
      }))
  }))
}

/** Who is in a campaign, and who each plays: the party as every page of it shows it. */
export async function campaignRoster(
  env: Env,
  listing: Pick<Listing, 'id' | 'state'>,
  showPeople: boolean,
  viewerId: string | undefined
): Promise<Seat[]> {
  return seatsOf(await rosterAt(env, listing.id), listing, showPeople, viewerId)
}

/** Everybody on its roster or signed up, and who plays whom, as the rows and its game sites say it. */
async function rosterAt(env: Env, campaignId: string) {
  const d = db(env)
  const { campaignMembers, signups, users } = schema
  // A character is its game site's to say, where the campaign has one, or the player's own from this page.
  const [members, claims, now] = await Promise.all([
    d
      .select({ member: campaignMembers, user: users })
      .from(campaignMembers)
      .innerJoin(users, eq(campaignMembers.userId, users.id))
      .where(eq(campaignMembers.campaignId, campaignId))
      .orderBy(asc(campaignMembers.joinedAt))
      .all(),
    d
      .select({ signup: signups, user: users })
      .from(signups)
      .innerJoin(users, eq(signups.userId, users.id))
      .where(
        and(
          eq(signups.targetType, 'campaign_forming'),
          eq(signups.targetId, campaignId),
          inArray(signups.state, ['in', 'waitlisted'])
        )
      )
      .orderBy(asc(signups.createdAt))
      .all(),
    charactersOn(env, campaignId)
  ])
  return { members, claims, now }
}

/** The party of those rows, as this viewer may see it. */
function seatsOf(
  { members, claims, now }: Awaited<ReturnType<typeof rosterAt>>,
  listing: Pick<Listing, 'state'>,
  showPeople: boolean,
  viewerId: string | undefined
): Seat[] {
  // A ghost keeps the seat only in the GM's roster: the table's page never shows one.
  const seatOf = (
    row: typeof schema.campaignMembers.$inferSelect | typeof schema.signups.$inferSelect,
    user: typeof schema.users.$inferSelect,
    role: Seat['role']
  ) => {
    const person = showPeople || role === 'gm' ? personFrom(user) : null
    // One a GM played before they ran it is kept, not shown: they may play again one day.
    const played: Played = role === 'gm' ? { name: null, sheetUrl: null } : now.of(user.id, row)
    const { name: character, sheetUrl } = played
    const mine = viewerId !== undefined && row.userId === viewerId && role === 'player'
    const savedFrom =
      played.site ?? (character ? SITE_IDS.find(site => site === row.characterSite) : undefined)
    return {
      person,
      character,
      // A sheet can say whose it is, which is the table's to know.
      sheetUrl: showPeople || mine ? sheetUrl : null,
      mine,
      ...(mine && savedFrom ? { characterSite: savedFrom } : {}),
      ...(savedFrom ? { characterFrom: savedFrom } : {}),
      ...(played.away ? { characterAway: played.away } : {}),
      ...(played.sheetAway ? { sheetAway: true as const } : {}),
      role
    }
  }
  const seats: Seat[] = members
    .filter(({ member }) => member.ghost === 0)
    .map(({ member, user }) => ({
      ...seatOf(member, user, member.role),
      state: 'in'
    }))

  // While it forms, the people who have said they want in are the table so far.
  if (listing.state === 'FORMING') {
    const onRoster = new Set(members.map(m => m.member.userId))
    for (const { signup, user } of claims) {
      if (onRoster.has(signup.userId)) continue
      seats.push({
        ...seatOf(signup, user, 'player'),
        signup: true,
        state: signup.state as Seat['state']
      })
    }
  }

  // GMs first, then the table, then anyone queued.
  const rank = (s: Seat) => (s.role === 'gm' ? 0 : s.state === 'in' ? 1 : 2)
  return seats.sort((a, b) => rank(a) - rank(b))
}

/**
 * The hub: every campaign the viewer may see. Concluded campaigns come last so
 * their pages are still one click away.
 */
export async function gamesFor(
  env: Env,
  viewer: Viewer,
  now = new Date(),
  circleId?: string
): Promise<GameSummary[]> {
  const [agenda, campaigns] = await Promise.all([
    agendaFor(env, viewer, 'public', now, HORIZON_DAYS),
    campaignCards(env, viewer)
  ])
  const nextFor = (campaignId: string) =>
    agenda.rows.find(r => r.campaignId === campaignId && r.state !== 'CANCELLED')?.startsAt ?? null

  const played = await playedIn(
    env,
    campaigns
      .filter(({ card, member }) => member && card.state === 'CONCLUDED')
      .map(c => c.card.id),
    now
  )

  const out = campaigns
    // One circle's games, for its public page; every circle's otherwise.
    .filter(({ card }) => circleId === undefined || card.circle.id === circleId)
    .map(
      ({ card, member, gm, askedAt }): GameSummary => ({
        kind: 'campaign',
        slug: card.id,
        name: card.name,
        state: card.state,
        label: card.system ?? null,
        tagline: card.tagline,
        pitch: card.pitch,
        imageUrl: card.heroUrl ?? card.logoUrl,
        logoUrl: card.heroUrl ? card.logoUrl : null,
        lead: card.lead,
        soundUrl: card.soundUrl,
        players: card.taken,
        capacity: card.capacity,
        next: nextFor(card.id),
        played: member && card.state === 'CONCLUDED' ? (played.get(card.id) ?? 0) : null,
        // In it: not one they are only interested in, asked to join, or were told not this time by.
        mine: member,
        askedAt,
        runs: gm,
        open: card.open
      })
    )

  const rank = (g: GameSummary) => (g.state === 'CONCLUDED' ? 1 : 0)
  return out.sort((a, b) => rank(a) - rank(b))
}
