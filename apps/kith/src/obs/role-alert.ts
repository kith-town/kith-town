import type { PersonId } from '../people.ts'
import type { Env } from '../env.ts'
import { FIRST_CIRCLE_ID, circleOfCampaign } from '../circles/index.ts'
import type { RoleOutcome } from '../hub/game-role.ts'
import { campaignTarget, track } from './funnel.ts'
import { tellAdminOnce } from './tell-admin.ts'

const WORDS: Partial<Record<RoleOutcome, string>> = {
  'no-permission':
    'Kith.town couldn’t give a game’s Discord role: the bot needs Manage Roles, and its own role above the game’s role in Server Settings > Roles. Once that is fixed, clear the campaign’s role on its Settings tab, save, then pick it again: everybody in the campaign gets it then.',
  'no-role':
    'Kith.town couldn’t give a game’s Discord role: Discord has no such role. Relink the campaign’s role on its Settings tab on the site.'
}

/**
 * What became of a game role Kith set out to give. Given is a step on the way
 * in; a broken permission or a deleted role is a failure nobody would notice,
 * so the admin in Settings is DMed about it, once a day: per campaign for a
 * deleted role, once for the whole server for a missing permission. Closed
 * DMs fall back to the approvals channel. (Not in the server yet, un-signed up
 * since, or a campaign with no role linked is none of these.)
 */
export async function roleOutcome(
  env: Env,
  userId: PersonId,
  campaignId: string,
  outcome: RoleOutcome
): Promise<void> {
  if (outcome === 'given') {
    await track(env, 'role.given', { userId, target: campaignTarget(campaignId) })
    return
  }
  const words = WORDS[outcome]
  if (!words) return
  await track(env, 'role.failed', { userId, target: campaignTarget(campaignId), detail: outcome })
  const day = new Date().toISOString().slice(0, 10)
  const label = `${outcome}:${day}`
  const payload = {
    content:
      outcome === 'no-permission'
        ? `${words}\n\nThe console’s Sign-ups panel lists everybody it affected.`
        : `${words}\n\nCampaign: \`${campaignId}\`. The console’s Sign-ups panel lists everybody it affected.`,
    components: [],
    allowed_mentions: { parse: [], roles: [] }
  }
  try {
    const circleId = await circleOfCampaign(env, campaignId)
    // A missing permission is the server's, so it is said once a day per circle.
    // The first circle keeps the key it had before there were others.
    const server =
      circleId === FIRST_CIRCLE_ID ? 'alert:role:server' : `alert:role:server:${circleId}`
    const targetId = outcome === 'no-permission' ? server : `alert:role:${campaignId}`
    await tellAdminOnce(env, { targetId, label, payload, circleId })
  } catch (error) {
    console.warn('role alert failed', error)
  }
}
