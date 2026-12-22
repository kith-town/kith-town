import { and, asc, desc, eq, gte, lte } from 'drizzle-orm'
import { gmOf } from '../campaigns/roster.ts'
import { circleOf } from '../circles/index.ts'
import { RESCHEDULE_CHOSEN } from '../db/audit.ts'
import { db, schema } from '../db/index.ts'
import { askedForCircle } from '../discord/admin-dm.ts'
import type { Env } from '../env.ts'
import { canAct } from '../hub/visibility.ts'
import type { PersonId } from '../people.ts'
import { isFormingPoll } from './anchor.ts'
import { pollView } from './rows.ts'
import { loadPoll } from './respond.ts'

export type SettleOutcome =
  | 'picked'
  | 'kept'
  | 'unknown'
  | 'already'
  | 'no-date'
  | 'past'
  | 'over'
  | 'started'

/**
 * Why a date can't win any more, if it can't: the session it would move has
 * been played, called off or locked, or the campaign it would give a first day has
 * started without it. All that is left is to close the poll.
 */
export async function pickRefused(
  env: Env,
  poll: Pick<typeof schema.datePolls.$inferSelect, 'targetSessionId' | 'campaignId'>
): Promise<'over' | 'started' | undefined> {
  if (!poll.targetSessionId)
    return (await isFormingPoll(env, poll.campaignId)) ? undefined : 'started'
  const session = await db(env)
    .select({ state: schema.sessions.state })
    .from(schema.sessions)
    .where(eq(schema.sessions.id, poll.targetSessionId))
    .get()
  return session && ['SCHEDULED', 'CONFIRMED', 'JEOPARDY'].includes(session.state)
    ? undefined
    : 'over'
}

/**
 * Whether this poll came of an ask they answered: a session on hold in a
 * campaign with no GM on its roster, put to who runs its circle, who picked
 * "Find another date". Picking the date is the end of that one ask. It gives
 * them no other poll: running a circle is `canAct`'s to say.
 */
export async function wasAsked(
  env: Env,
  person: PersonId,
  poll: typeof schema.datePolls.$inferSelect
): Promise<boolean> {
  if (!poll.campaignId || !poll.targetSessionId) return false
  if ((await askedForCircle(env, circleOf(poll))) !== person) return false
  if ((await gmOf(env, poll.campaignId)) !== undefined) return false
  const { auditLog, datePolls } = schema
  const d = db(env)
  const choice = await d
    .select({ at: auditLog.createdAt })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.targetType, 'session'),
        eq(auditLog.targetId, poll.targetSessionId),
        eq(auditLog.action, RESCHEDULE_CHOSEN),
        eq(auditLog.actorUserId, person),
        lte(auditLog.createdAt, poll.createdAt)
      )
    )
    .orderBy(desc(auditLog.createdAt))
    .get()
  if (!choice) return false
  // The first poll since is the one it opened. Any later one is somebody else's.
  const opened = await d
    .select({ id: datePolls.id })
    .from(datePolls)
    .where(
      and(eq(datePolls.targetSessionId, poll.targetSessionId), gte(datePolls.createdAt, choice.at))
    )
    .orderBy(asc(datePolls.createdAt))
    .get()
  return opened?.id === poll.id
}

/**
 * Settling a date poll from Kith.town, for a campaign that may have no post to
 * press Canonise on. The same decision by the same lock and the same
 * `applyOutcomes` as the post's Apply, so the two can't both settle one poll.
 *
 * One date, or none: a session is on one day, and so is a campaign's first. With
 * none the poll closes and nothing moves.
 *
 * For whoever runs the campaign. The post also lets the person who opened a poll
 * close it; for "Find another date" that is the player who couldn't come, so it
 * isn't carried over here.
 */
export async function settlePoll(
  env: Env,
  {
    pollId,
    dateId,
    actor,
    now
  }: { pollId: string; dateId: string | null; actor: PersonId; now: Date }
): Promise<SettleOutcome> {
  const poll = await loadPoll(env, pollId)
  if (!poll?.campaignId) return 'unknown'
  const scope = { circleId: circleOf(poll), campaignId: poll.campaignId }
  if (!(await canAct(env, actor, scope)) && !(await wasAsked(env, actor, poll))) return 'unknown'
  if (poll.status !== 'open') return 'already'

  if (dateId !== null) {
    const refused = await pickRefused(env, poll)
    if (refused) return refused
    const date = (await pollView(env, pollId, now))?.dates.find(row => row.id === dateId)
    if (!date) return 'no-date'
    // A session can't move to an evening that has gone. A first day may be past: it's where the count starts.
    if (poll.targetSessionId && date.startsAt * 1000 <= now.getTime()) return 'past'
  }

  const lock = env.POLL_LOCK.get(env.POLL_LOCK.idFromName(pollId))
  const view = await lock.apply(pollId, dateId === null ? [] : [dateId])
  if (!view || view.poll.status === 'open') return 'already'
  // Somebody else's press got there first, with another answer.
  const won = view.dates.filter(row => row.outcome === 'won').map(row => row.id)
  if (dateId === null ? won.length > 0 : !won.includes(dateId)) return 'already'
  return dateId === null ? 'kept' : 'picked'
}
