import type { PersonId } from '../people.ts'
import { eq } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { zoneById } from '../campaigns/clock.ts'
import { SETTING_KEYS } from '../db/settings.ts'
import { parseDates, type ParseResult } from '../polls/parse-dates.ts'
import { openPoll } from '../polls/open.ts'
import type { WinRule } from '../polls/win-rule.ts'
import { YEAR_SECONDS } from '../sessions/add.ts'
import { isStagingParent, campaignChannel, schedulingChannel } from '../projection/staging.ts'
import { circleForPoll } from '../circles/index.ts'

/**
 * The console's way in to the same `openPoll` the modal uses.
 *
 * A caller, not a second implementation. Everything that decides what a poll is
 * lives in `src/polls/open.ts`; this reads a form body, parses the dates with
 * the same pure function the modal does, and hands over.
 */
export interface ConsolePollBody {
  /**
   * The session this poll is about moving. Set for the session rail's action;
   * absent for a forming campaign's poll, which names its campaign instead.
   */
  targetSessionId?: unknown
  gameId?: unknown
  campaignId?: unknown
  winRule?: unknown
  winThreshold?: unknown
  /** The same one-per-line paragraph the modal takes. */
  dates?: unknown
  /** The days with their hours already picked, in place of `dates`. */
  slots?: { startsAt: number; endsAt: number }[] | undefined
  durationMinutes?: unknown
}

export type ConsolePollResult =
  { ok: true; pollId: string } | { ok: false; error: string; status: 400 | 409 }

const RULES = new Set<WinRule>([
  'min_players',
  'quorum_of_roster',
  'best_available',
  'organiser_picks'
])

/** Four hours, when the game does not say and the form does not either. */
const DEFAULT_DURATION_MINUTES = 240

/** Why days picked with their hours can't be asked about, if they can't. */
export function slotsRefused(slots: { startsAt: number; endsAt: number }[]): string | undefined {
  const now = Date.now() / 1000
  if (slots.some(({ startsAt }) => startsAt <= now))
    return 'One of those times has already gone by.'
  if (slots.some(({ startsAt, endsAt }) => endsAt <= startsAt || endsAt > startsAt + 86_400))
    return 'A session ends after it starts, within a day.'
  if (new Set(slots.map(({ startsAt, endsAt }) => `${startsAt}-${endsAt}`)).size < slots.length)
    return 'The same day and time is there twice.'
  return undefined
}

export async function openPollFromConsole(
  env: Env,
  body: ConsolePollBody,
  actorUserId: PersonId
): Promise<ConsolePollResult> {
  const gameId = typeof body.gameId === 'string' ? body.gameId : undefined
  const winRule =
    typeof body.winRule === 'string' && RULES.has(body.winRule as WinRule)
      ? (body.winRule as WinRule)
      : undefined

  // A rule the form does not know is a rule Kith does not have. Storing it
  // would mean a poll that can never be decided.
  if (body.winRule !== undefined && !winRule) {
    return { ok: false, error: 'that is not a win rule Kith.town knows', status: 400 }
  }
  const { slots } = body
  if (!slots && (typeof body.dates !== 'string' || body.dates.trim() === '')) {
    return { ok: false, error: 'say which days might work, one per line', status: 400 }
  }

  const game = gameId
    ? await db(env).select().from(schema.games).where(eq(schema.games.id, gameId)).get()
    : undefined

  // The poll's circle, found the way `openPoll` finds it.
  const circleId = await circleForPoll(
    env,
    typeof body.campaignId === 'string' ? body.campaignId : undefined,
    gameId,
    typeof body.targetSessionId === 'string' ? body.targetSessionId : undefined
  )
  // A poll to move a session is its campaign's, whether or not the caller said so.
  const targetCampaignId =
    typeof body.targetSessionId === 'string'
      ? ((
          await db(env)
            .select({ campaignId: schema.sessions.campaignId })
            .from(schema.sessions)
            .where(eq(schema.sessions.id, body.targetSessionId))
            .get()
        )?.campaignId ?? undefined)
      : undefined
  const pollCampaignId = typeof body.campaignId === 'string' ? body.campaignId : targetCampaignId
  const timeZone = await zoneById(env, pollCampaignId, circleId)
  const minutes =
    (typeof body.durationMinutes === 'number' ? body.durationMinutes : undefined) ??
    game?.defaultDurationMinutes ??
    DEFAULT_DURATION_MINUTES

  const wrong = slots && slotsRefused(slots)
  if (wrong) return { ok: false, error: wrong, status: 400 }

  const parsed: ParseResult = slots
    ? { ok: true, dates: slots.map(slot => ({ ...slot, source: '' })) }
    : parseDates({
        text: body.dates as string,
        timeZone,
        durationSeconds: minutes * 60,
        now: new Date()
      })

  if (!parsed.ok) {
    return {
      ok: false,
      status: 400,
      error: parsed.tooMany
        ? `that is ${parsed.tooMany} dates — a poll takes ten`
        : `could not read: ${parsed.unreadable.join('; ')}`
    }
  }

  // The date that wins is made a session, which can be no further out (`addSession`).
  const furthest = Date.now() / 1000 + YEAR_SECONDS
  if (!body.targetSessionId && parsed.dates.some(date => date.startsAt > furthest))
    return { ok: false, error: 'Pick days within a year from now.', status: 400 }

  // A test campaign's or test game's poll goes to Staging, like its posts.
  const staging = await isStagingParent(env, { campaignId: pollCampaignId, gameId })
  // A campaign's poll, to move a session or to find its first day, goes in the
  // campaign's own channel, or nowhere but Kith.town.
  const channelId = pollCampaignId
    ? await campaignChannel(
        env,
        (
          await db(env)
            .select({ channelId: schema.campaigns.discordChannelId })
            .from(schema.campaigns)
            .where(eq(schema.campaigns.id, pollCampaignId))
            .get()
        )?.channelId,
        staging,
        circleId
      )
    : await schedulingChannel(env, staging, circleId)
  const opened = await openPoll(env, {
    // Signed in, so Kith has a row for them already.
    actor: { person: actorUserId },
    ...(gameId ? { gameId } : {}),
    ...(typeof body.campaignId === 'string' ? { campaignId: body.campaignId } : {}),
    ...(typeof body.targetSessionId === 'string' ? { targetSessionId: body.targetSessionId } : {}),
    ...(winRule ? { winRule } : {}),
    ...(typeof body.winThreshold === 'number' ? { winThreshold: body.winThreshold } : {}),
    channelId,
    dates: parsed.dates,
    now: new Date()
  })

  if (opened.ok) return { ok: true, pollId: opened.pollId }

  switch (opened.reason) {
    case 'needs-campaign':
      return {
        ok: false,
        error: 'This campaign has its regular time already, so it isn’t looking for a first date.',
        status: 400
      }
    case 'no-dates':
      return { ok: false, error: 'say which days might work', status: 400 }
    case 'already-open':
      // The same sentence the bot gives, because it is the same refusal coming
      // from the same partial unique index.
      return {
        ok: false,
        error: 'There’s a date poll open already. Settle that one first.',
        status: 409
      }
  }
}
