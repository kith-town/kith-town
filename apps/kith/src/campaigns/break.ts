import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { dayOf } from '../console/agenda.ts'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { campaignZone, type ClockOf } from './clock.ts'
import { daysAfter, isDay } from './days.ts'
import { transition } from './lifecycle.ts'
import { wallClockOf } from './recurrence.ts'
import { newDateNotice } from './rest-notice.ts'

/** From this hour of its day, on its own clock: nobody is told in the night that their campaign is back. */
const MORNING = 8

/** Why a break can't end that day, or nothing. */
export async function backOnRefused(
  env: Env,
  campaign: ClockOf,
  backOn: string,
  now = new Date()
): Promise<string | undefined> {
  const today = dayOf(Math.floor(now.getTime() / 1000), await campaignZone(env, campaign))
  if (!isDay(backOn)) return 'That isn’t a date.'
  if (backOn <= today) return 'Pick a day after today for it to come back.'
  if (backOn > daysAfter(today, 365)) return 'That’s more than a year away.'
  return undefined
}

/** Another day for a break to end, or null for when its GM says. False when it isn't on one. */
export async function changeBackOn(
  env: Env,
  campaignId: string,
  backOn: string | null,
  actor: PersonId
): Promise<boolean> {
  const d = db(env)
  const { campaigns, auditLog } = schema
  const campaign = await d.select().from(campaigns).where(eq(campaigns.id, campaignId)).get()
  if (campaign?.state !== 'HIATUS') return false
  if (campaign.backOn === backOn) return true
  await d.batch([
    d
      .update(campaigns)
      .set({ backOn, updatedAt: sql`(unixepoch())` })
      .where(and(eq(campaigns.id, campaignId), eq(campaigns.state, 'HIATUS'))),
    d.insert(auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: actor,
      action: 'campaign.update',
      targetType: 'campaign',
      targetId: campaignId,
      detail: { before: { backOn: campaign.backOn }, after: { backOn } }
    }),
    ...(await newDateNotice(env, campaign))
  ])
  return true
}

/** The hourly tick: each campaign whose break ends today, or should have, is back on. */
export async function endBreaks(env: Env, now: Date): Promise<string[]> {
  const { campaigns } = schema
  const resting = await db(env)
    .select({
      id: campaigns.id,
      backOn: campaigns.backOn,
      timezone: campaigns.timezone,
      circleId: campaigns.circleId
    })
    .from(campaigns)
    .where(and(eq(campaigns.state, 'HIATUS'), isNotNull(campaigns.backOn), isNull(campaigns.offAt)))
    .all()
  const back: string[] = []
  const at = Math.floor(now.getTime() / 1000)
  for (const campaign of resting) {
    // One that can't come back must not keep the others on their break.
    try {
      const zone = await campaignZone(env, campaign)
      const today = dayOf(at, zone)
      const { backOn } = campaign
      if (backOn === null || today < backOn) continue
      if (today === backOn && wallClockOf(at, zone).hour < MORNING) continue
      await transition(env, campaign.id, 'RUNNING')
      back.push(campaign.id)
    } catch (error) {
      console.error('ending a break', campaign.id, error)
    }
  }
  return back
}
