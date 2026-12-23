import { answerAsk, askById } from '../campaigns/join-requests.ts'
import { rememberUser } from '../db/users.ts'
import type { Env } from '../env.ts'
import { answerWords, askPayload } from '../notify/join-news.ts'
import { ephemeral, type Json, retiredPost, rewrite } from './replies.ts'
import type { Interaction } from './types.ts'
import { whoActs } from './who-acts.ts'

/**
 * Let them in / Not this time, on the message about somebody asking to join a campaign
 * (`answerAsk`, the site's own answer). The press rewrites the message into what was
 * decided, rendered from D1, and the buttons go with it.
 */
export async function handleJoin(
  interaction: Interaction,
  env: Env,
  arg: string | undefined,
  askId: string | undefined
): Promise<Json> {
  if (!askId || (arg !== 'in' && arg !== 'no')) return retiredPost()
  const actor = await whoActs(interaction, env)
  if (!actor) return ephemeral('Kith.town couldn’t tell who clicked that.')
  // The audit row names them, and `audit_log` references `users`.
  const actorId = await rememberUser(env, actor.user)
  const answer = await answerAsk(env, askId, arg === 'in' ? 'let-in' : 'decline', actorId)
  if (answer.outcome === 'not-yours' || answer.outcome === 'refused')
    return ephemeral(answerWords(answer, 'They'))
  // Answered already: the press shows how. Taken back: its buttons stay, for if it is made again.
  const facts = await askById(env, askId)
  if (!facts) return ephemeral(answerWords({ outcome: 'gone' }, 'They'))
  const payload = await askPayload(env, facts)
  return rewrite(payload.content, payload.components)
}
