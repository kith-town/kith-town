import { env } from 'cloudflare:test'
import { asc, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { daysAfter } from '../src/campaigns/days.ts'
import { materialiseHorizon } from '../src/campaigns/materialise.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { dayOf } from '../src/console/agenda.ts'
import { SESSION_CANCELLED } from '../src/db/audit.ts'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { api, as } from './helpers.ts'
import { resetSettings } from './reset-settings.ts'
import { newSlot } from '../src/campaigns/new-slot.ts'
import { regularSessions } from '../src/campaigns/regular-move.ts'
import { addCampaign, addMember } from './rows.ts'

/** Skipping a range of dates: what is planned on them, and what the clock would have made there. */
const DAY = 86_400
/** Tomorrow at noon, and every week from then. */
const FIRST = (Math.floor(Date.now() / 1000 / DAY) + 1) * DAY + DAY / 2
const week = (n: number) => FIRST + (n - 1) * 7 * DAY
const day = (n: number) => dayOf(week(n), 'UTC')

const sessions = () =>
  db(env).select().from(schema.sessions).orderBy(asc(schema.sessions.startsAt)).all()
const falls = async (from: string, until: string, who = 'gm-1') =>
  api('GET', `/campaigns/umbra/skip?from=${from}&until=${until}`, await as(who))
const skip = async (from: string, until: string, who = 'gm-1') =>
  api('POST', '/campaigns/umbra/skip', await as(who), { from, until })
const names = async (res: Response, key: 'off' | 'sessions') =>
  ((await res.json()) as Record<string, { name: string; sessionId: string | null }[]>)[key]!.map(
    one => one.name
  )

beforeEach(async () => {
  globalThis.fetch = (async () => Response.json({ id: 'msg-1' })) as typeof fetch
  for (const table of [
    'audit_log',
    'publications',
    'attendance',
    'jobs',
    'sessions',
    'campaign_members',
    'campaigns',
    'sign_in_sessions',
    'sign_in_accounts',
    'users'
  ])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await resetSettings()
  await setSetting(env, SETTING_KEYS.horizonSessions, 2, FIRST_CIRCLE_ID)
  await addCampaign('umbra', {
    timezone: 'UTC',
    recurrenceAnchor: FIRST,
    intervalWeeks: 1,
    firstSessionNumber: 1
  })
  await addMember('umbra', 'gm-1', { role: 'gm' })
  await addMember('umbra', 'p-1')
  await materialiseHorizon(env, new Date())
})

describe('skipping dates', () => {
  it('names what falls on them first, and calls nothing off by asking', async () => {
    const res = await falls(day(2), day(4))
    expect(res.status).toBe(200)
    expect(((await res.json()) as { sessions: unknown }).sessions).toEqual([
      { sessionId: 'umbra-s2', name: 'Session 2', startsAt: week(2) },
      { sessionId: null, name: 'Session 3', startsAt: week(3) },
      { sessionId: null, name: 'Session 4', startsAt: week(4) }
    ])
    expect((await sessions()).map(one => one.state)).toEqual(['SCHEDULED', 'SCHEDULED'])
  })

  it('calls off the planned ones and those not made yet, with a line of history each', async () => {
    const res = await skip(day(2), day(4))
    expect(await names(res, 'off')).toEqual(['Session 2', 'Session 3', 'Session 4'])
    expect((await sessions()).map(one => [one.number, one.state])).toEqual([
      [1, 'SCHEDULED'],
      [2, 'CANCELLED'],
      [3, 'CANCELLED'],
      [4, 'CANCELLED']
    ])
    const lines = await db(env)
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, SESSION_CANCELLED))
      .all()
    expect(lines.map(line => line.targetId).sort()).toEqual(['umbra-s2', 'umbra-s3', 'umbra-s4'])
  })

  it('stays skipped when the clock comes round, which goes on after them', async () => {
    await skip(day(2), day(4))
    // Week by week, as far as the last of them.
    for (const n of [1, 2, 3, 4]) await materialiseHorizon(env, new Date((week(n) - DAY) * 1000))
    const on = (await sessions()).filter(one => one.state === 'SCHEDULED')
    expect(on.map(one => one.startsAt)).toEqual([week(1), week(5)])
  })

  it('far ahead, leaves the weeks before them to a new regular day', async () => {
    await skip(day(20), day(21))
    const settings = { recurrenceAnchor: week(1) - 2 * DAY + 7 * DAY, intervalWeeks: 1 }
    for (const moving of ['none', 'rest', 'all'] as const) {
      const slot = newSlot(await regularSessions(env, 'umbra', Math.floor(Date.now() / 1000)), {
        anchor: settings.recurrenceAnchor,
        intervalWeeks: 1,
        timezone: 'UTC',
        now: Math.floor(Date.now() / 1000),
        moving
      })
      expect(slot.first).toBeLessThan(week(5))
    }
  })

  it('does nothing the second time', async () => {
    await skip(day(2), day(4))
    expect(await names(await skip(day(2), day(4)), 'off')).toEqual([])
    expect(await sessions()).toHaveLength(4)
  })

  it('lets one of them go back on', async () => {
    await skip(day(2), day(4))
    const res = await api('POST', '/sessions/umbra-s3/restore', await as('gm-1'), {})
    expect(res.status).toBe(200)
    expect((await sessions()).find(one => one.id === 'umbra-s3')?.state).toBe('SCHEDULED')
  })

  it('makes no more than a campaign with a last session has left', async () => {
    await db(env).update(schema.campaigns).set({ maxSessions: 3 })
    expect(await names(await falls(day(1), day(9)), 'sessions')).toEqual([
      'Session 1',
      'Session 2',
      'Session 3'
    ])
  })

  it('refuses dates that are none, gone or too far, a player, and a campaign on a break', async () => {
    expect((await skip(day(4), day(2))).status).toBe(400)
    expect((await skip(daysAfter(day(1), -9), daysAfter(day(1), -5))).status).toBe(400)
    expect((await skip(day(1), daysAfter(day(1), 500))).status).toBe(400)
    expect((await skip('2027-02-30', '2027-03-02')).status).toBe(400)
    expect((await skip(day(1), day(2), 'p-1')).status).toBe(404)
    await db(env).update(schema.campaigns).set({ state: 'HIATUS' })
    expect((await skip(day(1), day(2))).status).toBe(409)
    expect((await falls(day(1), day(2))).status).toBe(409)
  })
})
