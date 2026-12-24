import { eq, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { SETTING_KEYS, getSetting, requireGuildId } from '../db/settings.ts'
import { throughGovernor } from '../discord/governor.ts'
import {
  isThreadAlreadyStarted,
  postMessage,
  refusesChannel,
  startThreadFromMessage
} from '../discord/rest.ts'
import { claim, find, record, release } from '../projection/publications.ts'
import { targetZone } from '../campaigns/clock.ts'
import { sessionTitle, targetCircle, type ProjectionTarget } from '../projection/target.ts'
import type { MessagePayload } from './render.ts'
import { campaignChannel, isStaging, schedulingChannel } from '../projection/staging.ts'

/**
 * A thread per session.
 *
 * Roughly twenty-six attendance posts a year per campaign, plus reminders,
 * jeopardy notices, reschedules and a recap. Left in the channel they bury it;
 * in a thread they are one line per session and the channel reads as a list of
 * sessions, which is what it is.
 *
 * The thread hangs off the attendance post rather than being made first,
 * because that way the post *is* the thread's opening message — one object
 * instead of two, and the title is Kith's either way since it names the thread
 * at creation.
 *
 * Kith never unarchives it and never edits anything in it. A thread archives
 * itself after a week of quiet, which is the right amount of time after a
 * session and exactly as much attention as it deserves afterwards.
 */
const ARCHIVE_MINUTES = 10_080

export async function startSessionThread(
  env: Env,
  target: ProjectionTarget
): Promise<string | undefined> {
  const { session } = target
  if (session.threadId) return session.threadId

  // No post means nothing to hang a thread on. The post job runs first and this
  // rides on the back of it, so this is the "post failed" case, not a race.
  if (!session.discordMessageId) return undefined

  const channelId = await channelOf(env, target)
  if (!channelId) return undefined

  const ref = { surface: 'discord', kind: 'thread', targetId: session.id } as const
  const { mine, publication } = await claim(env, ref, channelId)

  if (!mine) {
    // Made already, and only the `sessions` write was lost. Heal from the ledger
    // — the same shape as the attendance post, for the same reason.
    if (publication.remoteId) {
      await rememberThreadId(env, session.id, publication.remoteId)
      return publication.remoteId
    }
    return undefined
  }

  const circleId = targetCircle(target)
  const guildId = await requireGuildId(env, circleId)
  const timeZone = await targetZone(env, target)
  let threadId: string
  try {
    const thread = await throughGovernor(env, guildId, () =>
      startThreadFromMessage(env, channelId, session.discordMessageId as string, {
        name: threadName(target, timeZone),
        auto_archive_duration: ARCHIVE_MINUTES
      })
    )
    threadId = thread.id
  } catch (error) {
    // Discord allows one thread per message, so this is the crash window
    // answering back: the thread exists, we made it, and we still do not know
    // its id. The claim stays, because a second attempt cannot succeed either
    // and blanking it would only produce this same answer again.
    if (isThreadAlreadyStarted(error)) return undefined
    await release(env, ref)
    // It may post here but not open threads: later posts go in the channel.
    if (refusesChannel(error)) return undefined
    throw error
  }

  await record(env, ref, threadId)
  await rememberThreadId(env, session.id, threadId)
  return threadId
}

/**
 * Where a later post about this session goes. Everything after the attendance
 * post — reminders, jeopardy, the confirmed notice, the recap — belongs in the
 * thread; the campaign channel is the fallback for a session that never got one,
 * or whose thread was deleted or closed to Kith.
 */
export async function postToSession(
  env: Env,
  target: ProjectionTarget,
  payload: MessagePayload
): Promise<string | undefined> {
  const { threadId } = target.session
  const guildId = await requireGuildId(env, targetCircle(target))
  const post = async (to: string) =>
    (await throughGovernor(env, guildId, () => postMessage(env, to, payload))).id

  if (threadId) {
    try {
      return await post(threadId)
    } catch (error) {
      if (!refusesChannel(error)) throw error
      const channelId = await channelOf(env, target)
      if (channelId) return post(channelId)
      // A campaign with no channel of its own is on Kith.town only, so there is
      // nothing to wait for. A session of no campaign is only missing its circle's
      // scheduling channel: there the refusal stands, and the job tries again.
      if (target.campaign) return undefined
      throw error
    }
  }
  const channelId = await channelOf(env, target)
  return channelId ? post(channelId) : undefined
}

/**
 * `Session 12 — 20 September`, which is what a channel's thread list reads as.
 *
 * The date is rendered in the **guild's** zone, not UTC. A thread name is plain
 * text — Discord renders no `<t:…>` in one — so this is one of the few places
 * Kith has to pick a zone, and picking the server's would name a Friday-evening
 * session after Saturday for anybody far enough east. The zone arrives as an
 * argument, like every other ambient value in this repo's pure functions.
 */
export function threadName(target: ProjectionTarget, timeZone = 'UTC'): string {
  const when = new Date(target.session.startsAt * 1000).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    timeZone
  })
  const title = sessionTitle(target)
  // Discord's ceiling is 100 characters, and a truncated name is better than a
  // rejected creation.
  return `${title} — ${when}`.slice(0, 100)
}

/**
 * Where a post about this session would go, without posting anything.
 *
 * Exported so a caller holding a claim can resolve the destination *before*
 * taking it — see `postNoticeOnce`.
 */
export async function destinationFor(
  env: Env,
  target: ProjectionTarget
): Promise<string | undefined> {
  return target.session.threadId ?? (await channelOf(env, target))
}

/** Whether what happens to it is said in Discord at all: its circle has a server, and it a channel there. */
export async function tellsDiscord(env: Env, target: ProjectionTarget): Promise<boolean> {
  const guildId = await getSetting<string>(env, SETTING_KEYS.guildId, targetCircle(target))
  return Boolean(guildId && (await destinationFor(env, target)))
}

/**
 * The channel a session's posts belong in: its campaign's own, and nowhere when
 * it has none (`campaignChannel`). A session of no campaign goes in its circle's
 * scheduling channel.
 */
export async function channelOf(
  env: Env,
  target: Pick<ProjectionTarget, 'campaign'>
): Promise<string | undefined> {
  const { campaign } = target
  if (!campaign) return schedulingChannel(env, false, targetCircle(target))
  return campaignChannel(env, campaign.discordChannelId, isStaging(target), targetCircle(target))
}

function rememberThreadId(env: Env, sessionId: string, threadId: string): Promise<unknown> {
  return db(env)
    .update(schema.sessions)
    .set({ threadId, updatedAt: sql`(unixepoch())` })
    .where(eq(schema.sessions.id, sessionId))
}

/** For the tests, and for anything that wants the id without the session row. */
export function threadPublication(env: Env, sessionId: string) {
  return find(env, { surface: 'discord', kind: 'thread', targetId: sessionId })
}
