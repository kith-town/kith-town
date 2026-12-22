import { and, desc, eq, isNotNull, or, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { type Db, db, schema } from '../db/index.ts'
import { SESSION_MOVED } from '../db/audit.ts'
import { refusedOn } from '../db/refused.ts'
import {
  owedSince,
  regularMoveOwed,
  ownChannel,
  type RegularMove
} from '../sessions/changed-news.ts'
import { unreadStatements } from '../sessions/unread-news.ts'
import { withdrawGmAsk } from '../sessions/gm-call.ts'
import { NEWS_JOB, type News, newDayUnsent, newsJobId } from '../notify/news-job.ts'
import { RESCHEDULE_JOB } from './reschedule.ts'
import { bumpIcsSequence } from '../ics/sequence.ts'
import { placeholderLocation } from '../campaigns/materialise.ts'
import { armAssume } from '../attendance/assume.ts'
import { armJeopardyCheck } from '../attendance/jeopardy.ts'
import { armReminders } from '../attendance/reminders.ts'
import { armDayOf, isDayOf } from '../attendance/day-of.ts'
import { postNoticeOnce } from '../attendance/notice.ts'
import {
  loadProjectionTarget,
  sessionTitle,
  targetCircle,
  type ProjectionTarget
} from '../projection/target.ts'
import { escapeMarkdown, placeText } from '../discord/markdown.ts'
import type { MessagePayload } from '../attendance/render.ts'

/**
 * Moving a session to the date that won.
 *
 * D1 first, because it is the source of truth and everything else is a
 * projection of it. Then the re-arming, then the notice — and that order is the
 * one thing here worth arguing about, because it is the reverse of what reads
 * naturally.
 *
 * It is this way round because **this function is retried**. It runs from the
 * `poll.apply` job, and every step after the D1 write has to survive being run
 * again: the arms are upserts that move a row rather than adding one, and the
 * notice is claimed under a label so it goes out exactly once however many times
 * this is re-entered. Posting before arming meant a refused Discord call left
 * the session moved with the jeopardy check, the reminders and the register all
 * still pointing at the old day.
 *
 * `wasStartsAt` is the date the poll was applied *from*, carried in the job's
 * payload rather than read back off the session. On a retry the session is
 * already at the new date, so reading it would produce a notice saying a session
 * moved from where it is to where it is.
 */
export async function moveSession(
  env: Env,
  sessionId: string,
  when: { startsAt: number; endsAt: number; location?: string | null },
  wasStartsAt?: number,
  /** The closing time it had then, for a retry that finds the new one written already. */
  wasEndsAt?: number
): Promise<boolean> {
  const before = await loadProjectionTarget(env, sessionId)
  if (!before) return false

  const { session } = before
  // Called off since: "Moved" about an evening that isn't happening would be a lie.
  if (session.state === 'CANCELLED') return false
  const from = wasStartsAt ?? session.startsAt
  const until = wasEndsAt ?? session.endsAt
  // `location` is only carried by the caller that has one to carry — the
  // inbound path, where somebody retyped the venue in the same drag. Undefined
  // means "leave it as it is", which is what every other caller means.
  // Cleared, it's back at its campaign's usual place, unless it has a channel of its own to meet in.
  const place =
    when.location === undefined || when.location || session.locationType === 'voice'
      ? when.location
      : before.campaign && placeholderLocation(before.campaign)
  const venueMoved = place !== undefined && place !== session.location
  if (from === when.startsAt && until === when.endsAt && !venueMoved) return false

  // By the stored date, not `from`: a retry finds the session already moved, and a
  // hold or a question somebody has raised about the new date since is theirs.
  const redated = session.startsAt !== when.startsAt

  /**
   * Discord's scheduled event is the half that cannot be updated in place.
   * `COMPLETED` and `CANCELED` are terminal and fire on their own, so an event
   * whose old start time has already passed cannot be PATCHed to a new one.
   *
   * So when the old date is behind us the stored id is dropped and `upsert`
   * takes its create branch. **The fingerprint goes with it** — leaving it
   * behind would make the next upsert compare the new content against a stale
   * hash, decide nothing changed, and skip the write it most needs to make.
   */
  const lapsed = from <= Math.floor(Date.now() / 1000)

  // Back on a date the GM was asked about before, a new objection is a new question.
  // A new date the GM asked for and nobody has opened a poll on yet was about the old one.
  // Before the date is written, so a retry of a move that failed here does it again.
  if (redated) {
    await withdrawGmAsk(env, sessionId, when.startsAt)
    await db(env)
      .update(schema.jobs)
      .set({ state: 'cancelled', claimedUntil: null, lastError: null })
      .where(
        and(eq(schema.jobs.id, `${RESCHEDULE_JOB}:${sessionId}`), eq(schema.jobs.state, 'pending'))
      )
  }

  const d = db(env)
  const moved = d
    .update(schema.sessions)
    .set({
      startsAt: when.startsAt,
      // Its regular day moved it since the read: the null takes the whole batch back.
      endsAt: sql`CASE WHEN ${schema.sessions.startsAt} = ${session.startsAt} THEN ${when.endsAt} ELSE NULL END`,
      // JEOPARDY was about the old date, and every reader of the state would go on
      // calling the new one on hold until somebody clicked. Another date still
      // being voted on keeps it. The new date's own check, or a veto, marks it again.
      ...(redated
        ? {
            state: sql`CASE WHEN ${schema.sessions.state} = 'JEOPARDY' AND NOT EXISTS (
              SELECT 1 FROM ${schema.datePolls}
              WHERE ${schema.datePolls.targetSessionId} = ${sessionId}
                AND ${schema.datePolls.status} = 'open'
            ) THEN 'SCHEDULED' ELSE ${schema.sessions.state} END`
          }
        : {}),
      ...(place === undefined ? {} : { location: place }),
      // Typed for this session, so its own: not its campaign's channel or usual place any more.
      ...(venueMoved && when.location && (before.campaign || session.locationType === 'voice')
        ? { locationType: 'external' }
        : {}),
      // Its own place cleared: nor any channel it had before that.
      ...(venueMoved && !when.location && session.locationType === 'external'
        ? { locationType: null, discordVoiceChannelId: null }
        : {}),
      ...(lapsed ? { discordEventId: null, discordEventFingerprint: null } : {}),
      // The date moved, so every subscribed calendar has to be told this update
      // supersedes the one it holds. The `+ 1` itself lives in one place.
      ...bumpIcsSequence,
      updatedAt: sql`(unixepoch())`
    })
    .where(eq(schema.sessions.id, sessionId))

  /**
   * The objections went with the date.
   *
   * `carryOver` already clears every intent when a *poll* resolves, for the reason
   * it states: a stale "out" about a Tuesday is not an answer about a Thursday. A
   * move made any other way — the console, a `p7/12` edit somebody made in Google
   * — did not, and since `p8/3` that is not a cosmetic difference: an `out` is the
   * one intent that now *does* something, so one left behind vetoed the new date
   * the moment it existed, and the date after that, for ever.
   *
   * Only the `out` rows, and deliberately so. An `in` or a `maybe` is surface-only
   * and carrying it over is the behaviour every caller already had; an `out` is
   * load-bearing now, and it is the one that cannot outlive the evening it was
   * about. In one batch with the move, because a retry finds the date already
   * moved and clears nothing.
   */
  const cleared = d
    .update(schema.attendance)
    .set({ intent: null, excused: 0 })
    .where(and(eq(schema.attendance.sessionId, sessionId), eq(schema.attendance.intent, 'out')))
  // Its own voice channel's name cleared, it still meets there.
  const placed = venueMoved && !(ownChannel(session) && !when.location)
  // Not again by a retry, which finds it all written.
  // Its regular day had just moved, and nobody was told: it comes from where they know it.
  const regular =
    from === when.startsAt
      ? undefined
      : await regularMoveOwed(d, before.campaign?.id, { id: sessionId, startsAt: from })
  const unmailed = redated
    ? await newDayUnsent(d, before.campaign?.id, { id: sessionId, startsAt: from })
    : undefined
  const known = unmailed?.mailWas ?? unmailed?.was ?? session.startsAt
  const asKnown = { ...session, startsAt: known, endsAt: known + session.endsAt - session.startsAt }
  const news = redated || session.endsAt !== when.endsAt || venueMoved
  // Read before the batch: `before` is how they knew it.
  const unread = news ? await unreadStatements(env, before, { to: { ...when, placed } }) : []
  try {
    await d.batch([
      moved,
      ...(news ? [owesEmail(d, asKnown, redated, unmailed)] : []),
      ...unread,
      ...(redated ? [cleared] : [])
    ])
  } catch (error) {
    if (!refusedOn(error, 'sessions.ends_at')) throw error
    // From where it is by now.
    return from === session.startsAt
      ? moveSession(env, sessionId, when)
      : moveSession(env, sessionId, when, wasStartsAt, wasEndsAt)
  }

  // Its GM may have changed it, and the table not heard: that notice goes with this new date.
  const unsaid =
    from === when.startsAt || redated || regular
      ? regular
      : await knownBefore(d, sessionId, when.startsAt)
  const heard =
    from === when.startsAt
      ? undefined
      : (unsaid?.was ?? (await owedSince(d, sessionId))?.was.startsAt)

  // The move, on the record. Written here rather than at each caller because a
  // session moves from three places — a poll that resolved, a reschedule, and
  // from `p7/12` an edit somebody made in Google — and a trail with a hole in it
  // for one of them is a statistic that undercounts without ever looking wrong.
  await db(env)
    .insert(schema.auditLog)
    .values({
      id: crypto.randomUUID(),
      // Null is the clock. A move Kith made on nobody's behalf says so.
      actorUserId: null,
      action: SESSION_MOVED,
      targetType: 'session',
      targetId: sessionId,
      detail: {
        before: { startsAt: from, endsAt: until },
        after: when,
        // For a retry: by then that news may have gone out without this session.
        ...(regular ? { known: regular } : {})
      }
    })

  const after = await loadProjectionTarget(env, sessionId)
  if (!after) return false

  // Both surfaces re-project, and every time-based job the session has is
  // re-armed: the jeopardy check, the reminders and the register were all
  // pointing at the old day. Each of those arms is an upsert that *moves* its
  // row rather than adding one, which is the property that makes a move safe to
  // repeat — and is why they go before the one step that talks to Discord.
  await db(env)
    .insert(schema.jobs)
    .values({
      id: `session.project:${sessionId}`,
      kind: 'session.project',
      payload: { sessionId },
      idempotencyKey: `session.project:${sessionId}`,
      runAt: sql`(unixepoch())`
    })
    .onConflictDoUpdate({
      target: schema.jobs.id,
      set: { runAt: sql`(unixepoch())`, state: 'pending', attempts: 0, lastError: null }
    })

  // A running campaign's session is reminded on the day of its new date, and
  // asked nothing before it; anything else keeps its check and its ladder.
  // Either way the old day's rows move with it.
  const circleId = targetCircle(after)
  if (isDayOf(after)) {
    await armDayOf(env, sessionId, when.startsAt, circleId)
  } else {
    await armJeopardyCheck(env, sessionId, when.startsAt, circleId)
    await armReminders(env, sessionId, when.startsAt, circleId)
  }
  await armAssume(env, sessionId, when.endsAt)

  // A new message in the thread, claimed under a label so a retry does not post
  // a second one. Nothing in this path edits the attendance post or the poll
  // post — the attendance post renders from D1, so the next click on it shows
  // the new date on its own.
  const [label, notice] =
    from !== when.startsAt
      ? [
          `moved:${when.startsAt}`,
          movedNotice(after, heard === undefined || heard === when.startsAt ? from : heard, unsaid)
        ]
      : until !== when.endsAt
        ? [`closes:${when.endsAt}`, sameDay(after, 'New closing time.', `to <t:${when.endsAt}:t>`)]
        : [`place:${place ?? ''}`, sameDay(after, 'New place.', `at ${whereNow(after)}`)]
  await postNoticeOnce(env, after, `${label}${await changesOf(d, sessionId)}`, notice)

  return true
}

/** What its regular day's move still had to say when it was first moved to this one, for a retry. */
async function knownBefore(d: Db, sessionId: string, startsAt: number) {
  const { auditLog } = schema
  const row = await d
    .select({ known: sql<string>`json_extract(${auditLog.detail}, '$.known')` })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.targetType, 'session'),
        eq(auditLog.targetId, sessionId),
        eq(auditLog.action, SESSION_MOVED),
        sql`json_extract(${auditLog.detail}, '$.after.startsAt') = ${startsAt}`,
        sql`json_extract(${auditLog.detail}, '$.known') IS NOT NULL`
      )
    )
    .orderBy(desc(sql`${auditLog}.rowid`))
    .get()
  return row && (JSON.parse(row.known) as RegularMove)
}

/**
 * How often its GM has changed it, for the name of what `moveSession` says: put
 * where it was before by a poll or a calendar, that is news again, and Discord
 * takes a second message under the first one's name for a retry.
 */
export async function changesOf(d: Db, sessionId: string): Promise<string> {
  const { auditLog } = schema
  const changes = await d.$count(
    auditLog,
    or(
      and(
        eq(auditLog.targetType, 'session'),
        eq(auditLog.targetId, sessionId),
        eq(auditLog.action, SESSION_MOVED),
        isNotNull(auditLog.actorUserId)
      ),
      // Along with its regular day, which is on its campaign's record.
      and(
        eq(auditLog.targetType, 'campaign'),
        sql`${auditLog.targetId} = (SELECT ${schema.sessions.campaignId} FROM ${schema.sessions} WHERE ${schema.sessions.id} = ${sessionId})`,
        eq(auditLog.action, 'campaign.update'),
        sql`EXISTS (SELECT 1 FROM json_each(${auditLog.detail}, '$.moved') WHERE json_extract(value, '$.sessionId') = ${sessionId})`
      )
    )
  )
  return changes === 0 ? '' : `:${changes}`
}

/**
 * Word of a new date, closing time or place by email, for whoever turned that
 * on: a job of its own, in the batch that writes the change, so it goes for a
 * drag in Google too and whatever Discord says to the notice. Before the batch
 * clears who is out, which it notes. Each is new news, even to a date it has
 * been on before. One made before the last was heard of keeps what people
 * know, and `told` says when some of them may have been sent it already.
 */
export function owesEmail(
  d: Db,
  was: ProjectionTarget['session'],
  redated: boolean,
  /** What its regular day's move still had to say of it. */
  regular?: RegularMove
) {
  const { attendance, jobs } = schema
  const id = newsJobId('moved', was.id)
  const news: News = {
    what: 'moved',
    sessionId: was.id,
    from: was.startsAt,
    move: crypto.randomUUID(),
    dated: redated ? 1 : 0,
    // Its place and hours may be news too, which only this says now.
    told: regular?.unsure || regular?.whole ? 1 : 0,
    was: { endsAt: was.endsAt, location: was.location, channel: ownChannel(was) }
  }
  return d
    .insert(jobs)
    .values({
      id,
      kind: NEWS_JOB,
      payload: redated
        ? sql`json_set(${JSON.stringify(news)}, '$.cleared', EXISTS (SELECT 1 FROM ${attendance}
              WHERE ${attendance.sessionId} = ${was.id} AND ${attendance.intent} = 'out') OR ${regular?.cleared ? 1 : 0})`
        : news,
      idempotencyKey: id,
      runAt: sql`(unixepoch())`
    })
    .onConflictDoUpdate({
      target: jobs.id,
      set: {
        payload: sql`CASE WHEN ${jobs.state} <> 'done'
            THEN json_set(excluded.payload,
              '$.from', json_extract(${jobs.payload}, '$.from'),
              '$.was', json(COALESCE(json_extract(${jobs.payload}, '$.was'), 'null')),
              '$.dated', COALESCE(json_extract(${jobs.payload}, '$.dated'), 1)
                OR json_extract(excluded.payload, '$.dated'),
              '$.cleared', COALESCE(json_extract(${jobs.payload}, '$.cleared'), 0)
                OR COALESCE(json_extract(excluded.payload, '$.cleared'), 0),
              '$.told', ${jobs.attempts} > 0 OR COALESCE(json_extract(${jobs.payload}, '$.told'), 0)
                OR json_extract(excluded.payload, '$.told'))
            ELSE excluded.payload END`,
        runAt: sql`(unixepoch())`,
        state: 'pending',
        attempts: 0,
        lastError: null
      }
    })
}

/** Said where an answer about another day was taken off. */
export const OUT_NO_LONGER =
  'If you said you were out, that no longer counts. Say so again if you still are.'

/**
 * What the thread is told. It names the old date as well as the new one, because
 * "it moved" is only useful to somebody who knows what it moved from.
 */
export function movedNotice(
  target: ProjectionTarget,
  wasStartsAt: number,
  /** What its regular day's move hadn't said yet. */
  unsaid?: RegularMove
): MessagePayload {
  const { session, campaign } = target
  return {
    content: [
      `**${unsaid?.back ? 'Back on, and moved.' : 'Moved.'}** ${escapeMarkdown(sessionTitle(target))}`,
      `~~<t:${wasStartsAt}:F>~~ → <t:${session.startsAt}:F>${unsaid?.whole ? ` to <t:${session.endsAt}:t>, at ${whereNow(target)}` : ''}`,
      '',
      ...(unsaid?.cleared || unsaid?.unsure ? [OUT_NO_LONGER] : []),
      'Answer on the post above, same as before. It shows the new date now.'
    ].join('\n'),
    components: [],
    allowed_mentions: {
      parse: [],
      roles: campaign?.discordRoleId ? [campaign.discordRoleId] : []
    }
  }
}

/** With no words of its own it meets in a voice channel: its own, or its campaign's. */
export function whereNow({ session, campaign }: ProjectionTarget): string {
  if (session.location) return placeText(session.location)
  if (session.locationType === 'voice' && session.discordVoiceChannelId)
    return `<#${session.discordVoiceChannelId}>`
  return campaign ? 'its usual place' : 'To be confirmed'
}

/** The same for a session that keeps its day and start: what is new about it, and nothing to answer. */
function sameDay(target: ProjectionTarget, what: string, now: string): MessagePayload {
  return {
    content: `**${what}** ${escapeMarkdown(sessionTitle(target))}\n<t:${target.session.startsAt}:F> ${now}`,
    components: [],
    allowed_mentions: {
      parse: [],
      roles: target.campaign?.discordRoleId ? [target.campaign.discordRoleId] : []
    }
  }
}
