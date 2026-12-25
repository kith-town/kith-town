import { and, eq } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { renderOverride, renderPollPost } from './render.ts'
import { CLOSE_JOB } from './schedule.ts'
import { autoResolve } from './auto-resolve.ts'
import { datesAhead, mayCanonise, proposal, stagePicks, staged } from './canonise.ts'
import { pollView } from './rows.ts'
import type { Interaction } from '../discord/types.ts'
import type { MessagePayload } from '../attendance/render.ts'
import { type Actor, actingPerson } from '../db/users.ts'
import { isWithoutPlace, NO_PLACE } from '../campaigns/claims.ts'
import { isFormingPoll } from './anchor.ts'
import type { PersonId } from '../people.ts'

/**
 * Answering a poll, and re-reading one.
 *
 * The click *is* the re-render: the response is `UPDATE_MESSAGE` carrying what
 * was just written, which is the one rewrite send-only allows because it answers
 * an interaction that came from that very message. Nothing here reads the
 * message it is rewriting — the post is a rendering of D1 and never a record.
 */
export type PollAnswer =
  | { ok: true; payload: MessagePayload }
  | { ok: false; reason: 'unknown' }
  | { ok: false; reason: 'closed' }
  | { ok: false; reason: 'not-at-table' }

export async function answerPoll(
  env: Env,
  pollId: string,
  actor: Actor,
  pollDateIds: string[],
  now = new Date()
): Promise<PollAnswer> {
  // Closing is enforced *here*, and it has to be: the poll post is still sitting
  // in the channel with a live select, Kith cannot disarm it, and the message is
  // not a place state can live. So the handler is the gate.
  const poll = await loadPoll(env, pollId)
  if (!poll) return { ok: false, reason: 'unknown' }
  if (isClosedToAnswers(poll, now)) return { ok: false, reason: 'closed' }
  // A Session 0's post reaches the waitlist too, whose days don't decide when it is.
  if (poll.targetSessionId && poll.campaignId && (await isFormingPoll(env, poll.campaignId))) {
    const campaign = { id: poll.campaignId, state: 'FORMING' }
    if (await isWithoutPlace(env, campaign, await actingPerson(env, actor)))
      return { ok: false, reason: 'not-at-table' }
  }

  const lock = env.POLL_LOCK.get(env.POLL_LOCK.idFromName(pollId))
  const view = await lock.select({ pollId, actor, pollDateIds })
  if (!view) return { ok: false, reason: 'unknown' }
  if (pollDateIds.length === 0) await noteNone(env, pollId, await actingPerson(env, actor))

  /**
   * The click that crosses the line is the click that renders the closed state.
   *
   * This runs after the selection is written and before the re-render, so the
   * person who tipped it gets the closed post as their own `UPDATE_MESSAGE`
   * response — which is exactly why `applyOutcomes` was split from the
   * rendering. Two of three questions and it changes nothing at all, which is
   * the common case and costs one read.
   */
  const resolved = await autoResolve(env, pollId)
  return {
    ok: true,
    payload: renderPollPost(resolved.outcome === 'resolved' && resolved.view ? resolved.view : view)
  }
}

/**
 * "None of these work" leaves no response rows, so it reads like silence. The
 * trail keeps that they said it, which is what stops the Inbox asking again.
 */
const SAID_NONE = 'poll.none'

async function noteNone(env: Env, pollId: string, person: PersonId): Promise<void> {
  if (await saidNone(env, pollId, person)) return
  await db(env).insert(schema.auditLog).values({
    id: crypto.randomUUID(),
    actorUserId: person,
    action: SAID_NONE,
    targetType: 'poll',
    targetId: pollId
  })
}

/** Whether they have ever answered this poll with none of its dates. */
export async function saidNone(env: Env, pollId: string, person: PersonId): Promise<boolean> {
  const { auditLog } = schema
  const row = await db(env)
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.targetType, 'poll'),
        eq(auditLog.targetId, pollId),
        eq(auditLog.action, SAID_NONE),
        eq(auditLog.actorUserId, person)
      )
    )
    .get()
  return row !== undefined
}

export async function refreshPoll(env: Env, pollId: string, person: PersonId): Promise<PollAnswer> {
  const lock = env.POLL_LOCK.get(env.POLL_LOCK.idFromName(pollId))
  const view = await lock.read(pollId, person)
  return view ? { ok: true, payload: renderPollPost(view) } : { ok: false, reason: 'unknown' }
}

/** Whether this poll exists at all, for the paths that need to say so first. */
export function loadPoll(env: Env, pollId: string) {
  return db(env).select().from(schema.datePolls).where(eq(schema.datePolls.id, pollId)).get()
}

/**
 * Canonise — the organiser's own view of the poll, with the rule's answer
 * preselected and an Apply button.
 *
 * Refused for everybody else, ephemerally and with nothing written. The button
 * sits on a post the whole server can see, so this check is the only thing
 * between a player and closing a poll.
 */
export async function openOverride(
  env: Env,
  pollId: string,
  person: PersonId,
  interaction: Interaction
): Promise<PollAnswer | { ok: false; reason: 'refused' | 'pick-one' }> {
  const poll = await loadPoll(env, pollId)
  if (!poll) return { ok: false, reason: 'unknown' }

  if (!(await mayCanonise(env, poll, interaction, person))) {
    return { ok: false, reason: 'refused' }
  }

  // A poll already closed has nothing to override. Show it as it stands rather
  // than offering to decide it again.
  if (poll.status !== 'open') {
    const closed = await pollView(env, pollId, new Date(), person)
    return closed ? { ok: true, payload: renderPollPost(closed) } : { ok: false, reason: 'unknown' }
  }

  // Stage the rule's answer, so Apply without touching the select applies what
  // the rule proposed rather than nothing.
  const proposed = await proposal(env, pollId)
  const view = await stagePicks(env, pollId, proposed)
  return view
    ? {
        ok: true,
        payload: renderOverride({ ...view, dates: datesAhead(poll, view.dates) }, proposed)
      }
    : { ok: false, reason: 'unknown' }
}

/** The organiser changing the rule's answer. Still nothing closed. */
export async function pickWinners(
  env: Env,
  pollId: string,
  person: PersonId,
  interaction: Interaction,
  wonIds: string[]
): Promise<PollAnswer | { ok: false; reason: 'refused' | 'pick-one' }> {
  const poll = await loadPoll(env, pollId)
  if (!poll) return { ok: false, reason: 'unknown' }
  if (!(await mayCanonise(env, poll, interaction, person))) {
    return { ok: false, reason: 'refused' }
  }

  // The same guard `openOverride` has, for a sharper reason. `stagePicks`
  // already no-ops on a closed poll, so nothing is written either way — but
  // `renderOverride` would still be returned, and the handler turns that into an
  // UPDATE_MESSAGE. A post reading "Closed. The dates below are what it decided."
  // would be rewritten into a live override view with a working Apply button, on
  // a poll whose outcomes are final and whose consequences have already fired.
  if (poll.status !== 'open') {
    const closed = await pollView(env, pollId, new Date(), person)
    return closed ? { ok: true, payload: renderPollPost(closed) } : { ok: false, reason: 'unknown' }
  }

  const view = await stagePicks(env, pollId, wonIds)
  if (!view) return { ok: false, reason: 'unknown' }
  // One that has gone stays staged, so Apply can say why.
  const dates = datesAhead(poll, view.dates)
  const picked = wonIds.filter(id => dates.some(date => date.id === id))
  return { ok: true, payload: renderOverride({ ...view, dates }, picked) }
}

/**
 * Apply — the poll closes, and the post stops answering.
 *
 * A button click carries no select values, and Kith never reads a message back,
 * so what Apply acts on is what the picks wrote to D1. That is not a
 * convenience: D1 is the only place this state is allowed to live.
 */
export async function applyOverride(
  env: Env,
  pollId: string,
  person: PersonId,
  interaction: Interaction
): Promise<PollAnswer | { ok: false; reason: 'refused' | 'pick-one' }> {
  const poll = await loadPoll(env, pollId)
  if (!poll) return { ok: false, reason: 'unknown' }
  if (!(await mayCanonise(env, poll, interaction, person))) {
    return { ok: false, reason: 'refused' }
  }

  // Through the poll's own Durable Object, so the "is it still open" check and
  // the close that follows it are one unit. Two Apply clicks landing together
  // would otherwise both read `open` and both fire what closing enables.
  const lock = env.POLL_LOCK.get(env.POLL_LOCK.idFromName(pollId))
  const before = await pollView(env, pollId, new Date())
  // Settled elsewhere meanwhile, as from the Inbox: the post says so.
  if (before?.poll.status === 'closed') return { ok: true, payload: renderPollPost(before) }
  const ahead = datesAhead(poll, before?.dates ?? []).map(date => date.id)
  // With no evening left there is nothing to pick, whatever was picked before: it closes with none.
  const picked = ahead.length > 0 ? await staged(env, pollId) : []
  if (!picked.every(id => ahead.includes(id))) return { ok: false, reason: 'pick-one' }
  const view = await lock.apply(pollId, picked)
  // A first date is one evening still to come, so anything else left the poll open.
  if (view?.poll.status === 'open' && picked.length > 0) return { ok: false, reason: 'pick-one' }
  return view ? { ok: true, payload: renderPollPost(view) } : { ok: false, reason: 'unknown' }
}

/**
 * Whether this poll still takes answers.
 *
 * Canonise stays available after `closes_at`: **closing the answers is not
 * closing the poll**. The organiser still has to decide, and a deadline that
 * also locked them out would leave a dead post nobody could settle.
 */
export function isClosedToAnswers(
  poll: { status: 'open' | 'closed'; closesAt: number | null },
  now: Date
): boolean {
  if (poll.status !== 'open') return true
  return poll.closesAt !== null && poll.closesAt <= Math.floor(now.getTime() / 1000)
}

/** Why a press on a poll's post did nothing, said to whoever pressed. */
export const POLL_REFUSED = {
  refused: 'Only the person who opened this poll, or a GM, can close it.',
  'not-at-table': NO_PLACE,
  'pick-one': 'Pick one date that’s still to come, then hit Apply.',
  closed: 'This poll’s closed, so it’s not taking answers. Ask whoever opened it.'
}

export { CLOSE_JOB }
