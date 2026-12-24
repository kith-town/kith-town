import type { PersonId } from '../people.ts'
import { DurableObject } from 'cloudflare:workers'
import { and, eq, inArray, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { SESSION_CONFIRMED, SESSION_VETOED } from '../db/audit.ts'
import { type Actor, actingPerson, rememberUser } from '../db/users.ts'
import { onlyEdits } from '../google/inbound.ts'
import { attendanceRows } from '../attendance/rows.ts'
import { crossesThreshold, quorumOf, vetoed } from '../attendance/quorum.ts'
import { loadProjectionTarget } from '../projection/target.ts'
import { moveSession } from '../polls/move.ts'
import { markCame } from '../attendance/came.ts'
import { RESCHEDULE_JOB, STILL_TO_OPEN } from '../polls/reschedule.ts'
import { GM_ASK_JOB, gmAskJob, gmAsked, withdrawGmAsk } from '../sessions/gm-call.ts'
import { changeSession, type ChangeOutcome, type SessionChange } from '../sessions/change.ts'
import { readByAnswering } from '../sessions/unread-news.ts'
import { playWithout, type PlayOutcome } from '../sessions/play-without.ts'
import { restoreSession, type RestoreOutcome } from '../sessions/restore.ts'
import { unlockSession, type UnlockOutcome } from '../sessions/unlock.ts'
import { rearmStatement } from '../jobs/arm.ts'
import type { AttendanceRow } from '../attendance/render.ts'
import type { InteractionUser } from '../discord/types.ts'

/**
 * One per session. Six people clicking "In" at once must not each read the same
 * tally and each render a different one: the click that crosses quorum has to
 * be the click that renders the confirmed state.
 *
 * The Durable Object's input gate alone is not enough here — it reopens across
 * non-storage I/O, and every read and write in these methods is a D1 call. So
 * the work is chained explicitly, and each method returns the state it just
 * wrote, which is what the interaction response renders.
 */
export class SessionLock extends DurableObject<Env> {
  private chain: Promise<unknown> = Promise.resolve()

  private serialise<T>(work: () => Promise<T>): Promise<T> {
    const next = this.chain.then(work)
    this.chain = next.catch(() => undefined)
    return next as Promise<T>
  }

  /** What this person now says, and everything the post must show afterwards. */
  async setIntent({
    sessionId,
    actor,
    intent,
    startsAt,
    heldAt
  }: AttendanceIntent): Promise<AttendanceRow[]> {
    return this.serialise(async () => {
      // From Discord, the names are a cache this refreshes.
      const userId = await actingPerson(this.env, actor)

      const { attendance, sessions } = schema
      const d = db(this.env)
      const said = d
        .insert(schema.attendance)
        .values({ sessionId, userId, intent, updatedAt: sql`(unixepoch())` })
        .onConflictDoUpdate({
          target: [schema.attendance.sessionId, schema.attendance.userId],
          set: {
            intent,
            // Played without them, until they say anything else.
            excused: sql`CASE WHEN ${schema.attendance.intent} = 'out' AND ${intent} = 'out' THEN ${schema.attendance.excused} ELSE 0 END`,
            updatedAt: sql`(unixepoch())`
          }
        })
      // An "out" goes with the day it was about, as when the move finds it there already.
      const about = intent === 'out' ? heldAt : undefined
      if (about === undefined) await said
      else
        await d.batch([
          said,
          d
            .update(attendance)
            .set({ intent: null, excused: 0 })
            .where(
              and(
                eq(attendance.sessionId, sessionId),
                eq(attendance.userId, userId),
                sql`(SELECT ${sessions.startsAt} FROM ${sessions} WHERE ${sessions.id} = ${sessionId}) <> ${about}`
              )
            )
        ])

      const rows = await this.settle(sessionId, userId)
      // Their Inbox only: the answer stands without it.
      if (startsAt !== undefined)
        await readByAnswering(this.env, sessionId, userId, startsAt).catch(error =>
          console.error('reading session news', sessionId, error)
        )
      return rows
    })
  }

  /**
   * A free-text note against this person's row, whether or not they have said
   * whether they are coming. An empty note clears it.
   *
   * The text is normalised on the way in rather than on the way out: it is
   * rendered inline on a post Kith can never edit, so a newline would break
   * that post's layout permanently.
   *
   * `updated_at` is deliberately left alone on an existing row. The post lists
   * people in the order they answered, and adding a note is not answering —
   * bumping it would shuffle someone to the end of their own list for saying
   * "running late".
   */
  async setNote({ sessionId, actor, note }: AttendanceNote): Promise<AttendanceRow[]> {
    return this.serialise(async () => {
      const userId = await actingPerson(this.env, actor)
      const cleaned = normaliseNote(note)

      await db(this.env)
        .insert(schema.attendance)
        .values({ sessionId, userId, note: cleaned })
        .onConflictDoUpdate({
          target: [schema.attendance.sessionId, schema.attendance.userId],
          set: { note: cleaned }
        })

      return this.settle(sessionId)
    })
  }

  /**
   * Flip one person's attendance, and say it was a person who decided.
   *
   * Behind the same lock as everything else that touches this session's rows: an
   * organiser tapping four toggles quickly is four read-modify-writes, and each
   * one has to render the register the previous one left.
   */
  async toggleAttended({
    sessionId,
    userId,
    shown
  }: {
    sessionId: string
    userId: PersonId
    /** What the button tapped showed: the tap means the other. */
    shown?: boolean | undefined
  }): Promise<void> {
    return this.serialise(async () => {
      const current = await db(this.env)
        .select({ attended: schema.attendance.attended })
        .from(schema.attendance)
        .where(
          and(eq(schema.attendance.sessionId, sessionId), eq(schema.attendance.userId, userId))
        )
        .get()

      const attended = (shown ?? current?.attended === 1) ? 0 : 1

      await db(this.env)
        .insert(schema.attendance)
        .values({ sessionId, userId, attended, attendedSource: 'gm' })
        .onConflictDoUpdate({
          target: [schema.attendance.sessionId, schema.attendance.userId],
          // `gm` is the point: it is what stops a re-run of the assume job
          // putting Kith's guess back over somebody's answer.
          set: { attended, attendedSource: 'gm' }
        })
    })
  }

  /** The same from the site, which says which way: whether they came, of a session that was played. */
  async markCame({
    sessionId,
    userId,
    came
  }: {
    sessionId: string
    userId: PersonId
    came: boolean | null
  }): Promise<'written' | 'not-played' | 'nobody'> {
    return this.serialise(() => markCame(this.env, sessionId, userId, came))
  }

  /** The GM plays without whoever is out: behind the same queue as their answers. */
  async playWithout({
    sessionId,
    actorId,
    out
  }: {
    sessionId: string
    actorId: PersonId
    out: string | undefined
  }): Promise<PlayOutcome> {
    return this.serialise(() => playWithout(this.env, sessionId, actorId, out))
  }

  /** The GM gives it another time or place: behind the same queue, so an answer is about one or the other. */
  async change({
    sessionId,
    actorId,
    to
  }: {
    sessionId: string
    actorId: PersonId
    to: SessionChange
  }): Promise<ChangeOutcome> {
    return this.serialise(() => changeSession(this.env, sessionId, to, actorId))
  }

  /** The GM puts one they called off back on: once, however many ask at once. */
  async restore({
    sessionId,
    actorId
  }: {
    sessionId: string
    actorId: PersonId
  }): Promise<RestoreOutcome> {
    return this.serialise(() => restoreSession(this.env, sessionId, actorId))
  }

  /** The GM takes answers again, and those already in decide how it stands. */
  async unlock({
    sessionId,
    actorId
  }: {
    sessionId: string
    actorId: PersonId
  }): Promise<UnlockOutcome> {
    return this.serialise(async () => {
      const outcome = await unlockSession(this.env, sessionId, actorId)
      // Unlocked either way: the next answer or Refresh reads them again.
      if (outcome === 'unlocked')
        await this.settle(sessionId).catch((error: unknown) =>
          console.error('reading answers after unlocking', sessionId, error)
        )
      return outcome
    })
  }

  /**
   * Refresh: no write, but the same queue, so a refresh landing between two
   * clicks reads a settled state rather than a half-written one.
   */
  async readIntents(sessionId: string): Promise<AttendanceRow[]> {
    return this.serialise(() => this.settle(sessionId))
  }

  /**
   * A drag in Google, applied to the row.
   *
   * Behind the same queue as every click, because a drag in Google and a click
   * on the post are two writers to one session and the whole point of this
   * object is that there is only ever one.
   *
   * It is `moveSession` — the same function a resolved poll and a reschedule
   * call — so the audit row, the re-armed jobs, the notice and the projection
   * are the ones that already exist, not a second set that could drift from
   * them.
   */
  async moveFromGoogle(move: {
    sessionId: string
    startsAt: number
    endsAt: number
    location: string | null
    /** The session as it was read to tell what the calendar changed. */
    was: { startsAt: number; endsAt: number; location: string | null }
  }): Promise<boolean> {
    return this.serialise(async () => {
      const { sessions } = schema
      const now = await db(this.env)
        .select({
          startsAt: sessions.startsAt,
          endsAt: sessions.endsAt,
          location: sessions.location
        })
        .from(sessions)
        .where(eq(sessions.id, move.sessionId))
        .get()
      if (!now) return false
      // What the calendar left alone may have been changed on the site while this waited.
      const { startsAt, endsAt, location } = onlyEdits(move, move.was, now)
      // Unsaid, it stays wherever it is.
      const place = location === now.location ? {} : { location }
      return moveSession(this.env, move.sessionId, { startsAt, endsAt, ...place })
    })
  }

  /**
   * Read the rows back, and confirm the session if this click is the one that
   * crossed the threshold.
   *
   * It happens here, inside the lock, because that is the only place where "the
   * count after my write" is a real number rather than a guess — six people
   * clicking In at once must produce one crossing, not six.
   *
   * Dropping back below afterwards does **not** un-confirm. #28 is explicit:
   * whether a confirmed session is still on once somebody drops out is the
   * organiser's call, so the post says what happened and Kith decides nothing.
   */
  private async settle(sessionId: string, actorId?: PersonId): Promise<AttendanceRow[]> {
    const rows = await attendanceRows(this.env, sessionId)

    const target = await loadProjectionTarget(this.env, sessionId)
    if (!target) return rows

    const quorum = quorumOf(target, rows)

    /**
     * Somebody on the roster cannot make it, under a rule where that is the
     * whole answer. The evening has to move.
     *
     * One batch, for the reason the confirmation below is one: a session marked
     * JEOPARDY with nothing armed to ask about a new date is a table left
     * looking at a post that says the date will not work and offers nothing —
     * and a reschedule armed without the state written would ask about a date
     * nothing said was a problem.
     *
     * The poll is a job and not a call made here. A click has three seconds and
     * has to spend them rewriting its own message; a poll is a D1 batch plus a
     * Discord post, which is exactly what this repo puts on the next drain.
     */
    if (
      vetoed(quorum, target) &&
      !(await this.rescheduleInFlight(sessionId, target.session.startsAt))
    ) {
      const d = db(this.env)
      // The first of them, when several have said out. `openedBy` is one column,
      // the poll is one question, and all of them are asking it.
      const by = quorum.vetoes[0] as string

      await d.batch([
        d
          .update(schema.sessions)
          .set({ state: 'JEOPARDY', updatedAt: sql`(unixepoch())` })
          // Guarded on what this read saw, like the clock's write is: LOCKED,
          // CANCELLED and PLAYED cannot be reached from here — `takesIntent`
          // refuses the click first — but a cancel landing between the read and
          // this write must not be undone by it.
          .where(
            and(
              eq(schema.sessions.id, sessionId),
              sql`${schema.sessions.state} IN ('SCHEDULED', 'CONFIRMED', 'JEOPARDY')`,
              // Nor one on another day by now: a new regular day moves it without this lock.
              eq(schema.sessions.startsAt, target.session.startsAt)
            )
          ),

        // Re-armed rather than added, which is what makes a veto of an
        // already-moved date work: the job row from the last cycle is `done`, and
        // this moves it rather than failing on its id.
        // The GM is asked, and nothing else happens until they answer: call it
        // off, or find another date (src/sessions/gm-call.ts).
        rearmStatement(d, [gmAskJob(sessionId, by)]),

        // Whose decision it was. The one state change here that a count did not
        // make, so unlike `SESSION_CONFIRMED` this row names somebody — and it
        // names *the person who clicked*, not the first `out` in row order. Those
        // are usually the same person and the trail is worth nothing on the
        // occasion they are not.
        d.insert(schema.auditLog).values({
          id: crypto.randomUUID(),
          actorUserId: actorId ?? by,
          action: SESSION_VETOED,
          targetType: 'session',
          targetId: sessionId,
          detail: { before: target.session.state, after: 'JEOPARDY', roster: quorum.roster }
        })
      ])

      return rows
    }

    /**
     * The objection was taken back, and nothing has gone out about it.
     *
     * The click path wrote JEOPARDY, so the click path can undo it — and only
     * while that is still all that happened. Once a poll is up the evening is
     * being discussed in the channel and taking the question back down is the
     * organiser's, like every other reversal here (phase 8 decided so), and this
     * does not change it.
     *
     * Without this a withdrawal left the session marked for ever: nothing else
     * writes a session out of JEOPARDY under this rule — `crossesThreshold`
     * declines and `checkJeopardy` only ever writes it *in* — so `/upcoming` and
     * the console would have gone on calling a perfectly fine evening "moving".
     */
    if (
      quorum.rule === 'unanimous' &&
      quorum.vetoes.length === 0 &&
      target.session.state === 'JEOPARDY' &&
      !(await this.pollIsOpen(sessionId))
    ) {
      const d = db(this.env)
      await d.batch([
        d
          .update(schema.sessions)
          .set({ state: 'SCHEDULED', updatedAt: sql`(unixepoch())` })
          // Guarded, like every other state write out here in the drain's world: a
          // cancel landing between the read and this must not be undone by it.
          .where(and(eq(schema.sessions.id, sessionId), eq(schema.sessions.state, 'JEOPARDY'))),

        // And the question it was about to ask is called off rather than left to
        // run and refuse itself. `openRescheduleFor` would decline it — it re-reads
        // the verdict for this exact reason — but a job that exists only to log
        // that there was nothing to do is a job somebody has to read past.
        d
          .update(schema.jobs)
          .set({ state: 'cancelled', claimedUntil: null, lastError: null })
          .where(and(eq(schema.jobs.id, `${RESCHEDULE_JOB}:${sessionId}`), STILL_TO_OPEN))
      ])
      // And the GM's question with it: still waiting to go, it is called off;
      // already sent, it is forgotten so that a fresh `out` asks again.
      await withdrawGmAsk(this.env, sessionId, target.session.startsAt)

      return rows
    }

    if (crossesThreshold(quorum, target)) {
      const d = db(this.env)
      await d.batch([
        d
          .update(schema.sessions)
          .set({ state: 'CONFIRMED', updatedAt: sql`(unixepoch())` })
          .where(eq(schema.sessions.id, sessionId)),

        // The notice is a job rather than a post made here, and that is a
        // deliberate reading of #28. A click has three seconds to answer, and
        // the thing that must happen inside them is the rewrite of its own
        // message — which it does. Spending them on a second Discord call to
        // post the notice risks the response Discord is actually waiting for.
        //
        // So: armed in the same batch as the confirmation, posted by the next
        // minute's drain, and inspectable and re-runnable in between like every
        // other piece of time-shifted work in this repo.
        d
          .insert(schema.jobs)
          .values({
            id: `session.confirmed-notice:${sessionId}`,
            kind: 'session.confirmed-notice',
            payload: { sessionId },
            idempotencyKey: `session.confirmed-notice:${sessionId}`,
            runAt: sql`(unixepoch())`
          })
          .onConflictDoNothing(),

        // And on the record, in the same batch as the state it records. The
        // gap between this row and `sessions.created_at` is the campaign's lead
        // time to quorum, and a confirmation that committed without its audit
        // row would be a session that silently left the average.
        //
        // `actor_user_id` is null: nobody decided this. The count did, on the
        // click that happened to cross it, and attributing it to that person
        // would read as though they had confirmed it themselves.
        d.insert(schema.auditLog).values({
          id: crypto.randomUUID(),
          actorUserId: null,
          action: SESSION_CONFIRMED,
          targetType: 'session',
          targetId: sessionId,
          detail: { required: quorum.required }
        })
      ])
    }

    return rows
  }

  /**
   * Whether this evening is already being rescheduled.
   *
   * The veto branch is reached by **every** click on a session that has a standing
   * objection — including Refresh, which writes nothing — because `vetoed()` reads
   * the rows and not the click. Without this it re-armed the job and wrote a
   * second, third, fourth audit row every time somebody looked at the post, and
   * once a poll had closed without a winner each further click opened another
   * identical poll.
   *
   * Two questions, and they are **not** the same question — which is the thing
   * that took two goes to get right. An **open poll** means the question is
   * already out in the channel and cannot be taken back by a click. A **pending or
   * claimed job** only means a click is on its way to the drain, which is a minute
   * that has not happened yet.
   *
   * So arming is blocked by either, and *un*-arming by the poll alone: a
   * withdrawal inside that minute is precisely the case the un-veto exists for,
   * and treating the armed job as a done deal is what stopped it working.
   *
   * Neither is the same as "this session is JEOPARDY". A move made
   * while a poll is open leaves that behind, and so does the clock, which is why a
   * veto has to be able to act on a JEOPARDY session at all.
   */
  private async pollIsOpen(sessionId: string): Promise<boolean> {
    const open = await db(this.env)
      .select({ id: schema.datePolls.id })
      .from(schema.datePolls)
      .where(
        and(eq(schema.datePolls.targetSessionId, sessionId), eq(schema.datePolls.status, 'open'))
      )
      .get()
    return open !== undefined
  }

  private async rescheduleInFlight(sessionId: string, startsAt: number): Promise<boolean> {
    if (await this.pollIsOpen(sessionId)) return true
    // The GM has the question for this date already. Asking again on every
    // Refresh would be a DM per click.
    if (await gmAsked(this.env, sessionId, startsAt)) return true

    const jobs = await db(this.env)
      .select({ state: schema.jobs.state })
      .from(schema.jobs)
      .where(
        inArray(schema.jobs.id, [`${RESCHEDULE_JOB}:${sessionId}`, `${GM_ASK_JOB}:${sessionId}`])
      )
      .all()

    return jobs.some(job => job.state === 'pending' || job.state === 'claimed')
  }

  /**
   * The phase-0 exit criterion: a click that reaches D1 and comes back with the
   * tally to render. Phase 3 replaces this with intent, quorum and jeopardy —
   * the shape, read-modify-write behind the lock, is the shape they will use.
   */
  async click(target: string, actor: InteractionUser): Promise<SmokeTally> {
    return this.serialise(async () => {
      await rememberUser(this.env, actor)

      const key = tallyKey(target)
      const current = (await tally(this.env, key)) ?? { clicks: 0 }
      const next: SmokeTally = {
        clicks: current.clicks + 1,
        lastBy: actor.global_name ?? actor.username,
        asOf: new Date().toISOString()
      }

      await db(this.env)
        .insert(schema.settings)
        .values({ key, value: next })
        .onConflictDoUpdate({
          target: schema.settings.key,
          set: { value: next, updatedAt: sql`(unixepoch())` }
        })

      return next
    })
  }
}

/**
 * Six people clicking In at once is the case this exists for. Each click reads,
 * writes and re-renders behind the same chain, and the rows it returns are the
 * rows that click wrote — so the response can render what was just written
 * without going back to look, and two clicks can never render the same tally.
 */
export interface AttendanceIntent {
  sessionId: string
  actor: Actor
  intent: 'in' | 'out' | 'maybe'
  /** The date they were shown, where whoever asked says so. */
  startsAt?: number | undefined
  /** When it was to be as they answered, whatever they were shown. */
  heldAt?: number
}

export interface AttendanceNote {
  sessionId: string
  actor: Actor
  note: string
}

/** One line, no surprises, short enough to sit beside a name. */
export function normaliseNote(note: string): string | null {
  const cleaned = note.replace(/\s+/g, ' ').trim().slice(0, 140)
  return cleaned.length > 0 ? cleaned : null
}

export interface SmokeTally {
  clicks: number
  lastBy?: string
  asOf?: string
}

export function tallyKey(target: string): string {
  return `smoke:${target}`
}

export async function tally(env: Env, key: string): Promise<SmokeTally | undefined> {
  const row = await db(env).select().from(schema.settings).where(eq(schema.settings.key, key)).get()
  return row?.value as SmokeTally | undefined
}
