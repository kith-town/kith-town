import { isGhostAt, isWithoutPlace, NO_PLACE, NOT_PLAYING } from '../campaigns/claims.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'

/** Why this person's answer to a campaign's session isn't taken, in words, or undefined when it is. */
export async function noAnswerFrom(
  env: Env,
  campaign: { id: string; state: string } | null,
  userId: PersonId
): Promise<string | undefined> {
  if (campaign && (await isWithoutPlace(env, campaign, userId))) return NO_PLACE
  return campaign && (await isGhostAt(env, campaign.id, userId)) ? NOT_PLAYING : undefined
}
