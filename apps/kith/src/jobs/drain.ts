import { ANSWER_JOB, ASK_JOB, type Answered } from '../campaigns/join-requests.ts'
import { dmPlace, tellAsk } from '../notify/join-news.ts'
import { currentPerson, discordOf } from '../db/users.ts'
import type { PersonId } from '../people.ts'
import { and, lte } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { enqueueProjection, enqueueUnprojection } from '../projection/outbox.ts'
import { surfacesFor } from '../campaigns/event-cap.ts'
import { postAndThread } from '../attendance/post-and-thread.ts'
import { startSessionThread } from '../attendance/thread.ts'
import { DAY_OF_JOB, armDayOf, isDayOf } from '../attendance/day-of.ts'
import { dmDayOf, postDayOfOnce } from '../attendance/day-of-post.ts'
import { postNoticeOnce } from '../attendance/notice.ts'
import { checkJeopardy, jeopardyLabel } from '../attendance/jeopardy.ts'
import { sendReminder } from '../attendance/reminders.ts'
import { emailDayOf } from '../notify/email-reminders.ts'
import { NEWS_JOB, type News, armNews } from '../notify/news-job.ts'
import { emailNews } from '../notify/table-news.ts'
import { assumeAttendance, registerRows } from '../attendance/assume.ts'
import { gmOf } from '../campaigns/roster.ts'
import { attendanceRows } from '../attendance/rows.ts'
import { quorumOf } from '../attendance/quorum.ts'
import { RESCHEDULE_JOB, type RescheduleAsk, openRescheduleFor } from '../polls/reschedule.ts'
import { GM_ASK_JOB, askTheGm, gmAskJob, gmAsked } from '../sessions/gm-call.ts'
import { postChanged } from '../sessions/change.ts'
import { CHANGED_NOTICE_JOB, REGULAR_MOVED_JOB } from '../sessions/changed-news.ts'
import { postRegularMoved } from '../campaigns/regular-move.ts'
import { GOES_AHEAD_JOB, RESTORED_NOTICE_JOB } from '../sessions/on-notices.ts'
import { postGoesAhead } from '../sessions/play-without.ts'
import { postRestored } from '../sessions/restore.ts'
import { CANCELLED_NOTICE_JOB, postCancelledLater } from '../sessions/lifecycle.ts'
import { rearm } from './arm.ts'
import { heldBack } from './held.ts'
import { hold, reclaimable } from './lease.ts'
import { confirmedNotice, jeopardyNotice } from '../attendance/render.ts'
import { correctionPost } from '../attendance/register-post.ts'
import { dmPoll, postCloseNotice, postPollPost } from '../polls/post.ts'
import { applyFollowUp } from '../polls/canonise.ts'
import { APPLY_JOB, type ApplyPayload } from '../polls/apply-job.ts'
import { SYNC_JOB, runSync } from '../google/sync.ts'
import { isResting, loadProjectionTarget, targetCircle } from '../projection/target.ts'
import { dmOnce, runnerOf } from '../discord/admin-dm.ts'
import { WATCH_JOB, inviteToServer, watchForJoin } from '../hub/server-invite.ts'
import { INVITE_JOB } from './invite.ts'
import { CONFIRM_JOB, TELL_JOB, confirmClaimsNow, tellAboutClaim } from '../hub/interest-claims.ts'
import { roleOutcome } from '../obs/role-alert.ts'
import { ROLE_JOB, giveGameRole } from '../hub/game-role.ts'
import { HOME_CIRCLE } from '../circles/index.ts'
import { STOP_SIGN_JOB, retryStopSign } from '../hub/safety.ts'
import { SUGGESTION_JOB, notifySuggestion } from '../hub/suggestions.ts'
import { STOP_RESUMED_JOB, sayResumed } from '../hub/stop-now.ts'
import { REST_NOTICE_JOB, postRestNotice } from '../campaigns/rest-notice.ts'
import { settlePlace } from '../campaigns/place.ts'
import { PLACE_JOB } from './place.ts'
import { LET_GO_JOB, letGoAgain } from '../site-gone.ts'
import { SITE_SEAT_JOB, askSiteAgain } from '../site-seats.ts'
import { SURVEY_DM_JOB, dmSurvey } from '../surveys/index.ts'
import {
  RECAP_DM_JOB,
  RECAP_POST_JOB,
  RECAP_POST_TRIES,
  dmRecap,
  postRecap
} from '../logs/recap.ts'

const BATCH = 25
/** The jobs that ask the game sites, each with a payload it reads itself. */
const ASKS_SITES = new Map([[PLACE_JOB, settlePlace]])
  .set(SITE_SEAT_JOB, askSiteAgain)
  .set(LET_GO_JOB, letGoAgain)

/**
 * Runs every minute. Claims due jobs with a lease so a slow run and the next
 * tick cannot both execute the same job, then dispatches each one.
 */
export async function drainJobs(env: Env): Promise<number> {
  const d = db(env)
  const now = Math.floor(Date.now() / 1000)

  const due = await d
    .select()
    .from(schema.jobs)
    .where(and(reclaimable(now), lte(schema.jobs.runAt, now)))
    .limit(BATCH)

  let ran = 0
  const drainOne = async (job: (typeof due)[number]) => {
    const held = await hold(env, job, now)
    if (!held) return
    try {
      if (await heldBack(env, job, now)) return
      await runJob(job, env)
      await held.done()
      ran++
    } catch (error) {
      await held.stopped(error)
    }
  }
  // Those that ask a game site, which may be slow, beside the rest.
  const asking = Promise.all(due.filter(job => ASKS_SITES.has(job.kind)).map(drainOne))
  for (const job of due.filter(one => !ASKS_SITES.has(one.kind))) await drainOne(job)
  await asking
  return ran
}

async function runJob(job: typeof schema.jobs.$inferSelect, env: Env): Promise<void> {
  const asks = ASKS_SITES.get(job.kind)
  if (asks) return asks(env, job.payload as Record<string, unknown>)
  const retried = job.attempts > 0
  // Its handler says which fields it needs, and refuses a job without them.
  const given = job.payload as never
  switch (job.kind) {
    /**
     * The bridge from D1 to the outbox. A session is created or changed in the
     * database — by the seed in phase 1, by the console and the materialiser
     * later — and the row that says "this needs projecting" is a job, not a
     * queue message, so it can be seen, re-armed and re-run.
     */
    case 'session.project': {
      const { sessionId } = job.payload as { sessionId?: string }
      if (!sessionId) throw new Error(`session.project job ${job.id} has no sessionId`)
      const target = await loadProjectionTarget(env, sessionId)
      // Its campaign was rested or concluded: what is up comes down.
      if (target && isResting(target)) {
        await enqueueUnprojection(env, sessionId)
        return
      }
      // Google always; Discord only while this session is one of its campaign's
      // next two. A scheduled event further out than that is a slot spent on
      // something nobody is looking at yet.
      await enqueueProjection(env, sessionId, await surfacesFor(env, sessionId, new Date()))
      return
    }

    /**
     * The attendance post, sent once. Send-only: this job records the message
     * id and never touches the message again — a re-run finds the id and does
     * nothing rather than posting a second one.
     */
    case 'session.post-attendance': {
      const { sessionId } = job.payload as { sessionId?: string }
      if (!sessionId) throw new Error(`session.post-attendance job ${job.id} has no sessionId`)

      /**
       * A running campaign's session takes no signup post: it is reminded on the
       * day instead (`src/attendance/day-of.ts`).
       *
       * This job is still armed for one by the paths that predate the day-of
       * reminder — the seed, the carry-over's fresh post after a date poll, and
       * the rows already in `jobs` from before — so rather than teaching each of
       * them, the job hands itself on to the day-of job and posts nothing.
       */
      const target = await loadProjectionTarget(env, sessionId)
      if (target && isDayOf(target)) {
        await armDayOf(env, sessionId, target.session.startsAt, targetCircle(target))
        return
      }

      await postAndThread(env, sessionId)
      return
    }

    /**
     * The day-of reminder for a running campaign's session: posted the morning
     * of, in the campaign's own channel, once per date (`postDayOfOnce`).
     */
    case DAY_OF_JOB: {
      const { sessionId } = job.payload as { sessionId?: string }
      if (!sessionId) throw new Error(`${DAY_OF_JOB} job ${job.id} has no sessionId`)

      const target = await loadProjectionTarget(env, sessionId)
      // Called off, played, or gone: there is nothing to remind anybody of.
      if (!target || target.session.state === 'CANCELLED' || target.session.state === 'PLAYED')
        return
      // Ran late enough that the evening has started. A reminder now is noise.
      if (target.session.startsAt <= Math.floor(Date.now() / 1000)) return
      // Only a running campaign's session is reminded this way; a game day's has
      // its own post.
      if (!isDayOf(target)) return
      // A table that is resting or over isn't meeting. Bringing it back re-arms this.
      if (isResting(target)) return

      // By email first, for whoever turned it on: a campaign with no Discord
      // channel gets no post below, and waits there for one.
      await emailDayOf(env, target)

      const messageId = await postDayOfOnce(env, target)

      // The thread hangs off the session's post, which the reminder has just
      // become if it had none. Re-read, because that write was just made.
      const posted = await loadProjectionTarget(env, sessionId)
      if (posted) await startSessionThread(env, posted)
      // Last, so a retry after a failed DM finds the post and thread already up.
      await dmDayOf(env, target, messageId)
      return
    }

    /**
     * Quorum was reached. A short notice in the session's thread, posted once —
     * the claim under its own label is what makes "once" true, not this job
     * running once.
     */
    case 'session.confirmed-notice': {
      const { sessionId } = job.payload as { sessionId?: string }
      if (!sessionId) throw new Error(`session.confirmed-notice job ${job.id} has no sessionId`)

      const target = await loadProjectionTarget(env, sessionId)
      // The session is gone, or it is no longer confirmed — a notice saying it
      // is on would be worse than no notice at all.
      if (!target || target.session.state !== 'CONFIRMED') return

      await postNoticeOnce(env, target, 'confirmed', confirmedNotice(target))
      return
    }

    /**
     * A day out: does it still run. It writes `sessions.state` and nothing else
     * — no notice here, and no cancellation ever. When the answer is no the
     * response is a date poll, which is phase 4's, so this marks the session and
     * leaves the deciding to people.
     */
    case 'jeopardy.check': {
      const { sessionId } = job.payload as { sessionId?: string }
      if (!sessionId) throw new Error(`jeopardy.check job ${job.id} has no sessionId`)

      const target = await loadProjectionTarget(env, sessionId)
      if (!target) return

      const outcome = await checkJeopardy(env, target)
      // Only the session that actually fell short gets a notice. The other three
      // outcomes are "nothing to say", and a notice asking whether a confirmed
      // session is happening is worse than silence.
      if (outcome !== 'in-jeopardy') return

      // The verdict, not a second reading of one column. `in-jeopardy` is reached
      // two ways — short of a quorum, or vetoed — and the notice is the thing that
      // knows the difference. Asking `requiredFor` here meant a rostered campaign
      // returned null and the notice was skipped for the one session that most
      // needed one.
      const rows = await attendanceRows(env, sessionId)
      const quorum = quorumOf(target, rows)

      /**
       * Read again, and it can disagree with the one the check made.
       *
       * `checkJeopardy` reads the rows, decides, and returns; this reads them a
       * second time to render. A veto withdrawn between the two leaves the session
       * marked with nobody out — and the notice keys on the *rule*, so it took the
       * veto branch anyway and announced "**This one has to move.** … 0 of 3
       * cannot make it", which is the fallback `outNames` calls impossible. There
       * is nothing to say about an objection that has been taken back, and nothing
       * to arm either.
       */
      if (quorum.rule === 'unanimous' && quorum.vetoes.length === 0) return

      /**
       * Under the veto rule nothing goes to the table until the GM has decided:
       * the GM is asked (call it off, or find another date) and the notice
       * follows their answer. The clock has to be able to start this and not
       * only a click, because an `out` reaches D1 from the console too.
       */
      if (quorum.rule === 'unanimous') {
        if (!(await gmAsked(env, sessionId, target.session.startsAt))) {
          await rearm(db(env), [gmAskJob(sessionId, quorum.vetoes[0] as string)])
        }
        return
      }

      await postNoticeOnce(
        env,
        target,
        // The date and not the session: a vetoed evening moved by a date poll and
        // vetoed again on its new date found the old claim standing and posted
        // nothing at all.
        await jeopardyLabel(env, target.session),
        jeopardyNotice({
          target,
          rows,
          gm: await gmFor(env, target.campaign?.id),
          quorum,
          asOf: new Date()
        })
      )

      return
    }

    /** A roster member can't make it: ask the GM what happens next. */
    case GM_ASK_JOB: {
      const { sessionId, by } = job.payload as { sessionId?: string; by?: string }
      if (!sessionId) throw new Error(`${GM_ASK_JOB} job ${job.id} has no sessionId`)
      const outcome = await askTheGm(env, sessionId, by)
      if (outcome !== 'asked-by-dm') console.log(GM_ASK_JOB, sessionId, outcome)
      return
    }

    /** The GM plays without whoever is out, put one back on, changed it, or called it off: tell the table. */
    case GOES_AHEAD_JOB:
      return postGoesAhead(env, given, retried)
    case RESTORED_NOTICE_JOB:
      return postRestored(env, given)
    case CHANGED_NOTICE_JOB:
      return postChanged(env, job.id, given)
    case REGULAR_MOVED_JOB:
      return postRegularMoved(env, job.id, given)
    case CANCELLED_NOTICE_JOB:
      return postCancelledLater(env, given, retried)

    /**
     * The GM chose another date (or there was nobody to ask), so the table is
     * asked when instead.
     *
     * The poll before the notice, on purpose: the notice says a date poll is the
     * next step, and a notice that says so with no poll behind it is worse than
     * one that arrives a minute later. `openPoll` refuses a session that already
     * has one open, and `postNoticeOnce` claims its label, so a retry of this
     * whole job opens nothing twice and says nothing twice.
     */
    case RESCHEDULE_JOB: {
      const { sessionId, by, days } = given as RescheduleAsk
      if (!sessionId) throw new Error(`${RESCHEDULE_JOB} job ${job.id} has no sessionId`)

      const opened = await openRescheduleFor(env, sessionId, { by, now: new Date(), dates: days })

      /**
       * **`already-open` is not a reason to stop**, and returning on it was a bug
       * of exactly one line's placement. The notice lives below this; a notice
       * Discord refused with a 4xx has its claim released by `postNoticeOnce`
       * precisely so a retry can make it — and the retry returned here, one line
       * above the post it was retrying for. The poll being open is the state this
       * job is trying to reach.
       *
       * Every other refusal is a session that is gone, a campaign with nobody on
       * it, or an objection that has been taken back, and those do stop: nothing
       * is wrong with the job and a retry would reach the same answer.
       */
      if (!opened.ok && opened.reason !== 'already-open') {
        console.log(RESCHEDULE_JOB, sessionId, opened.reason)
        return
      }

      const target = await loadProjectionTarget(env, sessionId)
      if (!target) return
      const rows = await attendanceRows(env, sessionId)

      // The same notice the clock posts a day out, under the same date-scoped
      // label — so whichever of them gets there first is the one that speaks, and
      // the other finds the claim taken.
      await postNoticeOnce(
        env,
        target,
        await jeopardyLabel(env, target.session),
        jeopardyNotice({
          target,
          rows,
          gm: await gmFor(env, target.campaign?.id),
          quorum: quorumOf(target, rows),
          asOf: new Date()
        })
      )
      return
    }

    /**
     * It is over. Write the register from what people said, mark it as an
     * assumption, and mark the session PLAYED. The correction post is the PR
     * above this one.
     */
    case 'attendance.assume': {
      const { sessionId } = job.payload as { sessionId?: string }
      if (!sessionId) throw new Error(`attendance.assume job ${job.id} has no sessionId`)

      const target = await loadProjectionTarget(env, sessionId)
      if (!target) return

      const assumed = await assumeAttendance(env, target)

      // Nobody on the roster and nobody who clicked: there is no register to
      // correct, and a post with no buttons is a post that says nothing.
      if (assumed.length === 0) return

      // Re-read rather than rendering `assumed`: an organiser who corrected a
      // row before this ran keeps their answer, and the post has to show it.
      const correction = correctionPost(target, await registerRows(env, sessionId), new Date())

      // The register and the recap are the GM's alone, so they go to them by
      // DM. A GM whose DMs are closed, or no GM at all, gets the thread.
      const runner = await runnerOf(env, { campaignId: target.session.campaignId })
      if (runner) {
        const sent = await dmOnce(env, {
          to: runner,
          targetId: sessionId,
          label: 'correction:dm',
          payload: correction,
          circleId: targetCircle(target)
        })
        if (sent.outcome !== 'closed') return
      }

      await postNoticeOnce(env, target, 'correction', correction)
      return
    }

    /**
     * One rung of the ladder. A DM to everybody who has not answered, and one
     * shared message in the thread for everybody whose DMs are shut.
     */
    case 'reminder.step': {
      const { sessionId, hours } = job.payload as { sessionId?: string; hours?: number }
      if (!sessionId) throw new Error(`reminder.step job ${job.id} has no sessionId`)
      if (hours === undefined) throw new Error(`reminder.step job ${job.id} has no hours`)

      const target = await loadProjectionTarget(env, sessionId)
      if (!target) return

      await sendReminder(env, target, hours)
      return
    }

    /**
     * Put the poll up. Guarded by the recorded message id rather than by the
     * job, so a redelivery cannot produce a second post with a second live
     * select.
     */
    case 'poll.post': {
      const { pollId } = job.payload as { pollId?: string }
      if (!pollId) throw new Error(`poll.post job ${job.id} has no pollId`)

      await armNews(env, { what: 'poll', pollId }, retried)
      const messageId = await postPollPost(env, pollId)
      await dmPoll(env, pollId, messageId)
      return
    }

    /**
     * Answering has stopped. Post a notice saying where the tallies landed —
     * the poll post cannot be disarmed and cannot say so itself, and under
     * send-only there is nothing to edit. The select is refused by the handler
     * from here on.
     */
    case 'poll.close': {
      const { pollId } = job.payload as { pollId?: string }
      if (!pollId) throw new Error(`poll.close job ${job.id} has no pollId`)

      await postCloseNotice(env, pollId)
      return
    }

    /**
     * What closing a poll set in motion. Armed in the same batch as the close, so "this poll is closed" and "the
     * move it decided on is owed" are one fact rather than two that a refused
     * Discord call can pull apart. Retried with backoff like every other job,
     * and written to be retried: the move re-arms with upserts and posts its
     * notice under a claim.
     */
    case APPLY_JOB: {
      const { pollId, sessionId, wasStartsAt, wasEndsAt, moved } = job.payload as ApplyPayload
      if (!pollId) throw new Error(`${APPLY_JOB} job ${job.id} has no pollId`)
      if (sessionId)
        await applyFollowUp(env, pollId, sessionId, wasStartsAt, wasEndsAt, moved === 1)
      return
    }

    case NEWS_JOB:
      return emailNews(env, job.payload as News, job.attempts)

    /** Armed before December 2026, when somebody waited at the server's door: nobody does now. */
    case 'server-request.ask':
    case 'server-request.check':
      return

    /** A recap just written: post it in its session's thread. */
    case RECAP_POST_JOB: {
      const { logId } = job.payload as { logId?: number }
      if (logId === undefined) throw new Error(`${RECAP_POST_JOB} job ${job.id} has no logId`)
      if (job.attempts >= RECAP_POST_TRIES) {
        console.error('recap given up', logId, job.lastError)
        return
      }
      await postRecap(env, logId)
      return
    }

    /** A recap just posted: DM its table's players, when its GM asked for that. */
    case RECAP_DM_JOB: {
      const { logId } = job.payload as { logId?: number }
      if (logId === undefined) throw new Error(`${RECAP_DM_JOB} job ${job.id} has no logId`)
      await dmRecap(env, logId)
      return
    }

    /** A survey just sent: DM each player of its table, once each. */
    case SURVEY_DM_JOB: {
      const { surveyId } = job.payload as { surveyId?: string }
      if (!surveyId) throw new Error(`${SURVEY_DM_JOB} job ${job.id} has no surveyId`)
      await dmSurvey(env, surveyId)
      return
    }

    case SUGGESTION_JOB: {
      const { suggestionId } = job.payload as { suggestionId?: string }
      if (!suggestionId) throw new Error(`${SUGGESTION_JOB} job ${job.id} has no suggestionId`)
      return void (await notifySuggestion(env, suggestionId))
    }

    case STOP_SIGN_JOB: {
      const { stopSignId } = job.payload as { stopSignId?: string }
      if (!stopSignId) throw new Error(`${job.kind} job ${job.id} has no stopSignId`)
      return retryStopSign(env, stopSignId)
    }

    case REST_NOTICE_JOB:
      return postRestNotice(env, job.id, job.payload)
    case STOP_RESUMED_JOB:
      return sayResumed(env, job.payload)

    /** A typed username from somebody who fell off sign-in: match it, and tell the GM. */
    case TELL_JOB: {
      const { claimId } = job.payload as { claimId?: string }
      if (!claimId) throw new Error(`${TELL_JOB} job ${job.id} has no claimId`)
      await tellAboutClaim(env, claimId)
      return
    }

    /** Somebody signed in whose username has typed-name claims waiting. */
    case CONFIRM_JOB: {
      const { userId } = job.payload as { userId?: PersonId }
      if (!userId) throw new Error(`${CONFIRM_JOB} job ${job.id} has no userId`)
      await confirmClaimsNow(env, await currentPerson(env, userId))
      return
    }

    /** Somebody asks to join a campaign: tell whoever answers it. */
    case ASK_JOB: {
      const { askId } = job.payload as { askId?: string }
      if (!askId) throw new Error(`${ASK_JOB} job ${job.id} has no askId`)
      return tellAsk(env, askId)
    }

    /** Their ask was answered, or a seat came up for them: tell them. */
    case ANSWER_JOB: {
      const { askId, place } = job.payload as { askId?: string; place?: Answered }
      if (!askId || !place) throw new Error(`${ANSWER_JOB} job ${job.id} has no askId or place`)
      return dmPlace(env, { askId, place })
    }

    /** Somebody in a campaign, or out of one: their invite to its circle's Discord server. */
    case INVITE_JOB: {
      const { userId, circleId } = job.payload as { userId?: PersonId; circleId?: string }
      if (!userId || !circleId)
        throw new Error(`${INVITE_JOB} job ${job.id} has no userId or circleId`)
      await inviteToServer(env, await currentPerson(env, userId), circleId)
      return
    }

    /** Somebody let into the server: have they arrived yet? */
    case WATCH_JOB: {
      const {
        userId,
        circleId = HOME_CIRCLE,
        step
      } = job.payload as { userId?: PersonId; circleId?: string; step?: number }
      if (!userId) throw new Error(`${WATCH_JOB} job ${job.id} has no userId`)
      await watchForJoin(env, await currentPerson(env, userId), circleId, step ?? 0)
      return
    }

    /** Somebody signed up for a campaign and is in the server: its role. */
    case ROLE_JOB: {
      const { userId: named, campaignId } = job.payload as {
        userId?: PersonId
        campaignId?: string
      }
      if (!named || !campaignId)
        throw new Error(`${ROLE_JOB} job ${job.id} has no userId or campaignId`)
      const userId = await currentPerson(env, named)
      const outcome = await giveGameRole(env, userId, campaignId)
      if (outcome !== 'given') console.log(ROLE_JOB, userId, campaignId, outcome)
      await roleOutcome(env, userId, campaignId, outcome)
      return
    }

    // Google says something on the calendar changed. What changed is whatever the
    // list call says changed: the push carried no body, and this job holds none either.
    case SYNC_JOB:
      await runSync(env)
      return

    default:
      throw new Error(`unknown job kind: ${job.kind}`)
  }
}

/** A campaign's GM, and who they are on Discord, for a post that names them. */
async function gmFor(env: Env, campaignId: string | undefined) {
  const userId = campaignId === undefined ? undefined : await gmOf(env, campaignId)
  return userId === undefined ? undefined : { userId, discordId: await discordOf(env, userId) }
}
