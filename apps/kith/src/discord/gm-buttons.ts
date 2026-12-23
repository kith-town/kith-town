import { targetZone } from '../campaigns/clock.ts'
import { wallClockOf } from '../campaigns/recurrence.ts'
import { rememberUser } from '../db/users.ts'
import type { Env } from '../env.ts'
import { proposalsFor } from '../polls/reschedule.ts'
import { loadProjectionTarget, type ProjectionTarget, sessionTitle } from '../projection/target.ts'
import { decide, decisionPayload, type DecisionResult, parseGmArg } from '../sessions/gm-call.ts'
import { decisionWords } from '../sessions/gm-words.ts'
import { encodeCustomId } from './custom-id.ts'
import { datesModal, submittedDates } from './dates-modal.ts'
import { ephemeral, type Json, retiredPost, rewrite } from './replies.ts'
import type { Interaction } from './types.ts'
import { whoActs } from './who-acts.ts'

/**
 * Play without them / Find another date / Call it off, on the DM the GM gets
 * when somebody on the roster can't make it (src/sessions/gm-call.ts). The GM
 * alone answers it. The click rewrites the DM into what was decided, but for
 * another date, which first asks which days.
 */
export async function handleGmCall(
  interaction: Interaction,
  env: Env,
  arg: string | undefined,
  sessionId: string | undefined
): Promise<Json> {
  const parsed = parseGmArg(arg)
  if (!sessionId || !parsed) return retiredPost()
  const actor = await whoActs(interaction, env)
  if (!actor) return ephemeral('Kith.town couldn’t tell who clicked that.')

  // The cancel's audit row names them, and `audit_log` references `users`.
  const actorId = await rememberUser(env, actor.user)
  const result = await decide(env, {
    sessionId,
    ...parsed,
    actorId,
    ...(parsed.choice === 'move' ? { days: 'ask' as const } : {})
  })
  const target = await loadProjectionTarget(env, sessionId)
  if (result.outcome === 'pick-days' && target)
    return datesModal(
      encodeCustomId({ action: 'gm', arg: `days-${parsed.startsAt}`, target: sessionId }),
      sessionTitle(target),
      await nextEvenings(env, target)
    )
  return answered(target, result)
}

/** The days the GM typed into that modal: the table is asked about them. */
export async function submitGmDays(
  interaction: Interaction,
  env: Env,
  arg: string | undefined,
  sessionId: string
): Promise<Json> {
  const startsAt = /^days-(\d+)$/.exec(arg ?? '')?.[1]
  const actor = await whoActs(interaction, env)
  if (!startsAt || !actor) return retiredPost()
  const target = await loadProjectionTarget(env, sessionId)
  if (!target) return retiredPost()
  const typed = await submittedDates(env, interaction, target)
  if ('refused' in typed) return typed.refused
  const { dates } = typed
  if (dates.length === 0) return ephemeral('The box was empty, so nobody’s been asked.')
  if (dates.some(date => date.startsAt * 1000 <= Date.now()))
    return ephemeral('One of those times has already gone by, so nobody’s been asked.')
  const actorId = await rememberUser(env, actor.user)
  const result = await decide(env, {
    sessionId,
    choice: 'move',
    startsAt: Number(startsAt),
    days: dates,
    actorId
  })
  return answered(await loadProjectionTarget(env, sessionId), result)
}

function answered(target: ProjectionTarget | undefined, result: DecisionResult): Json {
  // Somebody else tapping a GM's buttons (the channel fallback) leaves them be.
  if (result.outcome === 'not-gm') return ephemeral(decisionWords(undefined, result))
  const payload = decisionPayload(target, result)
  return rewrite(payload.content, payload.components)
}

/** The days Kith.town would ask about, as the modal reads them back. */
async function nextEvenings(env: Env, target: ProjectionTarget): Promise<string> {
  const timezone = await targetZone(env, target)
  const pad = (n: number) => String(n).padStart(2, '0')
  return proposalsFor(target.session, { timezone, now: new Date() })
    .map(({ startsAt }) => {
      const at = wallClockOf(startsAt, timezone)
      return `${at.year}-${pad(at.month)}-${pad(at.day)} ${pad(at.hour)}:${pad(at.minute)}`
    })
    .join('\n')
}
