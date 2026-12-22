import { discordOf } from '../db/users.ts'
import type { Env } from '../env.ts'
import type { DiscordId, PersonId } from '../people.ts'
import { isOff } from '../privacy/switch-off.ts'
import {
  addGuildMemberRole,
  DiscordError,
  type GuildMember,
  getGuildMember,
  openDm
} from './rest.ts'

/**
 * Discord's calls about one of Kith's people, by who they are on Discord.
 *
 * Somebody with no Discord is never named to it. Each call answers for them
 * without asking, in the shape Discord itself would use for somebody it can't
 * reach, so every caller's existing fallback runs: a DM is closed (50007), and
 * they are not a member of any server (10007).
 */
async function onDiscord(env: Env, person: PersonId, code: 50007 | 10007): Promise<DiscordId> {
  const discordId = await discordOf(env, person)
  if (discordId === null)
    throw new DiscordError(code === 50007 ? 403 : 404, code, `${person} has no Discord`)
  return discordId
}

export async function openDmTo(env: Env, person: PersonId): Promise<{ id: string }> {
  // An account switched off is reached by nothing, as if its DMs were closed.
  if (await isOff(env, person)) throw new DiscordError(403, 50007, `${person} is switched off`)
  return openDm(env, await onDiscord(env, person, 50007))
}

export async function memberOf(env: Env, guildId: string, person: PersonId): Promise<GuildMember> {
  return getGuildMember(env, guildId, await onDiscord(env, person, 10007))
}

export async function giveRoleTo(
  env: Env,
  guildId: string,
  person: PersonId,
  roleId: string
): Promise<void> {
  return addGuildMemberRole(env, guildId, await onDiscord(env, person, 10007), roleId)
}
