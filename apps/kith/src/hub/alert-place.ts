import { SETTING_KEYS, getSetting } from '../db/settings.ts'
import type { Env } from '../env.ts'
import type { GameRef } from './safety.ts'

/** Where a campaign's alert goes in Discord: its own channel. Nowhere without a server or one of those. */
export async function alertPlace(
  env: Env,
  { channelId, circleId }: Pick<GameRef, 'channelId' | 'circleId'>
): Promise<{ guildId: string; channelId: string } | undefined> {
  if (channelId === null) return undefined
  const guildId = await getSetting<string>(env, SETTING_KEYS.guildId, circleId)
  return guildId ? { guildId, channelId } : undefined
}
