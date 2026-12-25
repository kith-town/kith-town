import { and, eq, isNull, sql } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import { throughGovernor } from '../discord/governor.ts'
import { asDiscordFailure, postMessage } from '../discord/rest.ts'
import {
  claimOrRetry,
  onceNonce,
  record,
  recordFailure,
  release
} from '../projection/publications.ts'
import { targetCircle, type ProjectionTarget } from '../projection/target.ts'
import { attendanceRows } from './rows.ts'
import { ORIGIN } from '../origins.ts'
import { renderDayOfPost } from './render.ts'
import { channelOf } from './thread.ts'
import { NotYet } from '../jobs/not-yet.ts'
import { getSetting, SETTING_KEYS } from '../db/settings.ts'
import { escapeMarkdown, noteText } from '../discord/markdown.ts'
import { sessionTitle } from '../projection/target.ts'
import { dmPlayers, messageUrl } from './player-dm.ts'

/**
 * The day-of reminder, posted once, in the campaign's own channel.
 *
 * Its own message under its own label rather than the session's attendance post,
 * for two reasons. A session can already have a signup post from before running
 * campaigns stopped taking signups, and the reminder still has to go up beside
 * it. And the label is the *date*, not the session — the same reasoning as
 * `jeopardyLabel` — so a session moved to another day is reminded again on that
 * day rather than finding the old claim standing.
 *
 * Send-only like everything else: claimed before the call, recorded after, and
 * never touched again except by a click on it rewriting it with UPDATE_MESSAGE.
 */
export function dayOfLabel(startsAt: number): string {
  return `day-of:${startsAt}`
}

/** How often a campaign with nowhere to post is looked at again, until it starts. */
const NO_CHANNEL_WAIT = 600

export async function postDayOfOnce(env: Env, target: ProjectionTarget): Promise<string> {
  const { session } = target
  const channelId = await channelOf(env, target)
  const guildId = await getSetting<string>(env, SETTING_KEYS.guildId, targetCircle(target))
  // Nowhere to post: a campaign with no channel, or whose circle has no server.
  // That is how it is set up, not a failure; one picked later today still counts.
  if (!channelId || !guildId) {
    // The players its GM has DMed still are, pointed at Kith.town. On hold, not
    // until its GM has picked: this comes round again.
    if (guildId && session.state !== 'JEOPARDY') await dmDayOf(env, target, undefined)
    throw new NotYet(NO_CHANNEL_WAIT, `nowhere to remind ${session.id}`)
  }

  // Everything that can fail locally, before the claim — see `postAttendancePost`.
  const payload = renderDayOfPost({
    target,
    rows: await attendanceRows(env, session.id),
    asOf: new Date()
  })

  const ref = {
    surface: 'discord',
    kind: 'message',
    targetId: session.id,
    label: dayOfLabel(session.startsAt)
  } as const
  const claimed = await claimOrRetry(env, ref, channelId)
  // Already up. Heal the session's column, in case only that write was lost.
  if (!claimed.mine) {
    await adopt(env, target, claimed.remoteId)
    return claimed.remoteId
  }

  const body = { ...payload, ...(await onceNonce(ref)) }
  let message: Awaited<ReturnType<typeof postMessage>>
  try {
    message = await throughGovernor(env, guildId, () => postMessage(env, channelId, body))
  } catch (error) {
    // A 4xx is Discord refusing, so nothing went up and a retry should be
    // allowed. Anything else may have posted, so the claim stays, with why, for
    // the retry to take: no reminder at all is worse than the rare one twice.
    const failure = asDiscordFailure(error)
    if (failure && failure.status >= 400 && failure.status < 500) await release(env, ref)
    else await recordFailure(env, ref, String(error))
    throw error
  }

  await record(env, ref, message.id)
  await adopt(env, target, message.id)
  return message.id
}

/**
 * The reminder becomes the session's post when it has none, so the session's
 * thread hangs off it and every later notice — a move, a date poll, the recap —
 * goes into that thread rather than the campaign channel. A session that kept
 * an older signup post keeps that one as its anchor.
 */
async function adopt(env: Env, target: ProjectionTarget, messageId: string): Promise<void> {
  if (target.session.discordMessageId) return
  await db(env)
    .update(schema.sessions)
    .set({ discordMessageId: messageId, updatedAt: sql`(unixepoch())` })
    .where(and(eq(schema.sessions.id, target.session.id), isNull(schema.sessions.discordMessageId)))
}

/**
 * The day-of reminder, DMed to the table's players too when its GM asked for
 * that (`dmPlayers`): when it starts, and where to answer.
 */
export async function dmDayOf(
  env: Env,
  target: ProjectionTarget,
  /** The post to point at; without one, their Kith.town inbox. */
  messageId: string | undefined
): Promise<void> {
  if (!target.campaign) return
  const [channelId, guildId] = await Promise.all([
    channelOf(env, target),
    getSetting<string>(env, SETTING_KEYS.guildId, targetCircle(target))
  ])
  const where = channelId && guildId && messageId ? messageUrl(guildId, channelId, messageId) : null
  // A Session 0 before the table starts goes by who said yes (`quorumOf`), so it asks for that.
  const ask =
    target.campaign.state === 'FORMING'
      ? 'Coming? Say so, or that you can’t make it,'
      : 'Can’t make it? Holler'
  await dmPlayers(env, {
    signedUp: true,
    campaignId: target.campaign.id,
    targetId: target.session.id,
    label: `day-of-dm:${target.session.startsAt}`,
    content: [
      `**${escapeMarkdown(sessionTitle(target))}** is today, <t:${target.session.startsAt}:t>.`,
      ...(target.session.note ? [noteText(target.session.note)] : []),
      where ? `${ask} on its post: ${where}` : `${ask} in your Kith.town inbox: ${ORIGIN}/inbox`
    ].join('\n')
  })
}
