import type { PersonId } from '../people.ts'
import { eq } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { SETTING_KEYS, getSetting } from '../db/settings.ts'
import { parseDates, type ParseResult } from '../polls/parse-dates.ts'
import { openPoll } from '../polls/open.ts'
import type { WinRule } from '../polls/win-rule.ts'
import { isStagingParent, schedulingChannel } from '../projection/staging.ts'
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
  | { ok: true; pollId: string }
  | { ok: false; error: string; status: 400 | 409 | 503 }

const RULES = new Set<WinRule>([
  'min_players',
  'quorum_of_roster',
  'best_available',
  'organiser_picks'
])

/** Four hours, when the game does not say and the form does not either. */
const DEFAULT_DURATION_MINUTES = 240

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
  const timeZone =
    (await getSetting<string>(env, SETTING_KEYS.timezone, circleId)) ?? 'Europe/London'
  const minutes =
    (typeof body.durationMinutes === 'number' ? body.durationMinutes : undefined) ??
    game?.defaultDurationMinutes ??
    DEFAULT_DURATION_MINUTES

  const nowUnix = Date.now() / 1000
  if (slots?.some(slot => slot.startsAt <= nowUnix))
    return { ok: false, error: 'One of those times has already gone by.', status: 400 }
  if (slots?.some(slot => slot.endsAt <= slot.startsAt || slot.endsAt > slot.startsAt + 86_400))
    return { ok: false, error: 'A session ends after it starts, within a day.', status: 400 }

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

  // A test campaign's or test game's poll goes to Staging, like its posts. A
  // poll to move a session is its campaign's, whether or not the caller said so.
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
  const staging = await isStagingParent(env, { campaignId: pollCampaignId, gameId })
  // A poll to move a session goes where the bot's own modal puts it: the
  // table's channel first. A forming table's poll stays in the scheduling (or
  // Staging) channel, where the sign-ups who vote on it can see it.
  const tableChannel =
    pollCampaignId && typeof body.targetSessionId === 'string'
      ? ((
          await db(env)
            .select({ channelId: schema.campaigns.discordChannelId })
            .from(schema.campaigns)
            .where(eq(schema.campaigns.id, pollCampaignId))
            .get()
        )?.channelId ?? undefined)
      : undefined
  const opened = await openPoll(env, {
    // Signed in, so Kith has a row for them already.
    actor: { person: actorUserId },
    ...(gameId ? { gameId } : {}),
    ...(typeof body.campaignId === 'string' ? { campaignId: body.campaignId } : {}),
    ...(typeof body.targetSessionId === 'string' ? { targetSessionId: body.targetSessionId } : {}),
    ...(winRule ? { winRule } : {}),
    ...(typeof body.winThreshold === 'number' ? { winThreshold: body.winThreshold } : {}),
    channelId: tableChannel ?? (await schedulingChannel(env, staging, circleId)) ?? undefined,
    dates: parsed.dates,
    now: new Date()
  })

  if (opened.ok) return { ok: true, pollId: opened.pollId }

  switch (opened.reason) {
    case 'needs-campaign':
      return {
        ok: false,
        error: 'a poll moves a session or finds a forming campaign its slot',
        status: 400
      }
    case 'no-dates':
      return { ok: false, error: 'say which days might work', status: 400 }
    case 'already-open':
      // The same sentence the bot gives, because it is the same refusal coming
      // from the same partial unique index.
      return { ok: false, error: 'there is already a poll open for that', status: 409 }
    default:
      return {
        ok: false,
        // A missing setting, not a refused person — the same shape the roles
        // check uses when the organiser role has not been seeded.
        error: `setting ${staging ? SETTING_KEYS.stagingChannelId : SETTING_KEYS.schedulingChannelId} is not seeded — there is nowhere to post`,
        status: 503
      }
  }
}
