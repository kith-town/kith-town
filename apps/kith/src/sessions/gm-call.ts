import { openDmTo } from '../discord/to-person.ts'
import { discordOf } from '../db/users.ts'
import { and, eq, inArray, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { RESCHEDULE_CHOSEN } from '../db/audit.ts'
import { db, schema } from '../db/index.ts'
import { targetZone } from '../campaigns/clock.ts'
import { SETTING_KEYS, getSetting } from '../db/settings.ts'
import { throughGovernor } from '../discord/governor.ts'
import { isClosedDm, postMessage } from '../discord/rest.ts'
import { encodeCustomId } from '../discord/custom-id.ts'
import { escapeMarkdown } from '../discord/markdown.ts'
import { ButtonStyle, ComponentType } from '../discord/types.ts'
import { claim, find, forget, publicationId, record, release } from '../projection/publications.ts'
import {
  loadProjectionTarget,
  sessionTitle,
  targetCircle,
  type ProjectionTarget
} from '../projection/target.ts'
import { attendanceRows } from '../attendance/rows.ts'
import { outKey } from '../attendance/out-key.ts'
import { onHoldLabel } from '../notify/email-reminders.ts'
import { armNews } from '../notify/news-job.ts'
import { quorumOf } from '../attendance/quorum.ts'
import { gmOf } from '../campaigns/roster.ts'
import { adminUser, askedForCircle } from '../discord/admin-dm.ts'
import { rearm, rearmStatement } from '../jobs/arm.ts'
import { NotYet } from '../jobs/not-yet.ts'
import { RESCHEDULE_JOB, proposalsFor } from '../polls/reschedule.ts'
import { gmAnswered } from './gm-answered.ts'
import { cancelSession } from './lifecycle.ts'
import type { MessagePayload } from '../attendance/render.ts'
import { type PersonId, mention } from '../people.ts'

/**
 * Somebody on the roster can't make it. The GM decides what that means.
 *
 * Under the unanimous rule one `out` is enough to put the evening in doubt, but
 * it is not enough to decide anything. Jrvs, 2026-11-24: "We need the DM to make
 * a decision before anything happens." So the veto marks the session JEOPARDY
 * (on hold, internally) and arms this job, and the job DMs the GM one question
 * with three buttons:
 *
 * - **Play without them**: `playWithout`. Their "out" stands and holds nothing
 *   up; the table is told it's on.
 * - **Call it off**: `cancelSession`, which takes the Discord event and the Kith
 *   calendar entry down and posts the "It's off" note in the campaign's own
 *   scheduling channel.
 * - **Find another date**: arms the reschedule job that used to run straight off
 *   the click, which opens the whole-roster date poll on the next few evenings.
 *
 * Nothing goes into the channel until the GM answers. A GM is the only person
 * the bot DMs about a game.
 *
 * The ask is claimed once per session **and date** (a session that moved and is
 * vetoed again on its new date is a new question), and the claim is dropped
 * when the objection is taken back, so a fresh `out` later asks again.
 */
export const GM_ASK_JOB = 'session.gm-ask'

export function gmAskJob(sessionId: string, by: string) {
  return {
    id: `${GM_ASK_JOB}:${sessionId}`,
    kind: GM_ASK_JOB,
    payload: { sessionId, by },
    runAt: Math.floor(Date.now() / 1000)
  }
}

export function gmAskRef(sessionId: string, startsAt: number) {
  return {
    surface: 'discord',
    kind: 'message',
    targetId: sessionId,
    label: `gm-ask:${startsAt}`
  } as const
}

/** Whether the GM has already been asked about this session on this date. */
export async function gmAsked(env: Env, sessionId: string, startsAt: number): Promise<boolean> {
  return (await find(env, gmAskRef(sessionId, startsAt))) !== undefined
}

/**
 * The objection was taken back before the GM answered. The pending ask is
 * called off, and an ask already sent is forgotten so a later `out` asks again.
 * The DM itself stays where it is (send-only); its buttons re-read D1 and say
 * there is nothing to decide.
 */
export function withdrawGmAsk(env: Env, sessionId: string, startsAt: number) {
  const d = db(env)
  return Promise.all([
    d
      .update(schema.jobs)
      .set({ state: 'cancelled', claimedUntil: null, lastError: null })
      .where(
        and(eq(schema.jobs.id, `${GM_ASK_JOB}:${sessionId}`), eq(schema.jobs.state, 'pending'))
      ),
    forgetGmAsk(env, sessionId, startsAt)
  ])
}

/** The question sent about one of its dates is void, so an "out" on that date asks afresh. */
export const forgetGmAsk = (env: Env, sessionId: string, startsAt: number) =>
  Promise.all([
    forget(env, gmAskRef(sessionId, startsAt)),
    // Its email too, whoever it went to, or the next ask would skip it as sent.
    db(env)
      .delete(schema.publications)
      .where(
        and(
          eq(schema.publications.surface, 'email'),
          eq(schema.publications.targetId, sessionId),
          // Not LIKE: D1 refuses a pattern over 50 bytes, and a session's id alone can be most of that.
          sql`instr(${schema.publications.id}, ${publicationId({
            surface: 'email',
            kind: 'message',
            targetId: sessionId,
            label: `${onHoldLabel(startsAt)}:`
          })}) = 1`
        )
      )
  ])

const UNSETTLED = new Set(['SCHEDULED', 'CONFIRMED', 'JEOPARDY'])

export type AskOutcome =
  | 'asked-by-dm'
  | 'asked-in-channel'
  | 'asked-in-inbox'
  | 'already-asked'
  | 'no-gm'
  | 'no-veto'
  | 'settled'
  | 'no-session'

/** The drain's half: send the GM the question, once. */
export async function askTheGm(env: Env, sessionId: string, by?: string): Promise<AskOutcome> {
  const target = await loadProjectionTarget(env, sessionId)
  if (!target?.campaign) return 'no-session'
  if (!UNSETTLED.has(target.session.state)) return 'settled'

  // Re-read, as `openRescheduleFor` does: a minute is long enough for the
  // objection to be taken back, and a DM about a fine evening is noise.
  const rows = await attendanceRows(env, sessionId)
  const verdict = quorumOf(target, rows)
  if (verdict.rule !== 'unanimous' || verdict.vetoes.length === 0) return 'no-veto'

  const ref = gmAskRef(sessionId, target.session.startsAt)
  const circleId = targetCircle(target)
  const guildId = await getSetting<string>(env, SETTING_KEYS.guildId, circleId)
  const { mine } = await claim(env, ref)
  if (!mine) return 'already-asked'
  // The GM, or whoever answers for its circle when its roster has none.
  const gm = (await gmOf(env, target.campaign.id)) ?? (await askedForCircle(env, circleId))
  if (!gm) return pollWithoutAsking(env, ref, sessionId, by ?? verdict.vetoes[0])
  const out = new Set(verdict.vetoes)
  // No server to DM through: the evening on hold waits in the GM's Inbox.
  if (!guildId) return askInInbox(env, ref, target, out)

  const names = rows.filter(row => out.has(row.userId)).map(row => row.name)
  const payload = gmAskPayload(target, names, outKey(verdict.vetoes))

  let messageId: string
  let outcome: AskOutcome = 'asked-by-dm'
  try {
    messageId = await throughGovernor(env, guildId, async () => {
      const dm = await openDmTo(env, gm)
      return (await postMessage(env, dm.id, payload)).id
    })
  } catch (error) {
    if (!isClosedDm(error)) return failed(env, ref, error)
    // A GM without Discord decides in their Inbox, where an evening on hold
    // waits for them: the evening stays on hold, as a DM would leave it.
    const gmDiscordId = await discordOf(env, gm)
    if (gmDiscordId === null) return askInInbox(env, ref, target, out)
    // Their DMs are closed to the bot. Ask in the organisers' own channel
    // instead, naming them; never in front of the table. The buttons answer to
    // the GM alone either way.
    const channelId =
      (await getSetting<string>(env, SETTING_KEYS.approvalsChannelId, circleId)) ??
      (await getSetting<string>(env, SETTING_KEYS.stagingChannelId, circleId))
    // Nor there: it waits in their Inbox, as for a GM without Discord.
    if (!channelId) return askInInbox(env, ref, target, out)
    try {
      messageId = (
        await throughGovernor(env, guildId, () =>
          postMessage(env, channelId, {
            ...payload,
            content: `${mention(gmDiscordId)} ${payload.content}`,
            allowed_mentions: { parse: [], roles: [], users: [gmDiscordId] }
          })
        )
      ).id
      outcome = 'asked-in-channel'
    } catch (second) {
      return failed(env, ref, second)
    }
  }

  return settleAsk(env, ref, target, out, messageId, outcome)
}

/**
 * The objection may have been taken back while the question was going out, and
 * the withdrawal forgot the ask. Recording it now would bring it back and make
 * the next `out` on this date ask nobody. The DM's buttons re-read D1, so the
 * GM is told there is nothing to decide.
 */
async function settleAsk(
  env: Env,
  ref: ReturnType<typeof gmAskRef>,
  target: ProjectionTarget,
  /** Who it was asked about. */
  out: ReadonlySet<string>,
  remoteId: string,
  outcome: AskOutcome
): Promise<AskOutcome> {
  const { id } = target.session
  const now = quorumOf(target, await attendanceRows(env, id))
  if (!now.vetoes.some(who => out.has(who))) {
    await forget(env, ref)
    if (now.vetoes.length === 0) return 'no-veto'
    // The GM played without them on the site meanwhile, and somebody else has
    // dropped out since: `SessionLock` saw this ask going out and left it to it.
    await db(env)
      .update(schema.sessions)
      .set({ state: 'JEOPARDY', updatedAt: sql`(unixepoch())` })
      .where(
        and(eq(schema.sessions.id, id), inArray(schema.sessions.state, ['SCHEDULED', 'CONFIRMED']))
      )
    throw new NotYet(0, `${id} has somebody else out`)
  }
  await record(env, ref, remoteId)
  return outcome
}

/** The question waits in the GM's Inbox, and an email says that it does. */
async function askInInbox(
  env: Env,
  ref: ReturnType<typeof gmAskRef>,
  target: ProjectionTarget,
  out: ReadonlySet<string>
): Promise<AskOutcome> {
  try {
    await armNews(env, { what: 'on-hold', sessionId: ref.targetId })
  } catch (error) {
    return failed(env, ref, error)
  }
  return settleAsk(env, ref, target, out, 'inbox', 'asked-in-inbox')
}

/**
 * Nobody can be asked: there is no GM, and nobody runs its circle. The evening still can't run, so do what Kith did before
 * there was a GM to ask, and look for another date. Never a cancellation.
 * Recorded like an ask, so the clicks after this one don't open a second poll.
 */
async function pollWithoutAsking(
  env: Env,
  ref: ReturnType<typeof gmAskRef>,
  sessionId: string,
  by: string | undefined
): Promise<AskOutcome> {
  await rearm(db(env), [
    {
      id: `${RESCHEDULE_JOB}:${sessionId}`,
      kind: RESCHEDULE_JOB,
      payload: { sessionId, by },
      runAt: Math.floor(Date.now() / 1000)
    }
  ])
  await record(env, ref, 'no-gm')
  return 'no-gm'
}

/**
 * Any failure lets go of the claim so the job's retry can ask again. Unlike a
 * channel notice, a second DM to the GM after a lost response is a small price;
 * a held claim with no DM behind it would leave the evening on hold with nobody
 * told.
 */
async function failed(env: Env, ref: ReturnType<typeof gmAskRef>, error: unknown): Promise<never> {
  await release(env, ref)
  throw error
}

export function gmAskPayload(
  target: ProjectionTarget,
  names: string[],
  /** Without it, "Play without them" first says who is out. */
  out?: string
): MessagePayload {
  const { session } = target
  const who = names.length > 0 ? names.map(escapeMarkdown).join(', ') : 'Somebody on the roster'
  return {
    content: [
      `**${escapeMarkdown(sessionTitle(target))}**, <t:${session.startsAt}:F>`,
      `${who} can’t make it. Play without them, find another date, or call it off?`,
      '',
      '-# The table can see it’s on hold. No message goes out until you pick.'
    ].join('\n'),
    components: [
      {
        type: ComponentType.ACTION_ROW,
        components: [
          {
            type: ComponentType.BUTTON,
            style: ButtonStyle.PRIMARY,
            label: 'Play without them',
            custom_id: gmCallId('play', session.id, session.startsAt, out)
          },
          {
            type: ComponentType.BUTTON,
            style: ButtonStyle.SECONDARY,
            label: 'Find another date',
            custom_id: gmCallId('move', session.id, session.startsAt)
          },
          {
            type: ComponentType.BUTTON,
            style: ButtonStyle.DANGER,
            label: 'Call it off',
            custom_id: gmCallId('cancel', session.id, session.startsAt)
          }
        ]
      }
    ],
    allowed_mentions: { parse: [], roles: [] }
  }
}

export type GmChoice = 'cancel' | 'move' | 'play'

/**
 * `o1:gm:cancel-<startsAt>:<sessionId>`, and `play-<startsAt in base 36>-<out>`.
 * The date and who is out are in it so a stale ask can tell it is stale. No
 * longer than `cancel`'s: with a long campaign name there is no room for more.
 */
export function gmCallId(
  choice: GmChoice,
  sessionId: string,
  startsAt: number,
  out?: string
): string {
  const arg =
    choice === 'play'
      ? ['play', startsAt.toString(36), ...(out ? [out] : [])].join('-')
      : `${choice}-${startsAt}`
  return encodeCustomId({ action: 'gm', arg, target: sessionId })
}

export function parseGmArg(
  arg: string | undefined
): { choice: GmChoice; startsAt: number; out?: string } | undefined {
  const play = /^play-([a-z0-9]+)(?:-([a-z0-9]+))?$/.exec(arg ?? '')
  if (play) {
    const startsAt = Number.parseInt(play[1]!, 36)
    return { choice: 'play', startsAt, ...(play[2] ? { out: play[2] } : {}) }
  }
  const match = /^(cancel|move)-(\d+)$/.exec(arg ?? '')
  if (!match) return undefined
  return { choice: match[1] as GmChoice, startsAt: Number(match[2]) }
}

export type DecisionResult =
  | { outcome: 'out-changed'; names: string[]; out: string }
  | { outcome: 'cancelled' | 'moving' }
  /** `without`: somebody is still out. */
  | { outcome: 'playing'; without: boolean }
  | {
      outcome:
        | 'not-gm'
        | 'gone'
        | 'moved'
        | 'already-off'
        | 'played'
        | 'nothing-to-decide'
        | 'on-without'
        | 'counting'
        | 'paused'
        | 'busy'
        | 'poll-open'
        | 'locked'
        | 'no-dates'
    }

/**
 * The GM's answer. Re-reads everything, because the DM is a snapshot of when it
 * was sent and a lot can happen before somebody opens it.
 */
export async function decide(
  env: Env,
  {
    sessionId,
    choice,
    startsAt,
    out,
    actorId
  }: {
    sessionId: string
    choice: GmChoice
    startsAt: number
    /** Who they were told is out (`outKey`), for `play`. */
    out?: string | undefined
    actorId: PersonId
  }
): Promise<DecisionResult> {
  const target = await loadProjectionTarget(env, sessionId)
  if (!target?.campaign) return { outcome: 'gone' }
  const circleId = targetCircle(target)
  const gm = await gmOf(env, target.campaign.id)
  const answers = gm ? [gm, await adminUser(env, circleId)] : [await askedForCircle(env, circleId)]
  if (!answers.includes(actorId)) return { outcome: 'not-gm' }

  const { session } = target
  if (session.state === 'CANCELLED') return { outcome: 'already-off' }
  if (session.state === 'PLAYED') return { outcome: 'played' }
  if (session.startsAt !== startsAt) return { outcome: 'moved' }

  const verdict = quorumOf(target, await attendanceRows(env, sessionId))
  const vetoed = verdict.vetoes.length > 0

  if (choice === 'cancel') {
    // A GM may call off an evening nobody objects to any more, too: it's theirs.
    // The notice goes out on the next drain: a click has three seconds, and
    // they are for rewriting the DM.
    const result = await cancelSession(env, sessionId, actorId, { noticeLater: true })
    return result === 'cancelled' ? { outcome: 'cancelled' } : { outcome: 'already-off' }
  }

  // On a break: nothing is decided till it's back, and then this still can be.
  if (target.campaign.state === 'HIATUS') return { outcome: 'paused' }
  // The campaign has set how many it needs since they were asked.
  if (verdict.rule !== 'unanimous') return { outcome: 'counting' }

  // Back in, with a date poll still open: playing as planned ends that too.
  const held = choice === 'play' && session.state === 'JEOPARDY'
  if (!vetoed && !held) return { outcome: verdict.saidOut > 0 ? 'on-without' : 'nothing-to-decide' }

  if (choice === 'play') {
    const lock = env.SESSION_LOCK.get(env.SESSION_LOCK.idFromName(sessionId))
    const result = await lock.playWithout({ sessionId, actorId, out })
    if (result === 'playing') return { outcome: result, without: vetoed }
    if (result === 'locked' || result === 'counting') return { outcome: result }
    if (result === 'moving') return { outcome: 'busy' }
    if (result === 'out-changed') {
      const rows = await attendanceRows(env, sessionId)
      const { vetoes } = quorumOf(target, rows)
      const names = rows.filter(row => vetoes.includes(row.userId)).map(row => row.name)
      return { outcome: 'out-changed', names, out: outKey(vetoes) }
    }
    return { outcome: result === 'nobody-out' ? 'nothing-to-decide' : 'already-off' }
  }

  // The same refusals `openRescheduleFor` would give, asked now so the GM is
  // told the truth rather than promised a poll that never comes.
  if (session.state === 'LOCKED') return { outcome: 'locked' }
  const timezone = await targetZone(env, target)
  if (proposalsFor(session, { timezone, now: new Date() }).length === 0)
    return { outcome: 'no-dates' }

  const underWay = await gmAnswered(env, sessionId)
  if (underWay === 'polling') return { outcome: 'poll-open' }
  if (underWay === 'moving') return { outcome: 'moved' }

  // Together: whoever chose this may settle the poll it opens (`wasAsked`).
  const d = db(env)
  await d.batch([
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: actorId,
      action: RESCHEDULE_CHOSEN,
      targetType: 'session',
      targetId: sessionId,
      detail: { startsAt }
    }),
    rearmStatement(d, [
      {
        id: `${RESCHEDULE_JOB}:${sessionId}`,
        kind: RESCHEDULE_JOB,
        payload: { sessionId, by: verdict.vetoes[0] },
        runAt: Math.floor(Date.now() / 1000)
      }
    ])
  ])
  return { outcome: 'moving' }
}

/**
 * What the DM is rewritten to once the GM has tapped a button. It stays the
 * GM's control for this date: unless the evening is off, played, moved or gone,
 * both buttons stay, so a poll that finds nothing can be followed by another,
 * or by calling it off.
 */
export function decisionPayload(
  target: ProjectionTarget | undefined,
  result: DecisionResult
): MessagePayload {
  const final = [
    'cancelled',
    'playing',
    'already-off',
    'played',
    'moved',
    'counting',
    'gone',
    'not-gm'
  ].includes(result.outcome)
  // Asked again, with everybody who is out now.
  if (result.outcome === 'out-changed' && target)
    return gmAskPayload(target, result.names, result.out)
  const buttons = !final && target ? gmAskPayload(target, []).components : []
  return {
    content: decisionWords(target, result),
    components: buttons,
    allowed_mentions: { parse: [], roles: [] }
  }
}

/**
 * The same answer on Kith.town, where a campaign may have no channel for a poll
 * to go up in or slash command to add dates with.
 */
export function siteDecisionWords(
  target: ProjectionTarget | undefined,
  result: DecisionResult
): string {
  const title = target ? `**${escapeMarkdown(sessionTitle(target))}**` : 'That session'
  switch (result.outcome) {
    case 'cancelled':
      return `${title} is off, and it’s coming off everybody’s calendar.`
    case 'moving':
      return `On it: finding another date for ${title}. A poll with the next few evenings reaches everybody’s inbox within the minute.`
    case 'poll-open':
      return `A date poll for ${title} is already open. Settle it on the campaign’s Record tab, or in your inbox once the answers are in.`
    case 'no-dates':
      return `Kith.town’s out of evenings to offer for ${title}. Open a date poll with your own on its Sessions tab, or call it off.`
    default:
      return decisionWords(target, result)
  }
}

/** What the DM is rewritten to once the GM has tapped a button. */
export function decisionWords(
  target: ProjectionTarget | undefined,
  result: DecisionResult
): string {
  const title = target ? `**${escapeMarkdown(sessionTitle(target))}**` : 'That session'
  switch (result.outcome) {
    case 'cancelled':
      return `${title} is off. The Discord event’s coming down, and Kith.town tells everybody within the minute.`
    case 'moving':
      return `On it: finding another date for ${title}. A poll with the next few evenings goes out to everybody within the minute. Got other dates in mind? \`/reschedule\` adds them.`
    case 'playing':
      return `${title} is on, ${result.without ? 'without them' : 'as planned'}.${target?.campaign?.discordChannelId && target.session.startsAt > Date.now() / 1000 ? ' The table’s told in the campaign’s channel within the minute.' : ''}`
    case 'already-off':
      return `${title} was already called off.`
    case 'played':
      return `${title} has already been played.`
    case 'moved':
      return `${title} has moved since this was sent, so this question’s stale. Nothing changed.`
    case 'nothing-to-decide':
      return `Everybody’s back in for ${title}, so there’s nothing to decide. It’s on.`
    case 'busy':
      return 'A date poll is just being opened or settled for it. Give it a minute, then look again.'
    case 'out-changed':
      return `Who can’t make it has changed: it’s ${result.names.map(escapeMarkdown).join(', ')} now. Have another look at ${title}.`
    case 'on-without':
      return `${title} is on already, without whoever can’t make it.`
    case 'paused':
      return `${escapeMarkdown(target?.campaign?.name ?? 'The campaign')} is on a break, so there’s nothing to decide about ${title} unless it’s running again by then. You can still call it off.`
    case 'counting':
      return `${title} needs enough people to say yes now, so one person out doesn’t decide it. Nothing changed.`
    case 'poll-open':
      return `A date poll for ${title} is already open. Settle it on the campaign’s Record tab on Kith.town, or in your inbox there.`
    case 'locked':
      return `${title} is locked, so there’s no moving it now. You can still call it off.`
    case 'no-dates':
      return `Kith.town’s out of evenings to offer for ${title}. Use \`/reschedule\` to suggest dates, or call it off.`
    case 'gone':
      return 'That session’s gone.'
    case 'not-gm':
      return 'Only the GM can answer this.'
  }
}
