import { and, eq, inArray, isNotNull, ne, or, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { FIRST_CIRCLE_ID } from '../db/schema.ts'
import { SETTING_KEYS } from '../db/settings.ts'

/** The circle settings that hold a Discord channel or role id. */
export const DISCORD_ID_KEYS: ReadonlySet<string> = new Set([
  SETTING_KEYS.schedulingChannelId,
  SETTING_KEYS.approvalsChannelId,
  SETTING_KEYS.inviteChannelId
])

/**
 * The first of `ids` that another circle already uses: as its server, as one
 * of its channel or role settings, or as one of its tables' channels, roles or
 * voice channels. A circle's organisers point their own circle and tables at
 * Discord; pointing them at another circle's is acting on that circle, which
 * `canAct` never allows (apps/kith/AGENTS.md, "A row knows its circle").
 *
 * This reads only what Kith stores, so an id in a server no circle has told
 * Kith about is not caught here.
 */
export async function claimedElsewhere(
  env: Env,
  circleId: string,
  ids: readonly (string | null | undefined)[]
): Promise<string | undefined> {
  const wanted = [...new Set(ids.filter((id): id is string => typeof id === 'string' && id !== ''))]
  if (wanted.length === 0) return undefined
  const d = db(env)
  const circle = sql`coalesce(${schema.campaigns.circleId}, ${FIRST_CIRCLE_ID})`
  const [servers, settings, tables, places] = await Promise.all([
    d
      .select({ id: schema.circles.guildId })
      .from(schema.circles)
      .where(and(ne(schema.circles.id, circleId), inArray(schema.circles.guildId, wanted)))
      .all(),
    d
      .select({ key: schema.circleSettings.key, value: schema.circleSettings.value })
      .from(schema.circleSettings)
      .where(
        and(
          ne(schema.circleSettings.circleId, circleId),
          inArray(schema.circleSettings.key, [...DISCORD_ID_KEYS])
        )
      )
      .all(),
    d
      .select({
        channel: schema.campaigns.discordChannelId,
        role: schema.campaigns.discordRoleId,
        voice: schema.campaigns.discordVoiceChannelId
      })
      .from(schema.campaigns)
      .where(
        and(
          sql`${circle} <> ${circleId}`,
          or(
            and(
              isNotNull(schema.campaigns.discordChannelId),
              inArray(schema.campaigns.discordChannelId, wanted)
            ),
            and(
              isNotNull(schema.campaigns.discordRoleId),
              inArray(schema.campaigns.discordRoleId, wanted)
            ),
            and(
              isNotNull(schema.campaigns.discordVoiceChannelId),
              inArray(schema.campaigns.discordVoiceChannelId, wanted)
            )
          )
        )
      )
      .all(),
    // A session's own voice channel is its campaign's circle's too.
    d
      .select({ voice: schema.sessions.discordVoiceChannelId })
      .from(schema.sessions)
      .innerJoin(schema.campaigns, eq(schema.campaigns.id, schema.sessions.campaignId))
      .where(
        and(sql`${circle} <> ${circleId}`, inArray(schema.sessions.discordVoiceChannelId, wanted))
      )
      .all()
  ])
  const taken = new Set<string>([
    ...servers.map(r => r.id).filter((id): id is string => !!id),
    ...settings.map(r => String(r.value)),
    ...places.map(r => r.voice).filter((id): id is string => !!id),
    ...tables.flatMap(r => [r.channel, r.role, r.voice]).filter((id): id is string => !!id)
  ])
  return wanted.find(id => taken.has(id))
}

/**
 * The name of another campaign that has role `roleId`, ended ones too: two campaigns may share a
 * Discord server, never a role (Jrvs, 2026-12-28). A role says who is in a campaign, so a shared one
 * would put each campaign's players in the other. An ended campaign's is free once taken off it.
 */
export async function roleTaken(
  env: Env,
  roleId: string,
  campaignId?: string
): Promise<string | undefined> {
  const other = await db(env)
    .select({ name: schema.campaigns.name })
    .from(schema.campaigns)
    .where(
      and(
        eq(schema.campaigns.discordRoleId, roleId),
        campaignId === undefined ? undefined : ne(schema.campaigns.id, campaignId)
      )
    )
    .get()
  return other?.name
}
