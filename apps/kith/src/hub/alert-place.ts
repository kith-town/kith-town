import { SETTING_KEYS, getSetting } from '../db/settings.ts'
import type { Env } from '../env.ts'
import { campaignChannel, schedulingChannel } from '../projection/staging.ts'
import type { GameRef } from './safety.ts'

/**
 * Where a game's alert goes in Discord: a campaign's own channel (Staging for a
 * test), a board game's circle's scheduling one. Nowhere without a server or one of those.
 */
export async function alertPlace(
  env: Env,
  game: Pick<GameRef, 'kind' | 'channelId' | 'staging' | 'circleId'>
): Promise<{ guildId: string; channelId: string } | undefined> {
  const guildId = await getSetting<string>(env, SETTING_KEYS.guildId, game.circleId)
  if (!guildId) return undefined
  const channelId =
    game.kind === 'campaign'
      ? await campaignChannel(env, game.channelId, game.staging, game.circleId)
      : await schedulingChannel(env, game.staging, game.circleId)
  return channelId ? { guildId, channelId } : undefined
}
