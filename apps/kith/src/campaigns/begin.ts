import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { transition, type TransitionResult } from './lifecycle.ts'
import { materialiseHorizon } from './materialise.ts'

/**
 * Nobody presses Start (Jrvs, 2026-12-24: "no more Start campaign, just Accepting
 * signups"). A campaign is getting ready (`FORMING`) for as long as it has only its
 * Session 0s, however many, and starts by itself with its first regular session: once it
 * has a regular time, or a session that counts as a number.
 */
const { campaigns, sessions } = schema
const due = and(
  eq(campaigns.state, 'FORMING'),
  sql`((${campaigns.recurrenceAnchor} IS NOT NULL AND ${campaigns.intervalWeeks} IS NOT NULL)
    OR EXISTS (SELECT 1 FROM ${sessions} WHERE ${sessions.campaignId} = ${campaigns.id}
      AND ${isNotNull(sessions.number)} AND ${sessions.state} <> 'CANCELLED'))`
)

/** Starts it if it has something regular to start with, and makes its sessions at once rather than on the hour. */
export async function beginIfRegular(
  env: Env,
  campaignId: string,
  actor: PersonId | null
): Promise<TransitionResult | undefined> {
  const ready = await db(env)
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(and(eq(campaigns.id, campaignId), due))
    .get()
  if (!ready) return undefined
  const begun = await transition(env, campaignId, 'RUNNING', actor)
  // It has started whatever happens here: the hourly clock makes them if this can't.
  await materialiseHorizon(env, new Date(), campaignId).catch((error: unknown) =>
    console.error('making the sessions of a campaign that started', campaignId, error)
  )
  return begun
}

/**
 * The same after something that is done already, a time saved or a session added: a failure
 * must not read as that having failed, and the hourly clock tries again (`beginRegular`).
 */
export const beginAfter = (env: Env, campaignId: string, actor: PersonId | null) =>
  beginIfRegular(env, campaignId, actor).catch((error: unknown) => {
    console.error('starting a campaign with a regular session', campaignId, error)
    return undefined
  })

/** Every one that should have started and hasn't, on the hourly clock. */
export async function beginRegular(env: Env): Promise<void> {
  const waiting = await db(env)
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(and(due, isNull(campaigns.offAt)))
    .all()
  for (const { id } of waiting) await beginAfter(env, id, null)
}
