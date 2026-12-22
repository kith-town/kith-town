import type { PersonId, DiscordId } from '../people.ts'
/** A person as the site shows them: a name and maybe a picture, never more. */
export interface Person {
  id: string
  name: string
  avatarUrl: string | null
}

export function personFrom(row: {
  id: PersonId
  discordId: DiscordId | null
  username: string | null
  globalName: string | null
  avatar?: string | null
}): Person {
  return {
    id: row.id,
    name: row.globalName ?? row.username ?? 'Someone',
    avatarUrl: avatarUrl(row.discordId, row.avatar ?? null)
  }
}

/**
 * Discord's CDN, so nothing for somebody without Discord. Somebody with no avatar of their own gets the default one
 * Discord itself shows them, picked the way Discord picks it, so the site's
 * faces match the server's.
 */
export function avatarUrl(discordId: DiscordId | null, hash: string | null): string | null {
  if (discordId !== null && hash && /^(a_)?[0-9a-f]{32}$/.test(hash))
    return `https://cdn.discordapp.com/avatars/${discordId}/${hash}.png?size=96`
  return defaultAvatarUrl(discordId)
}

export function defaultAvatarUrl(discordId: DiscordId | null): string | null {
  if (discordId === null || !/^\d{1,20}$/.test(discordId)) return null
  const index = Number((BigInt(discordId) >> 22n) % 6n)
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`
}
