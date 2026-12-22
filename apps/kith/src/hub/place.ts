import { isGhostAt, isWithoutPlace, NO_PLACE, NOT_PLAYING } from '../campaigns/claims.ts'
import { circleOfCampaign } from '../circles/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { atTheDoor, isProvisional } from './server-door.ts'

/**
 * Whether somebody pressing a forming campaign's post has no place at it
 * (`isWithoutPlace`). One still down as waiting to be let into the server may
 * have got in another way, as the press suggests, so Discord is asked first.
 */
export async function lacksPlaceNow(
  env: Env,
  campaign: { id: string; state: string } | null,
  userId: PersonId
): Promise<boolean> {
  if (!campaign || !(await isWithoutPlace(env, campaign, userId))) return false
  const circleId = await circleOfCampaign(env, campaign.id)
  if (!(await isProvisional(env, userId, circleId))) return true
  try {
    await atTheDoor(env, userId, circleId)
  } catch (error) {
    console.error('asking whether they are in the server', userId, error)
  }
  return isWithoutPlace(env, campaign, userId)
}

/** Why this person's answer to a campaign's session isn't taken, in words, or undefined when it is. */
export async function noAnswerFrom(
  env: Env,
  campaign: { id: string; state: string } | null,
  userId: PersonId
): Promise<string | undefined> {
  if (await lacksPlaceNow(env, campaign, userId)) return NO_PLACE
  return campaign && (await isGhostAt(env, campaign.id, userId)) ? NOT_PLAYING : undefined
}
