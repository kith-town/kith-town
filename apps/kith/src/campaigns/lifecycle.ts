import type { PersonId } from '../people.ts'
import { and, eq, gt, notInArray, sql } from 'drizzle-orm'
import { keepJob } from '../site-characters.ts'
import { placeJob } from '../jobs/place.ts'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { hasPlace } from './claims.ts'
import { dropLostAnswers, firstFreeEvening, settleUpcoming } from './starting.ts'
import { restNotice } from './rest-notice.ts'
import { circleOf } from '../circles/index.ts'
import { unusedInvites } from '../hub/server-invite.ts'
import { dayOfClock, dayOfJob } from '../attendance/day-of.ts'
import { type ArmedJob, rearmStatement } from '../jobs/arm.ts'

/**
 * `FORMING → RUNNING ⇄ HIATUS → CONCLUDED`, or straight to its end, and nothing else.
 *
 * One function, one edge map, and an `audit_log` row written in the same batch
 * as the state change — so there is no way to move a campaign without leaving
 * the record of who moved it. The console calls this; so does anything else that
 * ever needs to. It is the only place `campaigns.state` is written.
 *
 * Two absences in the map are the enforcement, not oversights:
 *
 * - **RUNNING → FORMING is missing.** Starting a campaign turns its signups into its
 *   roster, and nothing turns them back. It closes nothing: whether people may
 *   ask to join is its GM's switch (`accepting_signups`), whatever state it is in.
 * - **CONCLUDED has no outgoing edges.** It is terminal. A campaign that comes
 *   back is a new campaign with its own numbering, which is the honest thing for
 *   `first_session_number` to describe.
 */
export type CampaignState = (typeof schema.campaigns.$inferSelect)['state']

const EDGES: Record<CampaignState, readonly CampaignState[]> = {
  FORMING: ['RUNNING', 'CONCLUDED'],
  RUNNING: ['HIATUS', 'CONCLUDED'],
  HIATUS: ['RUNNING', 'CONCLUDED'],
  CONCLUDED: []
}

export class IllegalTransition extends Error {
  readonly from: CampaignState
  readonly to: CampaignState

  constructor(campaignId: string, from: CampaignState, to: CampaignState) {
    super(`campaign ${campaignId} cannot go ${from} → ${to}`)
    this.name = 'IllegalTransition'
    this.from = from
    this.to = to
  }
}

export interface TransitionResult {
  from: CampaignState
  to: CampaignState
  /** False when the campaign was already there: nothing written, nothing logged. */
  changed: boolean
  /** Signups turned into roster members by this transition. */
  membersAdded: number
  /** Who of them weren't on its roster before: their Discord ids. */
  joined: string[]
}

/**
 * `actor` is the Discord id of whoever asked, or null for the clock. Null is not
 * a fallback for "we did not bother to find out" — it is the honest answer when
 * the materialiser or a reminder acts, because they act on nobody's behalf.
 */
export async function transition(
  env: Env,
  campaignId: string,
  to: CampaignState,
  actor: PersonId | null = null,
  /** For a break, the day it comes back by itself (`break.ts`); null for when its GM says. */
  backOn: string | null = null
): Promise<TransitionResult> {
  const d = db(env)
  const campaign = await d
    .select()
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, campaignId))
    .get()

  if (!campaign) throw new Error(`no campaign ${campaignId}`)
  const from = campaign.state

  // Already there. A double-click is not an error, and it is not history either:
  // an audit row saying RUNNING → RUNNING is noise in the one log that has to
  // stay readable.
  if (from === to) return { from, to, changed: false, membersAdded: 0, joined: [] }

  if (!EDGES[from].includes(to)) throw new IllegalTransition(campaignId, from, to)

  // Who joins is read outside the batch, and written inside it: a roster half-converted
  // by a crash is worse than one read a moment before it was written.
  // Whoever signed up is its party from then on, also where it ends before a regular session.
  const formed = from === 'FORMING'
  const starting = formed && to === 'RUNNING'
  const joining = formed ? await accepted(env, campaignId) : []
  const firstEvening = starting ? await firstFreeEvening(env, campaign) : undefined
  // Who of them the roster doesn't hold yet: somebody already on it (a GM put
  // there by hand) stays as they are, below, and so isn't newly joined.
  const onRoster = new Set(
    joining.length === 0
      ? []
      : (
          await d
            .select({ userId: schema.campaignMembers.userId })
            .from(schema.campaignMembers)
            .where(eq(schema.campaignMembers.campaignId, campaignId))
            .all()
        ).map(row => row.userId)
  )

  const moved = d
    .update(schema.campaigns)
    .set({
      state: to,
      backOn: to === 'HIATUS' ? backOn : null,
      ...(firstEvening === undefined ? {} : { recurrenceAnchor: firstEvening }),
      updatedAt: sql`(unixepoch())`
    })
    .where(eq(schema.campaigns.id, campaignId))

  const logged = d.insert(schema.auditLog).values({
    id: crypto.randomUUID(),
    actorUserId: actor,
    action: 'campaign.transition',
    targetType: 'campaign',
    targetId: campaignId,
    detail: {
      before: from,
      after: to,
      membersAdded: joining.length,
      ...(to === 'HIATUS' && backOn ? { backOn } : {})
    }
  })

  const { joinRequests, signups: claims } = schema
  const queue = and(
    eq(claims.targetType, 'campaign_forming'),
    eq(claims.targetId, campaignId),
    eq(claims.state, 'waitlisted')
  )
  const seated = sql`EXISTS (SELECT 1 FROM campaign_members m WHERE m.campaign_id = ${campaignId} AND m.user_id = ${claims.userId})`
  const queued = formed
    ? await d
        .select({ userId: claims.userId })
        .from(claims)
        .where(
          and(
            queue,
            // Put on the roster since: they have their seat.
            sql`NOT ${seated}`
          )
        )
        .all()
    : []
  // The queue ends as it starts or concludes: whoever was in it asks for a seat like anybody else.
  const unqueued = d
    .update(claims)
    .set({ state: 'out', updatedAt: sql`(unixepoch())` })
    .where(
      and(
        queue,
        sql`(${claims.userId} IN (SELECT value FROM json_each(${JSON.stringify(queued.map(row => row.userId))}))
          OR ${seated})`
      )
    )
  // Kept as waiting, whoever queued a moment ago too: their place, settled, tells them (`placeSettled`),
  // as it does somebody who queues while this is written.
  const remembered = queued.map(({ userId }) =>
    d
      .insert(joinRequests)
      .values({
        id: crypto.randomUUID(),
        campaignId,
        userId,
        state: 'approved',
        place: 'waitlisted',
        decidedAt: sql`(unixepoch())`
      })
      .onConflictDoNothing()
  )
  const cleared = formed ? [...remembered, unqueued, ...dropLostAnswers(env, campaignId)] : []

  // In the same batch, so a table can't stop with its sessions still announced.
  const newcomers = joining.map(signup => signup.userId).filter(userId => !onRoster.has(userId))
  const rearmed = [
    ...(await upcomingJobs(env, campaign, to)),
    // Its sites are asked who played whom, for good.
    ...(to === 'CONCLUDED' ? [keepJob(campaignId)] : []),
    // Its signups are its players now: on its linked game sites' campaigns too.
    ...newcomers.map(userId => placeJob(userId, campaignId, 'counted')),
    ...queued.map(({ userId }) => placeJob(userId, campaignId, 'counted')),
    ...(starting || to === 'CONCLUDED' ? await unusedInvites(env, circleOf(campaign)) : [])
  ]
  const jobs = []
  const word = restNotice(env, campaign, to)
  // Ten at a time: D1 binds a hundred values a statement, and a row is seven.
  for (let from = 0; from < rearmed.length; from += 10)
    jobs.push(rearmStatement(d, rearmed.slice(from, from + 10)))

  if (joining.length === 0) {
    await d.batch([moved, logged, ...cleared, ...jobs, ...word])
  } else {
    // Each with the character their signup has as this is written, however lately saved.
    // Somebody already on the roster stays as they are — including a GM put
    // there by hand before the campaign started.
    const { signups } = schema
    const enrolled = d
      .insert(schema.campaignMembers)
      .select(
        d
          .select({
            campaignId: signups.targetId,
            userId: signups.userId,
            role: sql<'player'>`'player'`.as('role'),
            characterName: signups.characterName,
            characterSheetUrl: signups.characterSheetUrl,
            characterSetAt: signups.characterSetAt,
            characterSite: signups.characterSite,
            ghost: sql<number>`0`.as('ghost'),
            joinedAt: sql<number>`unixepoch()`.as('joined_at')
          })
          .from(signups)
          .where(
            and(
              eq(signups.targetType, 'campaign_forming'),
              eq(signups.targetId, campaignId),
              sql`${signups.userId} IN (SELECT value FROM json_each(${JSON.stringify(joining.map(row => row.userId))}))`
            )
          )
      )
      .onConflictDoNothing()

    await d.batch([moved, enrolled, logged, ...cleared, ...jobs])
  }
  if (starting) {
    await settleUpcoming(env, campaignId)
  }
  // Who may veto changed on its break, where nobody can: somebody left, or was let in.
  else if (to === 'RUNNING') await settleUpcoming(env, campaignId, 'leave')

  return {
    from,
    to,
    changed: true,
    membersAdded: joining.length,
    joined: newcomers
  }
}

/**
 * The jobs that make the sessions still to come follow the campaign: off the
 * calendars when it rests or concludes, back on when it runs again
 * (`session.project` decides which). Running again also re-arms each day-of
 * reminder, as one that came due while it rested went by unsaid; one already
 * posted is posted once.
 */
async function upcomingJobs(
  env: Env,
  campaign: typeof schema.campaigns.$inferSelect,
  to: CampaignState
): Promise<ArmedJob[]> {
  const now = Math.floor(Date.now() / 1000)
  const upcoming = await db(env)
    .select({ id: schema.sessions.id, startsAt: schema.sessions.startsAt })
    .from(schema.sessions)
    .where(
      and(
        eq(schema.sessions.campaignId, campaign.id),
        gt(schema.sessions.startsAt, now),
        notInArray(schema.sessions.state, ['CANCELLED', 'PLAYED'])
      )
    )
    .all()
  if (upcoming.length === 0) return []
  const project = upcoming.map(({ id }) => ({
    id: `session.project:${id}`,
    kind: 'session.project',
    payload: { sessionId: id },
    runAt: now
  }))
  if (to !== 'RUNNING') return project
  const clock = await dayOfClock(env, campaign)
  return [...project, ...upcoming.map(({ id, startsAt }) => dayOfJob(id, clock(startsAt)))]
}

/**
 * The people who claimed a place while the campaign was forming and did not
 * withdraw. `waitlisted` is not accepted: a waitlist is a queue, and starting the
 * campaign is not the same as letting the queue in (`hasPlace`).
 */
function accepted(env: Env, campaignId: string) {
  return db(env)
    .select({
      userId: schema.signups.userId
    })
    .from(schema.signups)
    .where(and(hasPlace(), eq(schema.signups.targetId, campaignId)))
    .all()
}
