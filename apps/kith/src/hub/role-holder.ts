import { and, eq, isNull } from 'drizzle-orm'
import { circleOf } from '../circles/index.ts'
import { db, schema } from '../db/index.ts'
import { getSetting, SETTING_KEYS } from '../db/settings.ts'
import { asDiscordFailure } from '../discord/rest.ts'
import { memberOf } from '../discord/to-person.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { siteVisibility } from '../projection/staging.ts'
import { withTimeout } from '../sites.ts'

/** How long a yes stands: an open page asks every few seconds. */
const YES_MS = 60_000
/** How long a no stands for an open page, which a stranger's is, and for a press. */
const NO_MS = 5 * 60_000
const PRESS_NO_MS = 10_000
/** How long an answer is kept for when Discord can't be asked: an evening. */
const KEPT_SECONDS = 12 * 3600
/** How long Discord has to answer, and how long pages let it be when it didn't. */
const ASK_MS = 3_000
const REST_SECONDS = 60
/** Unknown Member, Unknown User, Unknown Guild, Missing Access. */
const NOT_THERE = [10007, 10013, 10004, 50001]

/**
 * What Discord said last, in Cloudflare's cache: it goes by itself, and holds
 * nobody's data for long. A cache that fails costs a question, never a press.
 */
const cached = <T>(...parts: string[]) => {
  const url = `https://role-holder.kith.internal/${parts.map(encodeURIComponent).join('/')}`
  const missed = (error: unknown) => {
    console.warn('stop sign: the cache failed', String(error))
    return undefined
  }
  return {
    read: async (): Promise<T | undefined> =>
      caches.default
        .match(url)
        .then(found => found?.json<T>())
        .catch(missed),
    keep: async (value: T, seconds: number): Promise<void> =>
      caches.default
        .put(url, Response.json(value, { headers: { 'Cache-Control': `max-age=${seconds}` } }))
        .catch(missed)
  }
}

/** The campaign, unless it is off, or hidden from everybody but its circle's GM. */
async function openCampaign(env: Env, id: string) {
  const { campaigns } = schema
  const campaign = await db(env)
    .select({
      roleId: campaigns.discordRoleId,
      circleId: campaigns.circleId,
      visibility: campaigns.visibility,
      staging: campaigns.staging
    })
    .from(campaigns)
    .where(and(eq(campaigns.id, id), isNull(campaigns.offAt)))
    .get()
  return campaign && siteVisibility(campaign.visibility, campaign.staging) !== 'organisers'
    ? campaign
    : undefined
}

/**
 * Whether somebody has the campaign's role in its Discord server, as Discord says
 * it now: a GM may hand it out there, with nothing said to Kith.town. Never of a
 * campaign hidden from everybody but its circle's GM. The role alone decides (Jrvs,
 * 2026-12-23): somebody taken off the roster has a stop sign until it is taken off
 * them in Discord, which Kith never does itself (`game-role.ts`).
 *
 * While Discord can't be asked an earlier yes stands, and anything else is
 * undefined: nobody knows. Not through the
 * governor, whose queue is for what Kith sends: an alert mustn't wait behind who
 * is looking at a page.
 */
export async function holdsRole(
  env: Env,
  campaignId: string,
  person: PersonId,
  {
    press,
    told
  }: {
    press: boolean
    /** Their roles in the server they are in just now, where Discord said them itself: nothing to ask. */
    told?: { guildId: string; roles: readonly string[] } | undefined
  }
): Promise<boolean | undefined> {
  const campaign = await openCampaign(env, campaignId)
  if (!campaign?.roleId) return false
  const { roleId } = campaign
  const guildId = await getSetting<string>(env, SETTING_KEYS.guildId, circleOf(campaign))
  if (!guildId) return false
  if (told?.guildId === guildId) return told.roles.includes(roleId)

  const answer = cached<{ holds: boolean; at: number }>(guildId, roleId, person)
  const resting = cached<{ asked: boolean }>(guildId, 'resting')
  const last = await answer.read()
  const stands = last?.holds ? YES_MS : press ? PRESS_NO_MS : NO_MS
  if (last && last.at > Date.now() - stands) return last.holds
  const keep = async (holds: boolean) => {
    await answer.keep({ holds, at: Date.now() }, KEPT_SECONDS)
    return holds
  }
  // A press tries all the same, unless Discord itself asked to be let be.
  const rest = await resting.read()
  if (rest && (rest.asked || !press)) return last?.holds || undefined
  try {
    const { roles } = await withTimeout(memberOf(env, guildId, person), ASK_MS)
    return keep(roles.includes(roleId))
  } catch (error) {
    const failure = asDiscordFailure(error)
    // Not in the server, no Discord at all, no such server, or one Kith was put out of.
    // By its code: a bare 403 or 404 may be Discord's front door, which knows nobody.
    if (NOT_THERE.includes(failure?.code ?? 0)) return keep(false)
    const asked = failure?.status === 429
    if (asked || !(await resting.read())) {
      // As long as Discord asks for, where it says.
      const wanted = failure?.retryAfterMs
      await resting.keep({ asked }, wanted ? Math.ceil(wanted / 1000) : REST_SECONDS)
      console.warn('stop sign: Discord didn’t say who has the role', campaignId, String(error))
    }
    return last?.holds || undefined
  }
}

/** Whether a press of theirs is up here: theirs to see and take down, whatever became of the role, while it is open. */
export async function hasPressUp(env: Env, campaignId: string, person: PersonId): Promise<boolean> {
  const { stopSigns } = schema
  const up = await db(env)
    .select({ id: stopSigns.id })
    .from(stopSigns)
    .where(
      and(
        eq(stopSigns.gameKind, 'campaign'),
        eq(stopSigns.gameId, campaignId),
        eq(stopSigns.userId, person),
        isNull(stopSigns.liftedAt)
      )
    )
    .get()
  return up !== undefined && (await openCampaign(env, campaignId)) !== undefined
}
