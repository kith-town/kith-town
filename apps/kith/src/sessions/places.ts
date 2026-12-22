import { eq } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { circleOf } from '../circles/index.ts'
import { serverParts } from '../circles/server-parts.ts'

export interface Places {
  /** The voice channels a session of this campaign may meet in. */
  channels: { id: string; name: string; joinable: boolean }[]
  /** The one that goes with the campaign: its own, or its Discord role's. */
  suggested: string | null
}

const NOWHERE: Places = { channels: [], suggested: null }

/**
 * Where a session of a campaign may meet in its circle's server. Whoever runs
 * the circle picks from every voice channel; a campaign's own GM is offered
 * only the campaign's. A test campaign meets only in the channel it was
 * pointed at, so its events never reach a real one
 * (`src/projection/staging.ts`). None without a server, or when Discord can't
 * be read.
 */
export async function placesFor(
  env: Env,
  campaign: typeof schema.campaigns.$inferSelect,
  runsCircle: boolean
): Promise<Places> {
  const circle = await db(env)
    .select({ guildId: schema.circles.guildId })
    .from(schema.circles)
    .where(eq(schema.circles.id, circleOf(campaign)))
    .get()
  if (!circle?.guildId) return NOWHERE
  const parts = await serverParts(env, circle.guildId).catch((error: unknown) => {
    console.error('places for a session failed', campaign.id, error)
    return null
  })
  if (!parts) return NOWHERE
  const voice = parts.channels
    .filter(c => c.meets)
    .map(({ id, name, joinable }) => ({ id, name, joinable }))
  const test = campaign.staging === 1
  const own = voice.find(c => c.id === campaign.discordVoiceChannelId)
  const role = parts.roles.find(r => r.id === campaign.discordRoleId)
  const suggested = own?.id ?? (test ? null : (role?.voiceChannelId ?? null))
  return {
    channels: runsCircle && !test ? voice : voice.filter(c => c.id === suggested),
    suggested
  }
}
