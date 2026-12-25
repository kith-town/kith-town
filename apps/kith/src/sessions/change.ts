import { and, asc, eq, inArray, isNotNull, or, sql } from 'drizzle-orm'
import { assumeJob } from '../attendance/assume.ts'
import { dayOfClock, dayOfJob } from '../attendance/day-of.ts'
import { postNoticeOnce } from '../attendance/notice.ts'
import type { MessagePayload } from '../attendance/render.ts'
import { enforceEventCap } from '../campaigns/event-cap.ts'
import { SESSION_MOVED } from '../db/audit.ts'
import { db, schema } from '../db/index.ts'
import { refusedOn } from '../db/refused.ts'
import { escapeMarkdown, placeText } from '../discord/markdown.ts'
import type { Env } from '../env.ts'
import { bumpIcsSequence } from '../ics/sequence.ts'
import { rearmStatement } from '../jobs/arm.ts'
import { NotYet } from '../jobs/not-yet.ts'
import { newDayUnsent } from '../notify/news-job.ts'
import type { PersonId } from '../people.ts'
import { closePollsFor } from '../polls/close-for.ts'
import { changesOf, owesEmail, whereNow } from '../polls/move.ts'
import { RESCHEDULE_JOB, STILL_TO_OPEN } from '../polls/reschedule.ts'
import {
  isResting,
  loadProjectionTarget,
  sessionTitle,
  type ProjectionTarget
} from '../projection/target.ts'
import { publicationId } from '../projection/publications.ts'
import { type Place, placeFor, unlessTaken, YEAR_SECONDS } from './add.ts'
import {
  CHANGED_NOTICE_JOB,
  newerThan,
  ownChannel,
  owed,
  owedSince,
  regularMoveOwed,
  type News,
  type Was
} from './changed-news.ts'
import { forgetGmAsk, GM_ASK_JOB } from './gm-call.ts'
import { dropOnNotices, onNoticesWaiting, RESTORED_NOTICE_JOB } from './on-notices.ts'
import { unreadStatements } from './unread-news.ts'
import { aboutToMove, applying, followUps, opening } from './play-without.ts'

/**
 * "Change time or place": the GM knows when and where it is now, so there is
 * nothing to ask the table, only to tell it.
 *
 * On a new day or start, whoever was out is asked afresh, a date poll still
 * open on it is over, and its reminders move with it. A new closing time or
 * place alone leaves the answers as they are. The table gets one message,
 * however many times it changes before that goes out.
 */
export interface SessionChange {
  /** When it was, to whoever is changing it. */
  seen: { startsAt: number; endsAt: number }
  startsAt: number
  endsAt: number
  /** Left out, it stays where it is. */
  place?: Place | undefined
}

export type ChangeOutcome =
  | 'changed'
  | 'same'
  | 'over'
  | 'started'
  | 'locked'
  | 'moving'
  | 'taken'
  | 'past'
  | 'too-far'
  | 'length'
  | 'resting'
  | 'stale'
  | 'no-session'

/** Run inside the session's lock (`SessionLock.change`), so an answer can't land halfway. */
export async function changeSession(
  env: Env,
  sessionId: string,
  { seen, startsAt, endsAt, place }: SessionChange,
  actorId: PersonId
): Promise<ChangeOutcome> {
  const target = await loadProjectionTarget(env, sessionId)
  if (!target?.campaign) return 'no-session'
  const { session, campaign } = target
  const now = Math.floor(Date.now() / 1000)
  if (session.state === 'PLAYED' || session.state === 'CANCELLED') return 'over'
  if (session.startsAt <= now) return 'started'
  // Nobody at the table hears about a campaign on a break, so they'd never know.
  if (isResting(target)) return 'resting'
  // Moved since they opened the form: what they'd send back is its old day.
  if (seen.startsAt !== session.startsAt || seen.endsAt !== session.endsAt) return 'stale'
  const redated = startsAt !== session.startsAt
  // Locked, nobody can answer: a new day would be one nobody could say no to.
  if (redated && session.state === 'LOCKED') return 'locked'
  if (startsAt <= now) return 'past'
  if (redated && startsAt > now + YEAR_SECONDS) return 'too-far'
  // A calendar may have made it any length: only another one is held to this.
  const minutes = (endsAt - startsAt) / 60
  const sameLength = endsAt - startsAt === session.endsAt - session.startsAt
  if (!sameLength && (minutes < 15 || minutes > 24 * 60)) return 'length'

  const at = place ? placeFor(campaign, place) : undefined
  const replaced =
    at !== undefined &&
    (at.location !== session.location ||
      at.locationType !== session.locationType ||
      at.discordVoiceChannelId !== session.discordVoiceChannelId)
  if (!redated && endsAt === session.endsAt && !replaced) return 'same'
  if (await aboutToMove(env, session)) return 'moving'
  const d = db(env)
  const retimed = redated || endsAt !== session.endsAt
  // A date poll that moved it is saying so this moment.
  if (retimed && (await followUps(d, sessionId, ['claimed']).get())) return 'moving'
  // Or still has to: ours says where it is instead, to a table that may not know where it was.
  // Its start kept, that news says it all the same.
  const regular = redated ? await regularMoveOwed(d, campaign.id, session) : undefined
  const untold =
    (retimed && (await followUps(d, sessionId, ['pending']).get()) !== undefined) ||
    regular !== undefined
  // Moved with its regular day and nobody told yet: by email it comes from where they know it.
  const unmailed = redated ? await newDayUnsent(d, campaign.id, session) : undefined
  const known = unmailed?.mailWas ?? unmailed?.was ?? session.startsAt

  const { attendance, auditLog, jobs, sessions } = schema
  const dayOf = (await dayOfClock(env, campaign))(startsAt)
  const was: Was = {
    startsAt: session.startsAt,
    endsAt: session.endsAt,
    location: session.location,
    channel: ownChannel(session)
  }
  const waiting = d.$count(jobs, owed(sessionId))
  const unheard = await waiting
  const prior = await owedSince(d, sessionId)
  // Moved with its regular day, and they've still to hear: from the day they know.
  const last = prior?.was ?? was
  const heard: Was = regular
    ? { ...last, startsAt: regular.was, endsAt: regular.was + last.endsAt - last.startsAt }
    : last
  const cleared =
    redated &&
    (await d
      .select({ userId: attendance.userId })
      .from(attendance)
      .where(outOfIt(sessionId))
      .get()) !== undefined
  const back = redated ? await onNoticesWaiting(d, sessionId).all() : []
  const news: News = {
    startsAt,
    was: heard,
    unsure: untold || (prior?.unsure ?? false),
    cleared: cleared || (prior?.cleared ?? false) || (regular?.cleared ?? false),
    back:
      back.some(job => job.kind === RESTORED_NOTICE_JOB) ||
      (prior?.back ?? false) ||
      (regular?.back ?? false)
  }
  const unread = await unreadStatements(env, target, {
    actor: actorId,
    // The same place under its own name is nothing new to them.
    to: {
      startsAt,
      endsAt,
      placed:
        at !== undefined && (at.location !== session.location || ownChannel(at) !== was.channel)
    }
  })
  // Asked about the new date before it moved off it: an "out" on it now is a new question. Refused, there is none on it to lose.
  if (redated) await forgetGmAsk(env, sessionId, startsAt)
  const { startsAt: standing } = session
  try {
    await d.batch([
      d
        .update(sessions)
        .set({
          startsAt,
          // Moved, locked or called off since the read, or another there already: the null takes the whole batch back.
          endsAt: sql`CASE WHEN ${sessions.state} = ${session.state} AND ${sessions.startsAt} = ${standing} AND ${sessions.endsAt} = ${session.endsAt}
            AND NOT EXISTS ${applying(d, session)} AND NOT EXISTS ${opening(d, sessionId)}
            AND ${waiting} = ${unheard}
            ${retimed ? sql`AND NOT EXISTS ${followUps(d, sessionId, ['claimed'])}` : sql``}
            THEN ${redated ? unlessTaken(campaign.id, startsAt, endsAt, sessionId) : endsAt} ELSE NULL END`,
          ...at,
          // On hold was about the old day.
          ...(redated && session.state === 'JEOPARDY' ? { state: 'SCHEDULED' as const } : {}),
          ...bumpIcsSequence,
          updatedAt: sql`(unixepoch())`
        })
        .where(eq(sessions.id, sessionId)),
      // By email too, for whoever turned it on, with Discord or without. Before the answers go.
      owesEmail(
        d,
        { ...session, startsAt: known, endsAt: known + session.endsAt - session.startsAt },
        redated,
        unmailed
      ),
      ...unread,
      ...(redated
        ? [
            d.update(attendance).set({ intent: null, excused: 0 }).where(outOfIt(sessionId)),
            ...closePollsFor(d, sessionId),
            // On the old day, which this one's notice says it no longer is.
            dropOnNotices(d, sessionId),
            d
              .update(jobs)
              .set({ state: 'cancelled', claimedUntil: null, lastError: null })
              .where(
                and(
                  inArray(jobs.id, [
                    `${RESCHEDULE_JOB}:${sessionId}`,
                    `${GM_ASK_JOB}:${sessionId}`
                  ]),
                  STILL_TO_OPEN
                )
              )
          ]
        : []),
      ...(retimed
        ? [
            // Its poll kept its start: whoever ticked that has still to be put back in.
            ...(redated
              ? []
              : [
                  d
                    .update(jobs)
                    .set({ payload: sql`json_set(${jobs.payload}, '$.moved', 1)`, runAt: now })
                    .where(
                      and(
                        inArray(jobs.id, followUps(d, sessionId, ['pending'])),
                        sql`json_extract(${jobs.payload}, '$.wasStartsAt') = ${startsAt}`
                      )
                    )
                ]),
            // Tried again, it would put back the poll's own times.
            d
              .update(jobs)
              .set({ state: 'cancelled', claimedUntil: null, lastError: null })
              .where(inArray(jobs.id, followUps(d, sessionId, ['pending'])))
          ]
        : []),
      d
        .update(jobs)
        .set({ state: 'cancelled', claimedUntil: null, lastError: null })
        .where(owed(sessionId)),
      rearmStatement(d, [
        {
          id: `session.project:${sessionId}`,
          kind: 'session.project',
          payload: { sessionId },
          runAt: now
        },
        // Or a poll's move, whose own retry was to do this and is cancelled above. Claimed by date, so never twice.
        ...(redated || untold ? [dayOfJob(sessionId, dayOf)] : []),
        assumeJob(sessionId, endsAt),
        {
          // Its own each time: rearming the last one would keep what that one said.
          id: `${CHANGED_NOTICE_JOB}:${sessionId}:${crypto.randomUUID()}`,
          kind: CHANGED_NOTICE_JOB,
          payload: { sessionId, ...news },
          runAt: now
        }
      ]),
      d.insert(auditLog).values({
        id: crypto.randomUUID(),
        actorUserId: actorId,
        action: SESSION_MOVED,
        targetType: 'session',
        targetId: sessionId,
        detail: {
          before: was,
          after: { startsAt, endsAt, ...(at ? { location: at.location } : {}) }
        }
      })
    ])
  } catch (error) {
    if (!refusedOn(error, 'sessions.ends_at')) throw error
    const since = (await loadProjectionTarget(env, sessionId))?.session
    if (since?.state === 'CANCELLED' || since?.state === 'PLAYED') return 'over'
    if (redated && since?.state === 'LOCKED') return 'locked'
    if (!since || since.state !== session.state || since.startsAt !== standing) return 'moving'
    if (since.endsAt !== session.endsAt) return 'stale'
    if (await aboutToMove(env, since)) return 'moving'
    // The last change's notice went out in between: this one's has to know the table heard it.
    if ((await d.$count(jobs, owed(sessionId))) !== unheard)
      return changeSession(env, sessionId, { seen, startsAt, endsAt, place }, actorId)
    return 'taken'
  }

  if (redated) {
    // It may be one of the next two now, or no longer. The hourly tick does this too, so a failure only waits.
    await enforceEventCap(env, campaign.id, new Date()).catch((error: unknown) =>
      console.error('event cap after changing a session', campaign.id, error)
    )
  }
  return 'changed'
}

/** Whoever said they can't make it. */
const outOfIt = (sessionId: string) =>
  and(eq(schema.attendance.sessionId, sessionId), eq(schema.attendance.intent, 'out'))

/** The drain's half: tell the table what is new about it, unless that has changed again since. */
export async function postChanged(
  env: Env,
  jobId: string,
  { sessionId, ...news }: { sessionId?: string } & Partial<News>
): Promise<void> {
  const { startsAt, was, unsure = false, cleared = false, back = false } = news
  if (!sessionId || startsAt === undefined || !was)
    throw new Error(`${CHANGED_NOTICE_JOB} doesn't say which session`)
  const target = await loadProjectionTarget(env, sessionId)
  if (!target || target.campaign?.state === 'CONCLUDED') return
  if (target.session.state === 'PLAYED' || target.session.startsAt <= Date.now() / 1000) return
  // Changed again here since: that one's notice says it all.
  if (await newerThan(env, sessionId, jobId)) return
  // Off for now, or its campaign is on a break. Back on, it still has this to say.
  if (target.session.state === 'CANCELLED' || isResting(target))
    throw new NotYet(600, `${sessionId} is called off or resting`)
  // On hold: nobody hears more of it until its GM has picked. But for a new day, or they would turn up on the old one.
  const moved = target.session.startsAt !== was.startsAt
  if (target.session.state === 'JEOPARDY' && (back || !moved))
    throw new NotYet(120, `${sessionId} is on hold`)
  if (target.session.startsAt !== startsAt) {
    // By a date poll or on a calendar, which says the day itself, but not the rest.
    if (!cleared && !back && !elsewhere(target, was)) {
      if (await saidMoved(env, target)) return
      // It may be saying so this moment. If it never could, this does.
      if (target.session.updatedAt > Date.now() / 1000 - 120)
        throw new NotYet(120, `${sessionId} is being told it moved`)
    }
  }
  const notice = changedNotice(target, {
    startsAt,
    was,
    unsure: unsure || target.session.startsAt !== startsAt,
    cleared,
    back
  })
  // Put back as it was before anybody heard.
  if (!notice) return
  await postNoticeOnce(env, target, `changed:${jobId.split(':').at(-1)}`, notice, {
    inChannel: true
  })
}

/** Whether `moveSession` got word of the day it is on now to the table. */
async function saidMoved(env: Env, { session }: ProjectionTarget): Promise<boolean> {
  const { publications } = schema
  const id = publicationId({
    surface: 'discord',
    kind: 'message',
    targetId: session.id,
    label: `moved:${session.startsAt}${await changesOf(db(env), session.id)}`
  })
  return (
    (await db(env).$count(
      publications,
      and(eq(publications.id, id), isNotNull(publications.remoteId))
    )) > 0
  )
}

const elsewhere = ({ session }: ProjectionTarget, was: Was) =>
  session.location !== was.location || ownChannel(session) !== was.channel

export function changedNotice(
  target: ProjectionTarget,
  { was, unsure, cleared, back }: News
): MessagePayload | undefined {
  const { session, campaign } = target
  const moved = session.startsAt !== was.startsAt
  const closes = !moved && session.endsAt !== was.endsAt
  const placed = elsewhere(target, was)
  const same = !moved && !closes && !placed
  if (same && !unsure && !cleared && !back) return undefined
  // With no knowing what they last heard, or back where it was with an answer lost on the way: only how it stands.
  const plain = unsure || back || same
  const place = whereNow(target)
  const what = back
    ? 'It’s back on.'
    : plain
      ? 'When it is now.'
      : moved
        ? 'Moved.'
        : closes
          ? `New closing time${placed ? ' and place' : ''}.`
          : 'New place.'
  return {
    content: [
      `**${what}** ${escapeMarkdown(sessionTitle(target))}`,
      `${moved && !plain ? `~~<t:${was.startsAt}:F>~~ → ` : ''}<t:${session.startsAt}:F> to <t:${session.endsAt}:t>`,
      ...(plain ? [`At ${place}`] : placed ? [`Now at ${place}`] : []),
      ...(moved
        ? ['', 'If you were out on the old day, say so again if you can’t make this one.']
        : cleared
          ? [
              '',
              'If you said you were out, that doesn’t count anymore. If you still can’t make it, say so again.'
            ]
          : [])
    ].join('\n'),
    components: [],
    allowed_mentions: { parse: [], roles: campaign?.discordRoleId ? [campaign.discordRoleId] : [] }
  }
}
