import type { PersonId } from '../people.ts'
import { lt } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db } from '../db/index.ts'
import * as retired from '../db/retired-tables.ts'

/** Every step on the way in, as one JSON line, so Workers Logs can be searched for `"funnel"`. */
export type Step =
  | 'signin.start'
  | 'signin.cancelled'
  | 'signin.failed'
  | 'signin.done'
  | 'signup.asked'
  | 'signup.made'
  | 'door.let-in'
  | 'door.asked'
  | 'door.invite-revoke-failed'
  | 'door.joined'
  | 'role.given'
  | 'role.failed'

export function track(
  step: Step,
  {
    userId = null,
    target = null,
    detail = null
  }: { userId?: PersonId | null; target?: string | null; detail?: string | null } = {}
): void {
  console.log(JSON.stringify({ funnel: step, userId, target, detail }))
}

export function campaignTarget(id: string): string {
  return `campaign:${id}`
}
/** A `door.` event's circle, whose server it is about: invited there, not able to be, arrived. */
export function circleTarget(id: string): string {
  return `circle:${id}`
}

const KEEP_SECONDS = 90 * 86_400

/**
 * Nothing writes `funnel_events` or `page_views` since the Sign-ups tab went. What they
 * hold goes after 90 days, by the clock (Jrvs, Dec 27 2026); then both can be dropped.
 */
export async function pruneFunnel(env: Env, now = Math.floor(Date.now() / 1000)): Promise<void> {
  const before = now - KEEP_SECONDS
  const d = db(env)
  await d.batch([
    d.delete(retired.funnelEvents).where(lt(retired.funnelEvents.at, before)),
    d
      .delete(retired.pageViews)
      .where(lt(retired.pageViews.day, new Date(before * 1000).toISOString().slice(0, 10)))
  ])
}
