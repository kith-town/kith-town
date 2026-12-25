import type { PersonId } from '../people.ts'
import { and, eq, gt, gte, inArray, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { refusedOn } from '../db/refused.ts'
import { circleOf } from '../circles/index.ts'
import { canAct } from '../hub/visibility.ts'
import { pollRosterSize } from '../campaigns/roster.ts'
import { decide } from './win-rule.ts'
import { quorumOf } from '../attendance/quorum.ts'
import { attendanceRows } from '../attendance/rows.ts'
import { loadProjectionTarget } from '../projection/target.ts'
import { pollView } from './rows.ts'
import { moveSession } from './move.ts'
import { RESCHEDULE_JOB, STILL_TO_OPEN } from './reschedule.ts'
import { lockSession } from '../sessions/lifecycle.ts'
import { APPLY_JOB, type ApplyPayload } from './apply-job.ts'
import { carryOver } from './carry-over.ts'
import { beginAfter } from '../campaigns/begin.ts'
import { type AnchorResult, anchorFrom, isFormingPoll } from './anchor.ts'
import type { PollView } from './render.ts'
import type { Interaction } from '../discord/types.ts'

/**
 * The rule proposes, the organiser disposes.
 *
 * Two clicks, because "winning" is the organiser's call. **Canonise** opens an
 * override view with the rule's answer preselected; **Apply** writes it. In
 * between, a person can change it — which is the whole point, and why
 * `win-rule.ts` returns ties whole rather than picking one.
 *
 * What happens *next* (moving a session, anchoring a forming campaign) is not here. This
 * ends at outcomes written and the poll closed, and both consequences hang off
 * that.
 */

/**
 * May this person close this poll?
 *
 * The poll's opener, or whoever may run its circle or campaign. The roles come from
 * `interaction.member.roles` — the payload Discord signed and the endpoint
 * already verified — so this costs no REST call and needs no `guilds` scope. A
 * user cannot mint themselves this permission by tampering with anything they
 * hold, because they hold nothing that is consulted.
 *
 * It matters more here than almost anywhere else: the Canonise button sits on a
 * post the whole server can see, so this check is the only thing between a
 * player and closing a poll.
 */
export async function mayCanonise(
  env: Env,
  poll: Pick<
    typeof schema.datePolls.$inferSelect,
    'openedBy' | 'circleId' | 'campaignId' | 'targetSessionId'
  >,
  interaction: Interaction,
  userId: PersonId
): Promise<boolean> {
  // Not one that moves a session while its table is forming: anybody can take a
  // place there, so that is for whoever runs it.
  const anybody = poll.targetSessionId !== null && (await isFormingPoll(env, poll.campaignId))
  if (poll.openedBy && poll.openedBy === userId && !anybody) return true
  // Whoever runs the poll's circle (its GM), or its campaign (`canAct`).
  return canAct(env, userId, {
    circleId: circleOf(poll),
    ...(poll.campaignId ? { campaignId: poll.campaignId } : {})
  })
}

/** What the rule proposes for this poll, right now. */
export async function proposal(env: Env, pollId: string): Promise<string[]> {
  const poll = await db(env)
    .select()
    .from(schema.datePolls)
    .where(eq(schema.datePolls.id, pollId))
    .get()
  if (!poll) return []

  const view = await pollView(env, pollId, new Date())
  if (!view) return []

  return decide({
    rule: poll.winRule,
    threshold: poll.winThreshold,
    rosterSize: (await pollRosterSize(env, poll)) ?? 0,
    tallies: datesAhead(poll, view.dates).map(date => ({ pollDateId: date.id, yes: date.yes }))
  }).won
}

/** The dates that can still win: nobody's first date is on an evening that has gone (`settlePoll`). */
export function datesAhead<T extends { startsAt: number }>(
  poll: { targetSessionId: string | null },
  dates: T[]
): T[] {
  return poll.targetSessionId ? dates : dates.filter(date => date.startsAt * 1000 > Date.now())
}

/**
 * Remember what the organiser has picked, without closing anything.
 *
 * The two-step needs somewhere to hold the choice between the select and the
 * Apply button, and there is exactly one legal place: **D1**. A Discord message
 * is not a place state can live — Kith never reads one back — and a button
 * click carries no select values, so the message could not tell Apply what was
 * chosen even if reading it were allowed.
 *
 * So a pick writes `poll_dates.outcome` straight away and leaves
 * `date_polls.status` alone. The outcomes are provisional exactly as long as the
 * poll is still open, `status` is what says it has been decided, and the
 * consequences one slice up look for a *closed* poll's `won` rows.
 */
export async function stagePicks(
  env: Env,
  pollId: string,
  wonIds: string[]
): Promise<PollView | undefined> {
  const d = db(env)
  const poll = await d.select().from(schema.datePolls).where(eq(schema.datePolls.id, pollId)).get()
  if (!poll || poll.status !== 'open') return pollView(env, pollId, new Date())

  const ids = await pollDateIds(env, pollId)
  const won = [...new Set(wonIds)].filter(id => ids.includes(id))
  const lost = ids.filter(id => !won.includes(id))

  await d.batch([
    d
      .update(schema.pollDates)
      .set({ outcome: 'lost' })
      .where(inArray(schema.pollDates.id, lost.length ? lost : [''])),
    d
      .update(schema.pollDates)
      .set({ outcome: 'won' })
      .where(inArray(schema.pollDates.id, won.length ? won : ['']))
  ])

  return pollView(env, pollId, new Date())
}

/** What is currently marked won — what Apply will act on. */
export async function staged(env: Env, pollId: string): Promise<string[]> {
  const rows = await db(env)
    .select({ id: schema.pollDates.id, outcome: schema.pollDates.outcome })
    .from(schema.pollDates)
    .where(eq(schema.pollDates.pollId, pollId))
    .all()
  return rows.filter(row => row.outcome === 'won').map(row => row.id)
}

async function pollDateIds(env: Env, pollId: string): Promise<string[]> {
  const rows = await db(env)
    .select({ id: schema.pollDates.id })
    .from(schema.pollDates)
    .where(eq(schema.pollDates.pollId, pollId))
    .all()
  return rows.map(row => row.id)
}

/**
 * A session keeps its date when the poll to move it closes with no winner, or
 * picks the date it has. An "out" that came while the poll was open put nothing
 * on hold (`SessionLock` leaves a session on the move alone), so it is counted
 * now, unless the session is under way: that is on, whoever is out. One on hold
 * already has had its GM asked, so it is read again only when somebody holding
 * it up can make it after all (`released`), or everybody was back in before this.
 */
async function settleUnmoved(env: Env, sessionId: string, released = false): Promise<void> {
  const { sessions } = schema
  try {
    const session = await db(env)
      .select({ startsAt: sessions.startsAt, state: sessions.state })
      .from(sessions)
      .where(
        and(
          eq(sessions.id, sessionId),
          gt(sessions.endsAt, sql`unixepoch()`),
          inArray(sessions.state, ['SCHEDULED', 'CONFIRMED', 'JEOPARDY'])
        )
      )
      .get()
    if (!session) return
    if (session.state === 'JEOPARDY' && !released && (await stillHeld(env, sessionId))) return
    if (session.startsAt * 1000 <= Date.now()) await lockSession(env, sessionId)
    else await env.SESSION_LOCK.get(env.SESSION_LOCK.idFromName(sessionId)).readIntents(sessionId)
  } catch (error) {
    // The poll has closed whatever happens here.
    console.error('settling a session its poll left where it was', sessionId, error)
  }
}

/** Whether somebody out still holds it up, or it is short of a count. */
async function stillHeld(env: Env, sessionId: string): Promise<boolean> {
  const target = await loadProjectionTarget(env, sessionId)
  return !target || !quorumOf(target, await attendanceRows(env, sessionId)).met
}

/**
 * Write the outcomes and close the poll.
 *
 * Every date ends `won` or `lost` and none is left `open`: a poll that closed
 * without saying so about a date is a poll nobody can read afterwards, and the
 * consequences one slice up look for `won` rows rather than for a status.
 *
 * Split out from the rendering deliberately. `p4/17` calls this from inside a
 * *select* interaction and renders the closed post as that click's own response,
 * so this seam is load-bearing rather than tidy.
 *
 * A second Apply on a closed poll changes nothing — the guard is the poll's own
 * status, so a double-click or a redelivered interaction cannot rewrite an
 * outcome somebody has already acted on.
 */
export async function applyOutcomes(
  env: Env,
  pollId: string,
  wonIds: string[]
): Promise<PollView | undefined> {
  const d = db(env)
  const poll = await d.select().from(schema.datePolls).where(eq(schema.datePolls.id, pollId)).get()
  if (!poll) return undefined
  if (poll.status !== 'open') return pollView(env, pollId, new Date())

  const ids = await pollDateIds(env, pollId)
  // A stale override naming a date that has since gone must not mark another
  // poll's date as won.
  const won = [...new Set(wonIds)].filter(id => ids.includes(id))

  // Guarded on the status this read saw, as well as being serialised by
  // `PollLock`. The lock is what makes the check and the write one unit; this is
  // what stops a caller that reaches `applyOutcomes` without going through it
  // from closing a poll twice.
  const closed = d
    .update(schema.datePolls)
    .set({
      status: 'closed',
      // Closed since, as when its GM plays on the night as planned: the null takes the whole batch back.
      updatedAt: sql`CASE WHEN ${schema.datePolls.status} = 'open' THEN unixepoch() ELSE NULL END`
    })
    .where(eq(schema.datePolls.id, pollId))

  // Everything that did not win, loses. Written as one statement over the ids
  // this poll actually has, so it cannot reach a date belonging to another.
  const lost = d
    .update(schema.pollDates)
    .set({ outcome: 'lost' })
    .where(
      inArray(
        schema.pollDates.id,
        ids.filter(id => !won.includes(id)).length ? ids.filter(id => !won.includes(id)) : ['']
      )
    )

  const marked = won.length
    ? [d.update(schema.pollDates).set({ outcome: 'won' }).where(inArray(schema.pollDates.id, won))]
    : []

  /**
   * An anchor is decided before anything closes, because it is the one outcome
   * that can be refused. A rule that returned a tie has to go back to the
   * organiser, and a poll that closed first could not.
   *
   * Writing it before the close is also the safe way round the other way: a
   * crash between the two leaves a campaign anchored with its poll still open,
   * and Apply can simply be pressed again. The reverse would leave it closed
   * with no anchor and no way to make one.
   */
  const forming = !poll.targetSessionId && (await isFormingPoll(env, poll.campaignId))
  if (forming && won.length > 0) {
    let anchored: AnchorResult
    try {
      anchored = await anchorFrom(env, poll.campaignId as string, won, poll.openedBy, [
        closed,
        lost,
        ...marked
      ])
    } catch (error) {
      if (refusedOn(error, 'date_polls.updated_at')) return pollView(env, pollId, new Date())
      throw error
    }
    // Two dates cannot both be the slot, nor one that has gone the first session. The poll
    // stays open and the organiser picks one.
    if (anchored !== 'anchored' && anchored !== 'not-forming')
      // `added`: closed already, with the session it made.
      return pollView(env, pollId, new Date())
  }

  /**
   * The consequence is a **job in the same batch**, not work done after it.
   *
   * A poll with a target is a poll about moving that session, and closing the
   * poll is what says the move is owed. Doing the move after the batch meant the
   * close committed first — and the guard at the top of this function is
   * `status !== "open"`, with Apply as its only caller. So a Discord refusal, a
   * 5xx or the interaction's own three-second budget left a poll permanently
   * closed with a move that could never be retried: the session's date unmoved
   * or moved with nothing re-projected, the reminders still pointing at the old
   * day, and no notice ever posted.
   *
   * Writing the job alongside the close makes "closed" and "a move is owed" one
   * fact. `drainJobs` then retries it with backoff until it lands, which is what
   * every other piece of time-shifted work in this repo already does.
   *
   * `wasStartsAt` rides in the payload because by the time the job runs the
   * session may already be at its new date, and the notice has to name where it
   * moved *from*. `wasEndsAt` beside it is how a retry of a move that only
   * changed the closing time knows it is one.
   */
  const session = poll.targetSessionId
    ? await db(env)
        .select({ startsAt: schema.sessions.startsAt, endsAt: schema.sessions.endsAt })
        .from(schema.sessions)
        .where(eq(schema.sessions.id, poll.targetSessionId))
        .get()
    : undefined

  const follow =
    poll.targetSessionId && won.length > 0
      ? [
          d
            .insert(schema.jobs)
            .values({
              id: `${APPLY_JOB}:${pollId}`,
              kind: APPLY_JOB,
              payload: {
                pollId,
                sessionId: poll.targetSessionId,
                ...(session ? { wasStartsAt: session.startsAt, wasEndsAt: session.endsAt } : {})
              },
              idempotencyKey: `${APPLY_JOB}:${pollId}`,
              runAt: sql`(unixepoch())`
            })
            .onConflictDoNothing()
        ]
      : []

  // One batch. A poll marked closed with half its dates still `open` is a poll
  // whose consequences would fire against a record nobody can read. `closed`
  // leads so the tuple is non-empty however the dates fall.
  // Settled, so whatever opened it and is still trying (its notice refused) must
  // not find no poll open and start another.
  const opener = poll.targetSessionId
    ? [
        d
          .update(schema.jobs)
          .set({ state: 'cancelled', claimedUntil: null, lastError: null })
          .where(
            and(eq(schema.jobs.id, `${RESCHEDULE_JOB}:${poll.targetSessionId}`), STILL_TO_OPEN)
          )
      ]
    : []
  try {
    await d.batch([closed, lost, ...marked, ...follow, ...opener])
  } catch (error) {
    if (refusedOn(error, 'date_polls.updated_at')) return pollView(env, pollId, new Date())
    throw error
  }
  if (poll.targetSessionId && won.length === 0) await settleUnmoved(env, poll.targetSessionId)
  // Its first day, for a campaign that says how often it repeats: that is its regular time.
  if (forming && won.length > 0 && poll.campaignId) await beginAfter(env, poll.campaignId, null)

  return pollView(env, pollId, new Date())
}

/**
 * The move the closed poll decided on.
 *
 * Run from the drain rather than from the interaction, so it can be retried —
 * and written to be retried: `moveSession` re-arms with upserts and posts its
 * notice under a claim, so running this twice moves nothing twice and says
 * nothing twice.
 *
 * A poll whose winning dates have since been deleted, or whose session has gone,
 * is nothing to do rather than something to fail on.
 */
export async function applyFollowUp(
  env: Env,
  pollId: string,
  sessionId: string,
  wasStartsAt?: number,
  wasEndsAt?: number,
  /** Its times are its GM's since (`ApplyPayload`). */
  over = false
): Promise<boolean> {
  const won = await db(env)
    .select({ id: schema.pollDates.id })
    .from(schema.pollDates)
    .where(and(eq(schema.pollDates.pollId, pollId), eq(schema.pollDates.outcome, 'won')))
    .all()
  if (won.length === 0) return false

  // The one date, because a session is on one day. A rule that returned a tie
  // was resolved in the override view before Apply ran; anything still tied here
  // is the organiser's own pick, and the earliest of it is the new date.
  const winner = await earliestOf(
    env,
    won.map(row => row.id)
  )
  if (!winner) return false

  // Only when the date is about to change, and before it does. A re-apply that
  // settles on the date the session is already on must not wipe everybody's
  // answers, and neither must a retry after the move: what people said since is
  // about the new date. One before the move finds the old date and does both again.
  const session = await db(env)
    .select({ startsAt: schema.sessions.startsAt, state: schema.sessions.state })
    .from(schema.sessions)
    .where(eq(schema.sessions.id, sessionId))
    .get()
  const elsewhere = session !== undefined && session.startsAt !== winner.startsAt
  // The poll chose the date the session was already on, and somebody has moved it since: that stands.
  if (elsewhere && wasStartsAt === winner.startsAt) {
    await settleUnmoved(env, sessionId)
    return false
  }
  if (elsewhere && session.state !== 'CANCELLED') await carryOver(env, sessionId, winner.id)

  const moved = !over && (await moveSession(env, sessionId, winner, wasStartsAt, wasEndsAt))
  // A new closing time alone keeps its date too.
  if (!moved || wasStartsAt === winner.startsAt) {
    // Whoever ticked the date it keeps since saying they were out can make it after all.
    const { attendance, pollResponses } = schema
    const d = db(env)
    const back = await d
      .update(attendance)
      .set({ intent: 'in', updatedAt: sql`(unixepoch())` })
      .where(
        and(
          eq(attendance.sessionId, sessionId),
          eq(attendance.intent, 'out'),
          inArray(
            attendance.sessionId,
            d
              .select({ id: schema.sessions.id })
              .from(schema.sessions)
              .where(
                and(
                  gt(schema.sessions.startsAt, sql`unixepoch()`),
                  inArray(schema.sessions.state, ['SCHEDULED', 'CONFIRMED', 'JEOPARDY'])
                )
              )
          ),
          inArray(
            attendance.userId,
            d
              .select({ userId: pollResponses.userId })
              .from(pollResponses)
              .where(
                and(
                  eq(pollResponses.pollDateId, winner.id),
                  gte(pollResponses.respondedAt, attendance.updatedAt)
                )
              )
          )
        )
      )
      .returning({ userId: attendance.userId })
    await settleUnmoved(env, sessionId, back.length > 0)
  }

  return moved
}

async function earliestOf(env: Env, ids: string[]) {
  const rows = await db(env)
    .select({
      id: schema.pollDates.id,
      startsAt: schema.pollDates.startsAt,
      endsAt: schema.pollDates.endsAt
    })
    .from(schema.pollDates)
    .where(inArray(schema.pollDates.id, ids))
    .all()

  return rows.sort((a, b) => a.startsAt - b.startsAt)[0]
}
