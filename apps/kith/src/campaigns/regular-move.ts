import { and, desc, eq, inArray, or, sql } from 'drizzle-orm'
import { assumeJob } from '../attendance/assume.ts'
import { dayOfClock, dayOfJob } from '../attendance/day-of.ts'
import { postNoticeOnce } from '../attendance/notice.ts'
import type { MessagePayload } from '../attendance/render.ts'
import { SESSION_MOVED } from '../db/audit.ts'
import { chunks } from '../db/chunks.ts'
import { db, schema } from '../db/index.ts'
import { escapeMarkdown } from '../discord/markdown.ts'
import type { Env } from '../env.ts'
import { bumpIcsSequence } from '../ics/sequence.ts'
import { rearmStatement, rearmStatements } from '../jobs/arm.ts'
import { NotYet } from '../jobs/not-yet.ts'
import { armNewDays, NEWS_JOB, newDayUnsent, newsJobId } from '../notify/news-job.ts'
import type { PersonId } from '../people.ts'
import { whereNow } from '../polls/move.ts'
import { closePollsFor } from '../polls/close-for.ts'
import { RESCHEDULE_JOB, STILL_TO_OPEN } from '../polls/reschedule.ts'
import { isResting, loadProjectionTarget, type ProjectionTarget } from '../projection/target.ts'
import {
  CHANGED_NOTICE_JOB,
  type News,
  owed as sessionOwed,
  owedSince,
  REGULAR_MOVED_JOB,
  regularMovesOwed,
  regularNews,
  type RegularMove
} from '../sessions/changed-news.ts'
import { forgetGmAsk, GM_ASK_JOB } from '../sessions/gm-call.ts'
import { dropOnNotices, onNoticesWaiting, RESTORED_NOTICE_JOB } from '../sessions/on-notices.ts'
import { applying, followUps, opening } from '../sessions/play-without.ts'
import { unreadStatements } from '../sessions/unread-news.ts'
import { daysMoved } from './days-moved.ts'
import { HALF_WEEK_SECONDS, isHeld, slotId } from './materialise.ts'
import type { NewSlot, Regular, RegularSessions } from './new-slot.ts'

/**
 * A new regular day, and the sessions already made for the old one.
 *
 * They move with it or stay, as its GM says (`newSlot` works out where to).
 * The move clears whoever was out, ends any date poll about the old day, and
 * tells the table once, however many sessions went.
 */
export interface MadeSession extends Regular {
  sessionId: string
  endsAt: number
  /** Its GM gave it a closing time of its own, so it keeps its length. */
  ownLength: boolean
}

/** How long it runs once moved, in a campaign whose sessions run for `seconds`. */
const runs = ({ startsAt, endsAt, ownLength }: MadeSession, seconds: number) =>
  ownLength ? endsAt - startsAt : seconds

const MOVABLE = ['SCHEDULED', 'CONFIRMED', 'JEOPARDY']

/** Its regular sessions: those a new day can move, and the rest. */
export async function regularSessions(
  env: Env,
  campaignId: string,
  now: number
): Promise<RegularSessions<MadeSession> & { seen: number }> {
  const { auditLog, sessions } = schema
  const d = db(env)
  const rows = await d
    .select({
      sessionId: sessions.id,
      number: sessions.number,
      state: sessions.state,
      startsAt: sessions.startsAt,
      endsAt: sessions.endsAt
    })
    .from(sessions)
    .where(and(eq(sessions.campaignId, campaignId), sql`${sessions.number} IS NOT NULL`))
    .orderBy(sessions.number, sessions.startsAt)
    .all()
  // A day somebody chose for one of them, by hand or by a date poll, is that one's own.
  const chosen = await d
    .select({
      id: sessions.id,
      was: sql<number | null>`json_extract(${auditLog.detail}, '$.before.startsAt')`,
      long: sql<
        number | null
      >`json_extract(${auditLog.detail}, '$.before.endsAt') - json_extract(${auditLog.detail}, '$.before.startsAt')`,
      length: sql<
        number | null
      >`json_extract(${auditLog.detail}, '$.after.endsAt') - json_extract(${auditLog.detail}, '$.after.startsAt')`
    })
    .from(sessions)
    .innerJoin(
      auditLog,
      and(
        eq(auditLog.targetType, 'session'),
        eq(auditLog.targetId, sessions.id),
        eq(auditLog.action, SESSION_MOVED)
      )
    )
    .where(eq(sessions.campaignId, campaignId))
    // Newest first, so the first change made is the one kept below.
    .orderBy(desc(sql`${auditLog}.rowid`))
    .all()
  // The day its regular one gave it: put back on that, it is no day of its own.
  const given = new Map(chosen.map(({ id, was }) => [id, was]))
  for (const [id, startsAt] of (await daysMoved(env, campaignId)).to) given.set(id, startsAt)
  const resized = new Set(chosen.filter(row => row.length !== row.long).map(({ id }) => id))
  const firstLong = new Map(chosen.map(({ id, long }) => [id, long]))
  const found: RegularSessions<MadeSession> = {
    made: [],
    others: [],
    off: [],
    highest: 0,
    byHand: []
  }
  const numbers = new Map<number, boolean>()
  for (const { sessionId, number, state, startsAt, endsAt } of rows) {
    if (number === null) continue
    found.highest = Math.max(found.highest, number)
    const regular = sessionId.startsWith(slotId(campaignId, ''))
    numbers.set(number, regular || (numbers.get(number) ?? false))
    const made =
      regular &&
      MOVABLE.includes(state) &&
      startsAt > now &&
      (given.get(sessionId) ?? startsAt) === startsAt
    if (made)
      found.made.push({
        sessionId,
        number,
        startsAt,
        endsAt,
        ownLength: resized.has(sessionId) && firstLong.get(sessionId) !== endsAt - startsAt
      })
    else if (state !== 'CANCELLED' || (regular && startsAt > now)) {
      const due = given.get(sessionId) ?? startsAt
      // Put off for longer than a few days, the week it takes up is still the one it was due in.
      const away = startsAt > now && Math.abs(startsAt - due) > HALF_WEEK_SECONDS
      const list = state === 'CANCELLED' ? found.off : found.others
      list.push({ number, startsAt: away ? due : startsAt })
    }
  }
  found.byHand = [...numbers].flatMap(([number, regular]) => (regular ? [] : [number]))
  // By day: a later one's number may be lower, once its GM has given it another first one.
  found.made.sort((a, b) => a.startsAt - b.startsAt)
  return { ...found, seen: rows.length }
}

export type Moves = NewSlot<MadeSession>['moves']

/** The session already on at a time one of them would move to, if there is one. */
export async function inTheWay(
  env: Env,
  campaignId: string,
  moves: Moves,
  seconds: number
): Promise<{ title: string | null; number: number | null; startsAt: number } | undefined> {
  const { sessions } = schema
  const going = new Set(moves.map(({ session }) => session.sessionId))
  const standing = await db(env)
    .select({
      id: sessions.id,
      title: sessions.title,
      number: sessions.number,
      startsAt: sessions.startsAt,
      endsAt: sessions.endsAt
    })
    .from(sessions)
    .where(and(eq(sessions.campaignId, campaignId), sql`${sessions.state} <> 'CANCELLED'`))
    .all()
  return standing.find(
    one =>
      !going.has(one.id) &&
      moves.some(({ session, startsAt }) => {
        const to = { startsAt, endsAt: startsAt + runs(session, seconds) }
        // On the same evening, or still on when it starts.
        return isHeld(
          [
            { ...one, regular: one.number !== null },
            { ...one, regular: false }
          ],
          to
        )
      })
  )
}

/**
 * The statements that move them, for the batch that saves the new day. One of
 * them changed since the read, or another on at its new time by now, puts null
 * in `sessions.ends_at` and takes the whole batch back.
 */
export async function regularMove(
  env: Env,
  campaign: typeof schema.campaigns.$inferSelect,
  { moves, seen, actor = null }: { moves: Moves; seen?: number; actor?: PersonId | null },
  /** How long each runs, but for one with a closing time of its own. */
  seconds: number,
  now: number
) {
  const { attendance, jobs, sessions } = schema
  const d = db(env)
  if (seen === undefined) return []
  // One made since on the old day has the number the new one would start with.
  const asSeen = d
    .update(sessions)
    .set({ endsAt: sql`NULL` })
    .where(
      and(
        eq(sessions.campaignId, campaign.id),
        sql`(SELECT count(*) FROM ${sessions} AS any_of WHERE any_of.campaign_id = ${campaign.id} AND any_of.number IS NOT NULL) <> ${seen}`
      )
    )
  if (moves.length === 0) return [asSeen]
  const ids = moves.map(({ session }) => session.sessionId)
  // What is still to be said of them, read before all of it below.
  const untold = await d
    .select({ id: jobs.id, state: jobs.state })
    .from(jobs)
    .where(
      and(
        inArray(jobs.state, ['pending', 'claimed']),
        inArray(jobs.kind, [REGULAR_MOVED_JOB, CHANGED_NOTICE_JOB, RESTORED_NOTICE_JOB, NEWS_JOB]),
        sql`(json_extract(${jobs.payload}, '$.campaignId') = ${campaign.id} OR json_extract(${jobs.payload}, '$.sessionId') IN (SELECT value FROM json_each(${JSON.stringify(ids)})))`
      )
    )
    .all()
  // Said meanwhile, it was counted from a day the table no longer knows.
  const asUntold = d
    .update(sessions)
    .set({ endsAt: sql`NULL` })
    .where(
      and(
        eq(sessions.campaignId, campaign.id),
        sql`EXISTS (SELECT 1 FROM json_each(${JSON.stringify(untold)}) AS then_ LEFT JOIN jobs AS now_ ON now_.id = json_extract(then_.value, '$.id')
          WHERE now_.state IS NOT json_extract(then_.value, '$.state'))`
      )
    )
  const dayOf = await dayOfClock(env, campaign)
  const out = new Set<string>()
  for (const some of chunks(ids, 50)) {
    const rows = await d
      .select({ id: attendance.sessionId })
      .from(attendance)
      .where(and(inArray(attendance.sessionId, some), eq(attendance.intent, 'out')))
      .all()
    for (const { id } of rows) out.add(id)
  }
  const owed = await regularMovesOwed(d, campaign.id)
  // Called off and put back on, and the table still to hear of that: on the old day, so ours says it.
  const back = new Set<string>()
  // What a change of its own, or a date poll's, still had to say goes in this one.
  const changed = new Map<string, News>()
  const undecided = new Set<string>()
  const unmailed = new Map<string, RegularMove>()
  const emailed = new Map<string, { from?: number; cleared?: number }>()
  const movedEmail = (id: string) =>
    and(eq(jobs.id, newsJobId('moved', id)), eq(jobs.state, 'pending'))
  for (const { session } of moves) {
    const { sessionId: id, startsAt } = session
    const unsent = await newDayUnsent(d, campaign.id, { id, startsAt })
    if (unsent) unmailed.set(id, unsent)
    if ((await onNoticesWaiting(d, id)).some(({ kind }) => kind === RESTORED_NOTICE_JOB))
      back.add(id)
    const change = await owedSince(d, id)
    if (change) changed.set(id, change)
    if (await followUps(d, id, ['pending', 'claimed']).get()) undecided.add(id)
    const email = await d.select({ news: jobs.payload }).from(jobs).where(movedEmail(id)).get()
    if (email) emailed.set(id, email.news as { from?: number; cleared?: number })
  }
  const news = moves.map(({ session: { sessionId, startsAt: from }, startsAt }): RegularMove => {
    const said = owed.get(sessionId)
    // Moved again since, that is no longer the day they know.
    const owedOne = said?.startsAt === from ? said : undefined
    // Said already in Discord, or by email: those know the day it is on.
    const prior = owedOne?.posted ? undefined : owedOne
    const change = changed.get(sessionId)
    const email = emailed.get(sessionId)
    // Those on email may know another day than the table does.
    const unsent = unmailed.get(sessionId)
    const mailWas =
      unsent?.mailWas ?? unsent?.was ?? (owedOne?.mailed ? from : (owedOne?.was ?? email?.from))
    return {
      sessionId,
      was: prior?.was ?? change?.was.startsAt ?? from,
      startsAt,
      cleared:
        out.has(sessionId) ||
        (prior?.cleared ?? false) ||
        (change?.cleared ?? false) ||
        Boolean(email?.cleared) ||
        (unsent?.cleared ?? false) ||
        (owedOne?.cleared ?? false),
      back: back.has(sessionId) || (prior?.back ?? false) || (change?.back ?? false),
      unsure:
        undecided.has(sessionId) ||
        (unsent?.unsure ?? false) ||
        (prior?.unsure ?? false) ||
        (change?.unsure ?? false),
      whole:
        change !== undefined ||
        email !== undefined ||
        (unsent?.whole ?? false) ||
        (owedOne?.whole ?? false),
      ...(mailWas === undefined ? {} : { mailWas })
    }
  })
  // Moved before and staying this time: the table still has to hear of that.
  const waiting = await regularMovesOwed(d, campaign.id, ['pending'])
  const still = [...waiting.values()].filter(move => !ids.includes(move.sessionId))
  // Asked about a new date once before, an "out" on it now is a new question.
  for (const { session, startsAt } of moves) await forgetGmAsk(env, session.sessionId, startsAt)

  const unread = []
  for (const { session, startsAt } of moves) {
    const target = await loadProjectionTarget(env, session.sessionId)
    const to = { startsAt, endsAt: startsAt + runs(session, seconds), placed: false }
    if (target) unread.push(...(await unreadStatements(env, target, { actor, to })))
  }

  const goingIds = JSON.stringify(ids)
  const ending = moves.map(({ session, startsAt }) => ({
    sessionId: session.sessionId,
    from: session.startsAt,
    endsAt: session.endsAt,
    startsAt,
    until: startsAt + runs(session, seconds)
  }))
  return [
    asSeen,
    asUntold,
    ...unread,
    ...ending.flatMap(({ sessionId, from, endsAt, startsAt, until }) => [
      d
        .update(sessions)
        .set({
          startsAt,
          endsAt: sql`CASE WHEN ${sessions.state} IN ('SCHEDULED', 'CONFIRMED', 'JEOPARDY') AND ${sessions.startsAt} = ${from} AND ${sessions.endsAt} = ${endsAt}
            AND NOT EXISTS ${applying(d, { id: sessionId, startsAt: from, endsAt })} AND NOT EXISTS ${opening(d, sessionId)}
            AND NOT EXISTS ${followUps(d, sessionId, ['claimed'])}
            AND NOT EXISTS (SELECT 1 FROM ${sessions} AS other WHERE other.campaign_id = ${campaign.id} AND other.state <> 'CANCELLED'
              AND other.starts_at < ${until} AND other.ends_at > ${startsAt}
              AND other.id NOT IN (SELECT value FROM json_each(${goingIds})))
            THEN ${until} ELSE NULL END`,
          // On hold was about the old day.
          state: sql`CASE WHEN ${sessions.state} = 'JEOPARDY' THEN 'SCHEDULED' ELSE ${sessions.state} END`,
          ...bumpIcsSequence,
          updatedAt: sql`(unixepoch())`
        })
        .where(eq(sessions.id, sessionId)),
      ...closePollsFor(d, sessionId),
      dropOnNotices(d, sessionId),
      d
        .update(jobs)
        .set({ state: 'cancelled', claimedUntil: null, lastError: null })
        .where(
          or(
            sessionOwed(sessionId),
            // Tried again, it would put back the poll's own times.
            inArray(jobs.id, followUps(d, sessionId, ['pending']))
          )
        ),
      // Done, as ours says it: cancelled, the next one would count from it still.
      d
        .update(jobs)
        .set({ state: 'done', claimedUntil: null, lastError: null })
        .where(movedEmail(sessionId))
    ]),
    ...chunks(ids, 40).flatMap(some => [
      d
        .update(attendance)
        .set({ intent: null, excused: 0 })
        .where(and(inArray(attendance.sessionId, some), eq(attendance.intent, 'out'))),
      d
        .update(jobs)
        .set({ state: 'cancelled', claimedUntil: null, lastError: null })
        .where(
          and(
            inArray(
              jobs.id,
              some.flatMap(id => [`${RESCHEDULE_JOB}:${id}`, `${GM_ASK_JOB}:${id}`])
            ),
            STILL_TO_OPEN
          )
        )
    ]),
    d
      .update(jobs)
      .set({ state: 'cancelled', claimedUntil: null, lastError: null })
      .where(regularNews(campaign.id)),
    ...rearmStatements(
      d,
      ending.flatMap(({ sessionId, startsAt, until }) => [
        {
          id: `session.project:${sessionId}`,
          kind: 'session.project',
          payload: { sessionId },
          runAt: now
        },
        dayOfJob(sessionId, dayOf(startsAt)),
        assumeJob(sessionId, until)
      ])
    ),
    rearmStatement(d, [
      {
        // Its own each time: rearming the last one would keep what that one said.
        id: `${REGULAR_MOVED_JOB}:${campaign.id}:${crypto.randomUUID()}`,
        kind: REGULAR_MOVED_JOB,
        payload: { campaignId: campaign.id, moves: [...still, ...news] },
        runAt: now
      }
    ])
  ]
}

/** As many sessions as one message names; the rest are on Kith.town. */
const NAMED = 10

/** The drain's half: tell the table its new days, in one message. */
export async function postRegularMoved(
  env: Env,
  jobId: string,
  { moves, mailed }: { moves?: RegularMove[]; mailed?: number }
): Promise<void> {
  if (!moves) throw new Error(`${REGULAR_MOVED_JOB} doesn't say which sessions`)
  const told: { move: RegularMove; target: ProjectionTarget }[] = []
  for (const move of moves) {
    const target = await loadProjectionTarget(env, move.sessionId)
    if (!target || target.campaign?.state === 'CONCLUDED') continue
    if (isResting(target)) throw new NotYet(600, `${target.campaign?.id} is resting`)
    // Called off, or changed again since: that has a notice of its own.
    const { state, startsAt } = target.session
    if (state === 'CANCELLED' || state === 'PLAYED' || startsAt !== move.startsAt) continue
    if (startsAt <= Date.now() / 1000) continue
    // Put back before anybody heard, with nobody's answer lost on the way.
    if (move.was === startsAt && !move.cleared && !move.back && !move.unsure && !move.whole)
      continue
    told.push({ move, target })
  }
  const about = told[0]?.target.campaign?.id ?? ''
  const toMail = told.filter(({ move }) => !move.mailed).map(({ move }) => move)
  if (!mailed && toMail.length > 0) await armNewDays(env, about, jobId, toMail)
  const toPost = told.filter(({ move }) => !move.posted)
  const [first] = toPost
  if (!first) return
  const label = `regular-moved:${jobId.split(':').at(-1)}`
  // Under its campaign: tried again, the first session left to tell of may be another.
  await postNoticeOnce(env, first.target, label, regularMovedNotice(toPost), {
    inChannel: true,
    about
  })
}

export function regularMovedNotice(
  told: { move: RegularMove; target: ProjectionTarget }[]
): MessagePayload {
  const campaign = told[0]?.target.campaign
  const more = told.length - NAMED
  return {
    content: [
      `**${escapeMarkdown(campaign?.name ?? 'Your campaign')} has ${told.length === 1 ? 'a new day' : 'new days'}.**`,
      ...told
        .slice(0, NAMED)
        .map(
          ({ move, target, target: { session } }) =>
            `Session ${session.number}: ${move.back ? 'back on, ' : ''}${move.was === session.startsAt ? '' : `~~<t:${move.was}:f>~~ → `}<t:${session.startsAt}:F>${move.whole ? ` to <t:${session.endsAt}:t>, at ${whereNow(target)}` : ''}`
        ),
      ...(more > 0 ? [`And ${more} more after that.`] : []),
      '',
      'If you said you were out of one of these, that doesn’t count anymore. If you still can’t make it, say so again.'
    ].join('\n'),
    components: [],
    allowed_mentions: { parse: [], roles: campaign?.discordRoleId ? [campaign.discordRoleId] : [] }
  }
}
