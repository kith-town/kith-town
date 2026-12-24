import { eq } from 'drizzle-orm'
import { circleOf } from '../circles/index.ts'
import { db, schema } from '../db/index.ts'
import { SETTING_DEFAULTS, SETTING_KEYS, getSettings, settingOr } from '../db/settings.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import type { ProjectionTarget } from '../projection/target.ts'

/** What a campaign's clock is read from. */
export interface ClockOf {
  timezone: string | null
  circleId: string | null
}

/** A circle's zone, for its campaigns with none of their own and whatever belongs to no campaign. */
export function circleZone(env: Env, circleId: string): Promise<string> {
  return settingOr<string>(env, SETTING_KEYS.timezone, SETTING_DEFAULTS.timezone, circleId)
}

/** `circleZone` for a list, read once for all of these circles. */
export async function circleZones(
  env: Env,
  circleIds: readonly string[]
): Promise<(circleId: string) => string> {
  const zones = await getSettings<string>(env, SETTING_KEYS.timezone, circleIds)
  return circleId => zones.get(circleId) ?? SETTING_DEFAULTS.timezone
}

/**
 * The zone a campaign keeps: the one its GM picked, or its circle's. Its
 * sessions repeat, its reminders go out and its days are named in it. What
 * somebody reads on the site is in their own zone instead (`web/src/zone.ts`).
 */
export async function campaignZone(env: Env, campaign: ClockOf): Promise<string> {
  return campaign.timezone ?? (await circleZone(env, circleOf(campaign)))
}

/** A session's zone: its campaign's. */
export function targetZone(env: Env, target: Pick<ProjectionTarget, 'campaign'>): Promise<string> {
  return campaignZone(env, target.campaign ?? { timezone: null, circleId: null })
}

/** The same by id, or the circle's when there is no campaign. */
export async function zoneById(
  env: Env,
  campaignId: string | undefined,
  circleId: string
): Promise<string> {
  const campaign = campaignId
    ? await db(env)
        .select({ timezone: schema.campaigns.timezone, circleId: schema.campaigns.circleId })
        .from(schema.campaigns)
        .where(eq(schema.campaigns.id, campaignId))
        .get()
    : undefined
  return campaign ? campaignZone(env, campaign) : circleZone(env, circleId)
}

/**
 * The zone to write to one person in, where no browser can say: the one they
 * chose, or the one their browser last kept, or else the campaign's.
 */
export async function readerZone(env: Env, person: PersonId, campaign: ClockOf): Promise<string> {
  const reader = await db(env)
    .select({ chosen: schema.users.timezone, seen: schema.users.emailTimezone })
    .from(schema.users)
    .where(eq(schema.users.id, person))
    .get()
  return reader?.chosen ?? reader?.seen ?? (await campaignZone(env, campaign))
}
