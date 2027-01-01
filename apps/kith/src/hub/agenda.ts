import { eq, inArray } from 'drizzle-orm'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { chunks } from '../db/chunks.ts'
import { db, schema } from '../db/index.ts'
import { circleZone } from '../campaigns/clock.ts'
import { agendaRead, windowAround, type AgendaOf, type AgendaRow } from '../console/agenda.ts'
import { takesIntent } from '../sessions/takes-intent.ts'
import { canSee, runsCircle, type Viewer } from './visibility.ts'
import { personFrom } from './people.ts'
import { placesOf } from '../campaigns/claims.ts'
import { keptApart } from './kept-apart.ts'
import { HOME_CIRCLE, circleOf } from '../circles/index.ts'

/**
 * The site's agenda: the console's `agendaBetween`, read as the viewer.
 *
 * The numbers are the console's and the bot's, from the one query; this file
 * only decides which rows a person sees and adds their own answer. `mine` is a
 * roster seat on the campaign, or a place while it forms. `public` adds what is listed for anyone.
 */
export interface HubAgendaRow extends Omit<AgendaRow, 'out'> {
  mine: boolean
  /** Whether they can say In / Maybe / Out: down to play, and the session still takes answers. */
  canAnswer: boolean
  /** They keep a seat but aren't down to play (`src/campaigns/ghosts.ts`): an answer would count for nothing. */
  ghost: boolean
  /** Their answer, or null for "has not said" (which is not "out"). */
  myIntent: 'in' | 'out' | 'maybe' | null
  /** They are out, and the GM already plays without them: they don't hold it up. */
  excused: boolean
  /** The circle the table belongs to. */
  circleId: string
  /** Their seat at the table: running it, playing, or none (a public row). */
  role: 'gm' | 'player' | null
  /** The names of the others who can't make it, for whoever runs it; left out for anybody else. */
  out?: string[]
}

export async function agendaFor(
  env: Env,
  viewer: Viewer,
  scope: 'mine' | 'public',
  asOf: Date,
  days = 42,
  of: AgendaOf = {}
): Promise<{ asOf: number; rows: HubAgendaRow[] }> {
  const window = windowAround(asOf, days)
  const { userId } = viewer
  const d = db(env)
  // None of the three needs another's answer, so they are asked at once.
  const [agenda, seats, places, apart] = await Promise.all([
    agendaRead(env, window.from, window.to, asOf, circleZone(env, HOME_CIRCLE), of),
    userId
      ? d
          .select({
            id: schema.campaignMembers.campaignId,
            role: schema.campaignMembers.role,
            ghost: schema.campaignMembers.ghost
          })
          .from(schema.campaignMembers)
          .where(eq(schema.campaignMembers.userId, userId))
          .all()
      : [],
    userId ? placesOf(env, userId) : [],
    // One campaign's page was shown by its listing, which asked this.
    userId && scope === 'public' && !of.campaignId ? keptApart(env, userId) : undefined
  ])
  if (agenda.rows.length === 0) return { asOf: agenda.asOf, rows: [] }

  const myCampaigns = new Map<string, 'gm' | 'player'>()
  const ghostAt = new Set<string>()
  for (const row of seats) {
    // A GM row wins over a player row for the same table.
    if (myCampaigns.get(row.id) !== 'gm')
      myCampaigns.set(row.id, row.role === 'gm' ? 'gm' : 'player')
    if (row.ghost === 1) ghostAt.add(row.id)
  }
  // A place at a table still forming is a seat at its Session 0.
  for (const { campaignId } of places) {
    if (!myCampaigns.has(campaignId)) myCampaigns.set(campaignId, 'player')
  }
  const names = await namesOf(
    env,
    agenda.rows.filter(r => myCampaigns.get(r.campaignId ?? '') === 'gm').flatMap(r => r.out)
  )

  const rows: HubAgendaRow[] = []
  for (const { out, ...row } of agenda.rows) {
    if (!row.campaignId) continue
    const mine = myCampaigns.has(row.campaignId)
    const ghost = ghostAt.has(row.campaignId)
    const campaign = agenda.campaigns.get(row.campaignId)
    const circleId = campaign ? circleOf(campaign) : HOME_CIRCLE
    const wanted =
      mine ||
      (scope === 'public' &&
        canSee(campaign?.visibility ?? 'members', viewer, mine, circleId) &&
        (!apart?.has(row.campaignId) || runsCircle(viewer, circleId)))
    if (!wanted) continue
    const answer = agenda.answers.get(row.sessionId)?.find(said => said.userId === userId)
    const role = myCampaigns.get(row.campaignId) ?? null
    // Where it meets can be somebody's home, and its note is for the party: only for its table and whoever runs its circle.
    const inIt = mine || runsCircle(viewer, circleId)
    rows.push({
      ...row,
      location: inIt ? row.location : null,
      note: inIt ? row.note : null,
      mine,
      canAnswer: mine && !ghost && takesIntent(row),
      ghost,
      myIntent: answer?.intent ?? null,
      excused: answer?.intent === 'out' && answer.excused,
      circleId,
      role,
      ...(role === 'gm'
        ? { out: out.filter(id => id !== userId).map(id => names.get(id) ?? 'Someone') }
        : {})
    })
  }
  return { asOf: agenda.asOf, rows }
}

async function namesOf(env: Env, ids: PersonId[]): Promise<Map<PersonId, string>> {
  const people = await Promise.all(
    chunks([...new Set(ids)]).map(some =>
      db(env).select().from(schema.users).where(inArray(schema.users.id, some)).all()
    )
  )
  return new Map(people.flat().map(user => [user.id, personFrom(user).name]))
}
