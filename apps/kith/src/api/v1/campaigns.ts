import type { PersonId } from '../../people.ts'
import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import type { Env } from '../../env.ts'
import { db, schema } from '../../db/index.ts'
import { circleOf, circleOfCampaign } from '../../circles/index.ts'
import { againOf, followsOf } from '../../campaigns/again.ts'
import { isGm } from '../../campaigns/roster.ts'
import { homeBase, type CampaignHome } from '../../hub/home-base.ts'
import { listingFor } from '../../hub/listings.ts'
import { isPlayingIn } from '../../hub/membership.ts'
import { agendaFor } from '../../hub/agenda.ts'
import { personFrom } from '../../hub/people.ts'
import { HOME_CIRCLE } from '../../circles/index.ts'
import { viewerIn } from './viewer.ts'
import { CampaignSessions, CampaignTable } from './campaign-table-schema.ts'
import { Agenda, Campaign, CampaignSummary, Seat, Session } from './schemas.ts'
import type { z } from '@hono/zod-openapi'

/**
 * The reads behind `/v1`'s campaigns and sessions. Each is the site's own
 * function (`src/hub/*`) read as the viewer in the row's circle, then parsed
 * through its schema, so `/v1` answers exactly its contract and nothing a hub
 * type grows later leaks out unannounced.
 */

/** Every session on your calendar, six weeks out, with your own answer. */
export async function agendaOf(
  env: Env,
  userId: PersonId,
  now: Date
): Promise<z.infer<typeof Agenda>> {
  // The home circle's clock until the dashboard spans circles (phase 11). The
  // `mine` scope keeps a row on the viewer's own seat alone and never reads
  // `organiser`, so the home circle's viewer is safe here; a wider scope would
  // need the viewer of each row's own circle.
  const viewer = await viewerIn(env, userId, HOME_CIRCLE)
  return Agenda.parse(await agendaFor(env, viewer, 'mine', now))
}

/** The campaigns you sit at or run, newest first. */
export async function campaignsOf(
  env: Env,
  userId: PersonId
): Promise<z.infer<typeof CampaignSummary>[]> {
  const rows = await db(env)
    .select({ campaign: schema.campaigns, role: schema.campaignMembers.role })
    .from(schema.campaignMembers)
    .innerJoin(schema.campaigns, eq(schema.campaignMembers.campaignId, schema.campaigns.id))
    .where(and(eq(schema.campaignMembers.userId, userId), isNull(schema.campaigns.offAt)))
    .orderBy(desc(schema.campaigns.createdAt))
    .all()
  return rows.map(({ campaign, role }) =>
    CampaignSummary.parse({
      id: campaign.id,
      circleId: circleOf(campaign),
      name: campaign.name,
      state: campaign.state,
      role
    })
  )
}

/** One campaign's home, as its page shows it to this viewer, or undefined when they may not see it. */
async function homeOf(
  env: Env,
  id: string,
  userId: PersonId | undefined,
  origin: string,
  now: Date
) {
  const viewer = await viewerIn(env, userId, await circleOfCampaign(env, id))
  return homeBase(env, id, viewer, origin, now)
}

/**
 * The campaign it was made from, to bring a character along from, and for a concluded one's GM
 * that they may play again. Nothing for most.
 */
async function around(env: Env, home: CampaignHome, userId: PersonId | undefined) {
  if (!userId) return {}
  const { id, state } = home.listing
  if (state === 'CONCLUDED')
    return (await isGm(env, id, userId)) && !(await againOf(env, id))
      ? { again: true as const }
      : {}
  const follows = await followsOf(env, id, userId)
  return follows ? { follows } : {}
}

export async function campaignOf(
  env: Env,
  id: string,
  userId: PersonId | undefined,
  origin: string,
  now: Date
): Promise<z.infer<typeof Campaign> | undefined> {
  const home = await homeOf(env, id, userId, origin, now)
  if (!home) return undefined
  return Campaign.parse({ id: home.slug, ...home, ...(await around(env, home, userId)) })
}

export async function rosterOf(
  env: Env,
  id: string,
  userId: PersonId | undefined,
  origin: string,
  now: Date
): Promise<z.infer<typeof Seat>[] | undefined> {
  const home: CampaignHome | undefined = await homeOf(env, id, userId, origin, now)
  return home ? home.roster.map(seat => Seat.parse(seat)) : undefined
}

export async function sessionsOf(
  env: Env,
  id: string,
  userId: PersonId | undefined,
  origin: string,
  now: Date
): Promise<z.infer<typeof CampaignSessions> | undefined> {
  const home = await homeOf(env, id, userId, origin, now)
  return home ? CampaignSessions.parse(home) : undefined
}

/** Both of those from one read of the campaign's home. */
export async function campaignTableOf(
  env: Env,
  id: string,
  userId: PersonId | undefined,
  origin: string,
  now: Date
): Promise<z.infer<typeof CampaignTable> | undefined> {
  const home = await homeOf(env, id, userId, origin, now)
  if (!home) return undefined
  const campaign = { id: home.slug, ...home, ...(await around(env, home, userId)) }
  return CampaignTable.parse({ campaign, sessions: home })
}

/**
 * One session and its answers, for the people playing at its table and those who run
 * its circle. Anybody else, and a session that isn't there, get undefined:
 * who said they can't make it is the table's business.
 */
export async function sessionOf(
  env: Env,
  id: string,
  userId: PersonId | undefined
): Promise<z.infer<typeof Session> | undefined> {
  if (!userId) return undefined
  const d = db(env)
  const session = await d.select().from(schema.sessions).where(eq(schema.sessions.id, id)).get()
  if (!session) return undefined

  const campaignId = session.campaignId
  if (!campaignId) return undefined
  const viewer = await viewerIn(env, userId, await circleOfCampaign(env, campaignId))
  // Seeing the table at all comes first.
  if (!(await listingFor(env, 'campaign', campaignId, viewer))) return undefined
  // At the table means playing in it: the roster, or an In seat. Not somebody
  // Interested or on the waitlist.
  if (!viewer.organiser && !(await isPlayingIn(env, 'campaign', campaignId, userId)))
    return undefined

  const answers = await d
    .select({ user: schema.users, intent: schema.attendance.intent })
    .from(schema.attendance)
    .innerJoin(schema.users, eq(schema.attendance.userId, schema.users.id))
    .where(
      and(
        eq(schema.attendance.sessionId, id),
        inArray(schema.attendance.intent, ['in', 'out', 'maybe'])
      )
    )
    .all()

  return Session.parse({
    id: session.id,
    campaignId: session.campaignId,
    number: session.number,
    title: session.title,
    startsAt: session.startsAt,
    endsAt: session.endsAt,
    state: session.state,
    location: session.location,
    note: session.note,
    attendance: answers.map(a => ({ person: personFrom(a.user), intent: a.intent }))
  })
}
