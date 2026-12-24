import { sendCopies } from '../campaign-copy.ts'
import { tellRenames } from '../site-changed.ts'
import { tellSites } from '../site-shown.ts'
import { tellStops } from '../hub/stop-now.ts'
import { settleCampaigns } from '../privacy/switch-off.ts'
import type { Env } from '../env.ts'
import { drainJobs } from '../jobs/drain.ts'
import { beginRegular } from '../campaigns/begin.ts'
import { materialiseHorizon } from '../campaigns/materialise.ts'
import { reconcileDiscordEvents } from '../discord/reconcile.ts'
import { noGoogle } from '../google/calendar.ts'
import { renewWatchIfDue } from '../google/watch.ts'
import { reconcile } from '../google/sync.ts'
import { sweepBackports } from '../backport.ts'
import { sweepFeedback } from '../feedback.ts'

/**
 * The clock. One cron expression, every minute, and the five logical schedules
 * derived from the time it fired — because Workers Free caps an *account* at
 * five cron triggers and this account has other Workers holding most of them.
 * Dispatching by time costs nothing: the minute tick runs anyway.
 */
import { pruneFunnel } from '../obs/funnel.ts'
import { pruneViews } from '../obs/views.ts'

export type Tick = 'drain' | 'horizon' | 'watch-renew' | 'reconcile' | 'backports' | 'feedback'

/** Which schedules fire for a minute, in the order they should run. UTC. */
export function ticksDueAt(when: Date): Tick[] {
  const minute = when.getUTCMinutes()
  const hour = when.getUTCHours()
  const ticks: Tick[] = ['drain']
  if (minute === 0) ticks.push('horizon')
  if (hour === 4 && minute === 0) ticks.push('watch-renew')
  if (hour === 5 && minute === 30) ticks.push('reconcile')
  if (minute === 45) ticks.push('backports')
  if (minute === 23) ticks.push('feedback')
  return ticks
}

export async function handleScheduled(event: ScheduledController, env: Env): Promise<void> {
  for (const tick of ticksDueAt(new Date(event.scheduledTime))) {
    switch (tick) {
      case 'drain':
        await drainJobs(env)
        try {
          await tellStops(env, new Date(event.scheduledTime))
        } catch (error) {
          console.error('stop signs: sites not told', error)
        }
        try {
          await tellSites(env, new Date(event.scheduledTime))
        } catch (error) {
          console.error('site-shown: sites not told', error)
        }
        try {
          await tellRenames(env, new Date(event.scheduledTime))
        } catch (error) {
          console.error('site-changed: sites not told', error)
        }
        try {
          await sendCopies(env, new Date(event.scheduledTime))
        } catch (error) {
          console.error('campaign-copy: sites not sent', error)
        }
        break

      case 'horizon':
        // First, which campaigns are hidden with their GM's account: a roster
        // change since may have settled it otherwise.
        try {
          await settleCampaigns(env)
        } catch (error) {
          console.error('switch-off: settle failed', error)
        }
        // Then any whose first regular session couldn't start it at the time.
        try {
          await beginRegular(env)
        } catch (error) {
          console.error('begin: campaigns not started', error)
        }
        // Every RUNNING campaign with a cadence, out to the horizon. It inserts
        // and never updates, and the ids are derived, so running it twice in an
        // hour is free and running it after an outage catches up by itself.
        await materialiseHorizon(env, new Date(event.scheduledTime))
        // Then the server's event list is made to match: every upcoming
        // session that should have an event gets one (or keeps it in step),
        // and every event that should not be there comes down. Hourly, so
        // anything missed, lost or deleted by hand is back within the hour.
        try {
          // Staging has no events to look for: its channel only says one would have been made.
          if (env.ENVIRONMENT !== 'staging')
            await reconcileDiscordEvents(env, new Date(event.scheduledTime))
        } catch (error) {
          console.error('discord: event reconcile failed', error)
        }
        break

      case 'watch-renew':
        // Google `events.watch` channels have a ~7-day TTL and do not auto-renew,
        // so this opens one when there is none and replaces one before it
        // lapses. Daily against a weekly TTL and a two-day window, so a tick
        // that fails has two more before anything is missed.
        if (!noGoogle(env)) await renewWatchIfDue(env, Math.floor(event.scheduledTime / 1000))
        // The way-in log keeps 90 days (src/obs/funnel.ts). Daily is plenty.
        try {
          await pruneFunnel(env, Math.floor(event.scheduledTime / 1000))
        } catch (error) {
          console.error('funnel: prune failed', error)
        }
        try {
          await pruneViews(env, new Date(event.scheduledTime))
        } catch (error) {
          console.error('views: prune failed', error)
        }
        break

      case 'reconcile':
        // Full reconcile: the whole calendar through the same classifier the
        // pushes use, with no `syncToken`. `events.watch` is not completely
        // reliable, and a nightly pass is what makes an unreliable channel
        // merely slow. Never messages — a change it finds goes through the same
        // handlers, and those decide what is worth saying.
        if (!noGoogle(env)) await reconcile(env)
        break

      case 'backports':
        // Game-site campaigns brought onto Kith whose GM signed in while their
        // site was away (src/backport.ts). Hourly, apart from the other ticks.
        await sweepBackports(env, new Date(event.scheduledTime))
        break

      case 'feedback':
        // Suggest-or-report notes waiting to be filed as GitHub issues
        // (src/feedback.ts). A failed sweep files them next hour.
        // Without the token nothing is filed and notes lapse after a week:
        // say so every hour, so it shows in the error watch.
        if (!env.GITHUB_FEEDBACK_TOKEN) {
          console.error('feedback: GITHUB_FEEDBACK_TOKEN is not set; notes are not being filed')
        }
        try {
          const result = await sweepFeedback(env, event.scheduledTime)
          console.log(JSON.stringify({ evt: 'feedback-sweep', ...result }))
        } catch (error) {
          console.error('feedback: sweep failed', error)
        }
        break
    }
  }
}
