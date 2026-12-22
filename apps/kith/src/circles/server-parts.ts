import type { Env } from '../env.ts'
import { botRoles, discordFetch } from '../discord/rest.ts'
import { throughGovernor } from '../discord/governor.ts'

/**
 * A circle's Discord server, as the dashboard's pickers see it: its channels
 * and roles, and which voice channel goes with a role.
 */

/** Discord's channel types Kith may post to (text, announcement) or meet in (voice, stage). */
const TEXT = new Set([0, 5])
const VOICE = 2
const STAGE = 13

/** View Channel or Connect: what a role is given on a voice channel of its own. */
const LETS_IN = (1n << 10n) | (1n << 20n)

interface DiscordChannel {
  id: string
  name: string
  type: number
  position?: number
  /** `type` 0 is a role's, 1 a member's. */
  permission_overwrites?: { id: string; type: number; allow: string; deny?: string }[]
}
interface DiscordRole {
  id: string
  name: string
  permissions?: string
  managed?: boolean
  position?: number
}

export interface ServerParts {
  /**
   * `voice` is a voice or a stage channel; a session can only meet in a voice
   * one (`meets`), and only one the bot can join takes an event (`joinable`).
   */
  channels: { id: string; name: string; voice: boolean; meets: boolean; joinable: boolean }[]
  roles: { id: string; name: string; voiceChannelId: string | null }[]
}

export async function serverParts(env: Env, guildId: string): Promise<ServerParts> {
  const [channels, roles, bot] = await throughGovernor(env, guildId, () =>
    Promise.all([
      discordFetch<DiscordChannel[]>(env, `/guilds/${guildId}/channels`),
      discordFetch<DiscordRole[]>(env, `/guilds/${guildId}/roles`),
      botRoles(env, guildId)
    ])
  )
  const byPosition = (a: { position?: number }, b: { position?: number }) =>
    (a.position ?? 0) - (b.position ?? 0)
  channels.sort(byPosition)
  // Unread, the bot's roles rule no channel out.
  const joinable = (channel: DiscordChannel) =>
    !bot || botJoins(channel, roles, [guildId, ...bot], env.DISCORD_APPLICATION_ID)
  return {
    channels: channels
      .filter(ch => TEXT.has(ch.type) || ch.type === VOICE || ch.type === STAGE)
      .map(ch => ({
        id: ch.id,
        name: ch.name,
        voice: !TEXT.has(ch.type),
        meets: ch.type === VOICE,
        joinable: joinable(ch)
      })),
    // @everyone shares the server's id; a bot's own role is Discord's to give.
    roles: roles
      .filter(r => r.id !== guildId && !r.managed)
      .sort((a, b) => byPosition(b, a))
      .map(r => ({ id: r.id, name: r.name, voiceChannelId: voiceFor(r, channels, guildId) }))
  }
}

const ADMINISTRATOR = 1n << 3n

/** Whether the bot can see and join a channel, by Discord's own order: its roles, then the channel's say on @everyone, its roles, and itself. */
function botJoins(
  channel: DiscordChannel,
  roles: DiscordRole[],
  [everyone, ...held]: string[],
  botId: string
): boolean {
  let allowed = roles
    .filter(r => r.id === everyone || held.includes(r.id))
    .reduce((all, r) => all | BigInt(r.permissions ?? '0'), 0n)
  if ((allowed & ADMINISTRATOR) !== 0n) return true
  const overwrites = channel.permission_overwrites ?? []
  for (const who of [[everyone], held, [botId]]) {
    const said = overwrites.filter(o => who.includes(o.id))
    for (const o of said) allowed &= ~BigInt(o.deny ?? '0')
    for (const o of said) allowed |= BigInt(o.allow)
  }
  return (allowed & LETS_IN) === LETS_IN
}

/**
 * The voice channel that goes with a role: the one whose permissions let the
 * role in, and the fewest other roles when there are several; or, when no
 * channel names the role, the one that shares its name.
 */
function voiceFor(role: DiscordRole, channels: DiscordChannel[], guildId: string): string | null {
  let best: { id: string; others: number } | undefined
  for (const channel of channels) {
    if (channel.type !== VOICE) continue
    const letIn = (channel.permission_overwrites ?? []).filter(
      o => o.type === 0 && o.id !== guildId && (BigInt(o.allow) & LETS_IN) !== 0n
    )
    if (!letIn.some(o => o.id === role.id)) continue
    if (!best || letIn.length < best.others) best = { id: channel.id, others: letIn.length }
  }
  const named = channels.find(ch => ch.type === VOICE && plain(ch.name) === plain(role.name))
  return best?.id ?? (plain(role.name) ? (named?.id ?? null) : null)
}

/** A name's letters and digits, so "Age of Umbra" matches "🔊 age-of-umbra". */
const plain = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
