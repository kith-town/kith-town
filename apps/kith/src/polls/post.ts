import { eq, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { SETTING_KEYS, getSetting } from '../db/settings.ts'
import { escapeMarkdown } from '../discord/markdown.ts'
import { dmPlayers, messageUrl } from '../attendance/player-dm.ts'
import { circleOf } from '../circles/index.ts'
import { throughGovernor } from '../discord/governor.ts'
import { asDiscordFailure, postMessage } from '../discord/rest.ts'
import { ORIGIN } from '../origins.ts'
import { claim, record, recordFailure, release } from '../projection/publications.ts'
import { pollClosedNotice, renderPollPost } from './render.ts'
import { pollView } from './rows.ts'
import { pickRefused } from './settle.ts'

/**
 * Posting the poll post — once, and from a job.
 *
 * The same shape `src/attendance/post.ts` proved, for the same reasons: the id
 * is recorded and then forgotten, the guard is a claim in `publications` written
 * *before* the call rather than the stored id, and a 4xx releases the claim
 * while a 5xx or a lost connection does not. Not hearing a clear no is not the
 * same as it not having happened, and a second poll post with a live select is
 * the one thing send-only cannot undo — two posts means two selects, and the
 * answers split between them with nothing able to say which counted.
 *
 * From a job rather than from inside the interaction that opened the poll, so
 * every outbound message stays inside `GuildGovernor` and off the interaction's
 * three-second budget. Nothing arms `poll.post` yet; the two opening paths are
 * six and ten slices up.
 */
export async function postPollPost(env: Env, pollId: string): Promise<string | undefined> {
  const poll = await db(env)
    .select()
    .from(schema.datePolls)
    .where(eq(schema.datePolls.id, pollId))
    .get()
  if (!poll) return undefined
  if (poll.discordMessageId) return poll.discordMessageId
  // Closed before it went up (its session was called off): there is nothing to ask.
  if (poll.status !== 'open') return undefined

  // The channel comes from the poll rather than from a constant: a campaign's
  // poll belongs in the campaign's channel, and an untargeted one in the
  // scheduling channel. Whoever opened it decided that, and this does not
  // second-guess it.
  const channelId = poll.discordChannelId
  const guildId = await getSetting<string>(env, SETTING_KEYS.guildId, circleOf(poll))
  // Nowhere to post. The poll is still answered on Kith.town.
  if (!channelId || !guildId) return undefined

  const ref = { surface: 'discord', kind: 'message', targetId: pollId, label: 'poll' } as const

  // Everything that can fail locally happens before the claim. A claim is
  // expensive to hold — nothing else may post while it stands — so burning one
  // on an unseeded guild id or a render bug would suppress this post for good.
  const view = await pollView(env, pollId, new Date())
  if (!view) return undefined
  const payload = renderPollPost(view)

  const { mine, publication } = await claim(env, ref, channelId)

  if (!mine) {
    // It went up and only the `date_polls` write was lost. Heal from the ledger.
    if (publication.remoteId) {
      await rememberMessageId(env, pollId, channelId, publication.remoteId)
      return publication.remoteId
    }
    // A claim with no id: an earlier attempt reached Discord and we never
    // learned the outcome. The failure this prefers is no post.
    return undefined
  }

  let message: Awaited<ReturnType<typeof postMessage>>
  try {
    message = await throughGovernor(env, guildId, () => postMessage(env, channelId, payload))
  } catch (error) {
    if (refused(error)) await release(env, ref)
    else await recordFailure(env, ref, String(error))
    throw error
  }

  await record(env, ref, message.id)
  await rememberMessageId(env, pollId, channelId, message.id)

  return message.id
}

function rememberMessageId(
  env: Env,
  pollId: string,
  channelId: string,
  messageId: string
): Promise<unknown> {
  return db(env)
    .update(schema.datePolls)
    .set({
      discordChannelId: channelId,
      discordMessageId: messageId,
      updatedAt: sql`(unixepoch())`
    })
    .where(eq(schema.datePolls.id, pollId))
}

/** Discord read the request and declined it, so nothing was created. 5xx is not this. */
function refused(error: unknown): boolean {
  const failure = asDiscordFailure(error)
  return failure !== undefined && failure.status >= 400 && failure.status < 500
}

/**
 * The close notice: a new message, once.
 *
 * It never touches the poll post — there is nothing to edit under send-only and
 * no code path here that could. Guarded by its own labelled publication row, so
 * a redelivered `poll.close` job posts nothing further.
 */
export async function postCloseNotice(env: Env, pollId: string): Promise<string | undefined> {
  const poll = await db(env)
    .select()
    .from(schema.datePolls)
    .where(eq(schema.datePolls.id, pollId))
    .get()
  if (!poll || !poll.discordChannelId) return undefined

  // A poll somebody already canonised does not need telling that answering has
  // stopped.
  if (poll.status !== 'open') return undefined

  const ref = {
    surface: 'discord',
    kind: 'message',
    targetId: pollId,
    label: 'poll-closed'
  } as const

  const view = await pollView(env, pollId, new Date())
  if (!view) return undefined
  const payload = pollClosedNotice(view)
  const guildId = await getSetting<string>(env, SETTING_KEYS.guildId, circleOf(poll))
  if (!guildId) return undefined

  const { mine, publication } = await claim(env, ref, poll.discordChannelId)
  if (!mine) return publication.remoteId ?? undefined

  let message: Awaited<ReturnType<typeof postMessage>>
  try {
    message = await throughGovernor(env, guildId, () =>
      postMessage(env, poll.discordChannelId as string, payload)
    )
  } catch (error) {
    if (refused(error)) await release(env, ref)
    else await recordFailure(env, ref, String(error))
    throw error
  }

  await record(env, ref, message.id)
  return message.id
}

/**
 * A table's date poll, DMed to its players too when its GM asked for that
 * (`dmPlayers`): it is open, and where to answer. The poll's post is where the
 * answer goes; the DM points there.
 */
export async function dmPoll(
  env: Env,
  pollId: string,
  messageId: string | undefined
): Promise<void> {
  const poll = await db(env)
    .select({ poll: schema.datePolls, table: schema.campaigns.name })
    .from(schema.datePolls)
    .innerJoin(schema.campaigns, eq(schema.campaigns.id, schema.datePolls.campaignId))
    .where(eq(schema.datePolls.id, pollId))
    .get()
  if (!poll?.poll.campaignId) return
  const { discordChannelId, status } = poll.poll
  const guildId = await getSetting<string>(env, SETTING_KEYS.guildId, circleOf(poll.poll))
  // Its post didn't go up, or there is nothing left to answer.
  if (!guildId || (!messageId && (discordChannelId || status !== 'open'))) return
  if (await pickRefused(env, poll.poll)) return
  const where = discordChannelId && messageId && messageUrl(guildId, discordChannelId, messageId)
  await dmPlayers(env, {
    campaignId: poll.poll.campaignId,
    targetId: pollId,
    label: 'poll-dm',
    // Everybody it asks: a campaign still forming has sign-ups its channel may not show it to.
    signedUp: true,
    content: [
      `**${escapeMarkdown(poll.table)}** ${poll.poll.targetSessionId ? 'needs a new date' : 'is looking for its first day'}.`,
      where
        ? `Tick every one you can make: ${where}`
        : `Tick every one you can make in your Kith.town inbox: ${ORIGIN}/inbox`
    ].join('\n')
  })
}
