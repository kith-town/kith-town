import { sendCopies } from '../campaign-copy.ts'
import { tellRenames } from '../site-changed.ts'
import { tellSites } from '../site-shown.ts'
import { tellStops } from '../hub/stop-now.ts'
import { settleCampaigns } from '../privacy/switch-off.ts'
import type { Env } from '../env.ts'
import { drainJobs } from '../jobs/drain.ts'
import { endBreaks } from '../campaigns/break.ts'
import { beginRegular } from '../campaigns/begin.ts'
import { materialiseHorizon } from '../campaigns/materialise.ts'
import { reconcileDiscordEvents } from '../discord/reconcile.ts'
import { sweepBackports } from '../backport.ts'
import { sweepFeedback } from '../feedback.ts'
import { tellMissingCopy } from '../obs/copies-alert.ts'

/**
 * The clock. One cron expression, every minute, and the logical schedules
 * derived from the time it fired — because Workers Free caps an *account* at
 * five cron triggers and this account has other Workers holding most of them.
 * Dispatching by time costs nothing: the minute tick runs anyway.
 */
import { pruneFunnel } from '../obs/funnel.ts'

export type Tick = 'drain' | 'horizon' | 'prune' | 'backports' | 'feedback' | 'copies'

/** Which schedules fire for a minute, in the order they should run. UTC. */
export function ticksDueAt(when: Date): Tick[] {
  const minute = when.getUTCMinutes()
  const hour = when.getUTCHours()
  const ticks: Tick[] = ['drain']
  if (minute === 0) ticks.push('horizon')
  if (hour === 4 && minute === 0) ticks.push('prune')
  if (minute === 45) ticks.push('backports')
  if (minute === 23) ticks.push('feedback')
  // Hours after the nightly copy is due (.github/workflows/copy-databases.yml), which GitHub can start late.
  // Asked again every hour, so Discord being down for one doesn't hide it; it is said once a day.
  if (hour >= 14 && minute === 7) ticks.push('copies')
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
        // And any whose break ends today, so its sessions are made below.
        try {
          await endBreaks(env, new Date(event.scheduledTime))
        } catch (error) {
          console.error('break: campaigns not brought back', error)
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

      case 'prune':
        // The way-in log keeps 90 days (src/obs/funnel.ts). Daily is plenty.
        try {
          await pruneFunnel(env, Math.floor(event.scheduledTime / 1000))
        } catch (error) {
          console.error('funnel: prune failed', error)
        }
        break

      case 'backports':
        // Game-site campaigns brought onto Kith whose GM signed in while their
        // site was away (src/backport.ts). Hourly, apart from the other ticks.
        await sweepBackports(env, new Date(event.scheduledTime))
        break

      case 'feedback':
        // Suggest-or-report notes waiting to be emailed
        // (src/feedback.ts). A failed sweep sends them next hour.
        // Without the binding nothing is sent and notes lapse after a week:
        // say so every hour, so it shows in the error watch.
        if (!env.EMAIL) {
          console.error('feedback: the EMAIL binding is missing; notes are not being sent')
        }
        try {
          const result = await sweepFeedback(env, event.scheduledTime)
          console.log(JSON.stringify({ evt: 'feedback-sweep', ...result }))
        } catch (error) {
          console.error('feedback: sweep failed', error)
        }
        break

      case 'copies':
        try {
          await tellMissingCopy(env, new Date(event.scheduledTime))
        } catch (error) {
          console.error('copies: not checked', error)
        }
        break
    }
  }
}
