import { signedIn } from './sign-in.ts'
import { env } from 'cloudflare:test'
import { asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Env } from '../src/env.ts'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { SESSION_COOKIE } from '../src/console/cookies.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { claimedElsewhere } from '../src/circles/discord-ids.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { instantOf, occurrencesFrom, wallClockOf } from '../src/campaigns/recurrence.ts'
import { beginRegular } from '../src/campaigns/begin.ts'
import { materialiseHorizon } from '../src/campaigns/materialise.ts'
import { campaignPage } from '../src/console/campaign.ts'
import { addSession } from '../src/sessions/add.ts'
import { moveSession } from '../src/polls/move.ts'
import { updateCampaign } from '../src/campaigns/write.ts'
import { scheduledEventBody } from '../src/discord/events.ts'
import { loadProjectionTarget, sessionTitle } from '../src/projection/target.ts'
import { resetSettings } from './reset-settings.ts'
import { bothIds } from './rows.ts'

/**
 * A session added by hand: a Session 0 beside a table's regular evenings, or
 * the next one of a table that has no regular slot at all.
 */
const app = createApp()
const HOUR = 3600
const DAY = 24 * HOUR
const NOW = new Date('2026-09-14T12:00:00Z')
const now = NOW.getTime() / 1000

function testEnv() {
  return {
    ...env,
    CONSOLE_SESSION_SECRET: 'a-secret',
    DISCORD_APPLICATION_ID: 'app-1',
    DISCORD_CLIENT_SECRET: 'shh',
    DISCORD_BOT_TOKEN: 'bot-token'
  } as Env
}

async function post(userId: string, body: unknown, id = 'umbra') {
  return app.fetch(
    new Request(`https://kith.test/api/v1/campaigns/${id}/sessions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: `${SESSION_COOKIE}=${await signedIn(testEnv(), userId, new Date())}`
      },
      body: JSON.stringify(body)
    }),
    testEnv()
  )
}

const table = {
  id: 'umbra',
  name: 'Age of Umbra',
  kind: 'run',
  circleId: FIRST_CIRCLE_ID,
  state: 'RUNNING'
} as const
/** Weekly, from ten days after `NOW`. */
const weekly = { recurrenceAnchor: now + 10 * DAY, intervalWeeks: 1 }

async function make(over: Partial<typeof schema.campaigns.$inferInsert> = {}) {
  await db(env)
    .insert(schema.campaigns)
    .values({ ...table, ...over })
  await db(env)
    .insert(schema.campaignMembers)
    .values([
      { campaignId: 'umbra', userId: 'gm-1', role: 'gm' },
      { campaignId: 'umbra', userId: 'p-1', role: 'player' }
    ])
}

const campaign = async () =>
  (await db(env).select().from(schema.campaigns).where(eq(schema.campaigns.id, 'umbra')).get())!
const add = async (input: Parameters<typeof addSession>[2]) =>
  addSession(env, await campaign(), input, 'gm-1', NOW)
const sessions = () =>
  db(env).select().from(schema.sessions).orderBy(asc(schema.sessions.startsAt)).all()

afterEach(() => {
  vi.useRealTimers()
})

beforeEach(async () => {
  for (const name of [
    'jobs',
    'attendance',
    'sessions',
    'audit_log',
    'campaign_members',
    'campaigns',
    'games',
    'settings',
    'circle_settings',
    'sign_in_sessions',
    'sign_in_accounts',
    'users'
  ]) {
    await env.DB.prepare(`DELETE FROM ${name}`).run()
  }
  await resetSettings()
  await setSetting(env, SETTING_KEYS.timezone, 'Europe/London', FIRST_CIRCLE_ID)
  await setSetting(env, SETTING_KEYS.horizonSessions, 3, FIRST_CIRCLE_ID)
  for (const id of ['gm-1', 'p-1', 'x-1']) {
    await db(env)
      .insert(schema.users)
      .values({ ...bothIds(id), username: `u${id}`, feedToken: `t${id}` })
  }
})

describe('a Session 0 beside regular sessions', () => {
  it('goes by its name, takes no number, and leaves the regular ones alone', async () => {
    await make({ ...weekly, maxSessions: 3 })
    const added = await add({ startsAt: now + 3 * DAY, title: ' Session  0 ', location: 'Mine' })
    expect(added.ok).toBe(true)
    await materialiseHorizon(env, NOW)

    const rows = await sessions()
    expect(rows.map(r => [r.number, r.title])).toEqual([
      [null, 'Session 0'],
      // All three of its maximum: Session 0 used up none of them.
      [1, null],
      [2, null],
      [3, null]
    ])
    expect(rows[0]).toMatchObject({ location: 'Mine', endsAt: now + 3 * DAY + 4 * HOUR })
    const target = (await loadProjectionTarget(env, rows[0]!.id))!
    expect(sessionTitle(target)).toBe('Age of Umbra — Session 0')
  })

  it('has to be named, since the slot numbers its own', async () => {
    await make(weekly)
    expect(await add({ startsAt: now + DAY })).toEqual({ ok: false, why: 'needs-name' })
  })

  it('is the evening when it is added in a regular slot, called off or moved', async () => {
    await make(weekly)
    const slot = weekly.recurrenceAnchor + 7 * DAY
    const added = await add({ startsAt: slot, title: 'Halloween' })
    if (!added.ok) throw new Error(added.why)
    const names = async () => (await sessions()).map(r => r.title ?? r.number)
    await materialiseHorizon(env, NOW)
    expect(await names()).toEqual([1, 'Halloween', 3])
    const at = slot + DAY
    await moveSession(env, added.sessionId, { startsAt: at, endsAt: at + HOUR }).catch(() => {})
    await materialiseHorizon(env, NOW)
    expect(await names()).toEqual([1, 'Halloween', 3])
    await db(env)
      .update(schema.sessions)
      .set({ state: 'CANCELLED' })
      .where(eq(schema.sessions.id, added.sessionId))
    await materialiseHorizon(env, NOW)
    expect(await names()).toEqual([1, 'Halloween', 3])
    // The evening is free again, and its id isn't: another may still be added.
    expect((await add({ startsAt: slot, title: 'Halloween, again' })).ok).toBe(true)
  })

  it('arms the reminder, the calendars and the register, and says who added it', async () => {
    await make({ dayOfHour: 10 })
    const startsAt = Date.parse('2026-09-18T18:00:00Z') / 1000
    const added = await add({ startsAt, title: 'Session 0', durationMinutes: 90 })
    if (!added.ok) throw new Error(added.why)
    const jobs = await db(env).select().from(schema.jobs).all()
    const at = Object.fromEntries(jobs.map(j => [j.id, j.runAt]))
    expect(at).toEqual({
      [`session.project:${added.sessionId}`]: now,
      // The table's own hour, 10:00 in London.
      [`session.day-of:${added.sessionId}`]: Date.parse('2026-09-18T09:00:00Z') / 1000,
      [`attendance.assume:${added.sessionId}`]: startsAt + 90 * 60
    })
    const log = await db(env).select().from(schema.auditLog).all()
    expect(log).toMatchObject([
      { action: 'session.add', actorUserId: 'gm-1', targetId: added.sessionId }
    ])
  })
})

describe('a campaign with no regular slot', () => {
  it('numbers each unnamed session after the last still standing', async () => {
    await make({ firstSessionNumber: 4 })
    await add({ startsAt: now + DAY, title: 'Session 0' })
    await add({ startsAt: now + 2 * DAY })
    const second = await add({ startsAt: now + 9 * DAY })
    if (!second.ok) throw new Error(second.why)
    expect((await sessions()).map(r => r.number)).toEqual([null, 4, 5])
    await db(env)
      .update(schema.sessions)
      .set({ state: 'CANCELLED' })
      .where(eq(schema.sessions.id, second.sessionId))
    // Called off, so its number and its time are both free again.
    expect((await add({ startsAt: now + 9 * DAY })).ok).toBe(true)
    expect((await sessions()).at(-1)!.number).toBe(5)
  })

  /** `updateCampaign` reads the real clock, so these count from today. */
  const today = Math.floor(Date.now() / 1000 / DAY) * DAY + 20 * HOUR
  const addAt = async (startsAt: number) => addSession(env, await campaign(), { startsAt }, 'gm-1')
  const numbers = async () => (await sessions()).map(r => r.number)
  // UTC, so no week the clocks change in can move a slot off a session's time.
  const inUtc = () => setSetting(env, SETTING_KEYS.timezone, 'UTC', FIRST_CIRCLE_ID)

  it.each([
    ['a week after its last', today + 9 * DAY, [1, 2, 3, 4, 5]],
    ['on its last', today + 2 * DAY, [1, 2, 3, 4]],
    ['between them and past', today - 5 * DAY, [1, 2, 3, 4]],
    // Its first evening to come at no session's time is 101 weeks on from there.
    ['long ago', today - 698 * DAY, [1, 2, 102, 103]]
  ])('hands its numbers on to a slot that counts from %s', async (_, anchor, expected) => {
    await inUtc()
    await make()
    await addAt(today + DAY)
    await addAt(today + 2 * DAY)
    await updateCampaign(env, 'umbra', { recurrenceAnchor: anchor, intervalWeeks: 1 }, 'gm-1')
    await materialiseHorizon(env, new Date())
    expect(await numbers()).toEqual(expected)
  })

  it('never repeats a number, with a session far out or an anchor a date poll left', async () => {
    await inUtc()
    await make({ recurrenceAnchor: today + 7 * DAY })
    await addAt(today + DAY)
    await addAt(today + 22 * DAY)
    await updateCampaign(env, 'umbra', { intervalWeeks: 1 }, 'gm-1')
    await materialiseHorizon(env, new Date())
    expect(await numbers()).toEqual([1, 3, 4, 5, 2])
  })

  it('makes every evening once when a slot is cleared and set again', async () => {
    await inUtc()
    const slot = { recurrenceAnchor: today + DAY, intervalWeeks: 1 }
    const none = { recurrenceAnchor: null, intervalWeeks: null }
    await make(slot)
    await materialiseHorizon(env, new Date())
    // In the fifth evening, so it holds that number though it doesn't show it.
    await addSession(
      env,
      await campaign(),
      { startsAt: today + 29 * DAY, title: 'Halloween' },
      'gm-1'
    )
    await updateCampaign(env, 'umbra', none, 'gm-1')
    await addAt(today + 3 * DAY)
    await updateCampaign(env, 'umbra', slot, 'gm-1')
    await setSetting(env, SETTING_KEYS.horizonSessions, 7, FIRST_CIRCLE_ID)
    await materialiseHorizon(env, new Date())
    const days = (await sessions()).map(r => (r.startsAt - today) / DAY)
    expect(days).toEqual([1, 3, 8, 15, 22, 29, 36, 43])
    const got = (await numbers()).filter(n => n !== null)
    expect(new Set(got).size).toBe(got.length)

    // On another weekday: it starts after the last one made, and no week has both days.
    await updateCampaign(env, 'umbra', none, 'gm-1')
    await updateCampaign(env, 'umbra', { ...slot, recurrenceAnchor: today + 2 * DAY }, 'gm-1')
    await materialiseHorizon(env, new Date())
    const later = (await sessions()).map(r => (r.startsAt - today) / DAY)
    expect(later.filter(d => d > 43)).toEqual([51, 58, 65, 72, 79, 86, 93])
  })

  it('leaves an evening empty when its hand-added session moves off it', async () => {
    await inUtc()
    await make()
    await addAt(today + DAY)
    await addAt(today + 2 * DAY)
    await updateCampaign(
      env,
      'umbra',
      { recurrenceAnchor: today + 2 * DAY, intervalWeeks: 1 },
      'gm-1'
    )
    const second = (await sessions())[1]!
    const at = today + 3 * DAY
    // The move is made before its notice, which this test's Discord can't take.
    await moveSession(env, second.id, { startsAt: at, endsAt: at + HOUR }).catch(() => {})
    await materialiseHorizon(env, new Date())
    const days = (await sessions()).map(r => [(r.startsAt - today) / DAY, r.number])
    expect(days).toEqual([
      [1, 1],
      [3, 2],
      [9, 3],
      [16, 4]
    ])
  })

  it('gives back an evening a session only passed through', async () => {
    await inUtc()
    await make()
    await addAt(today + DAY)
    const [first] = await sessions()
    for (const day of [2, 3]) {
      const at = today + day * DAY
      await moveSession(env, first!.id, { startsAt: at, endsAt: at + HOUR }).catch(() => {})
    }
    await updateCampaign(
      env,
      'umbra',
      { recurrenceAnchor: today + 2 * DAY, intervalWeeks: 1 },
      'gm-1'
    )
    await materialiseHorizon(env, new Date())
    const days = (await sessions()).map(r => [(r.startsAt - today) / DAY, r.number])
    expect(days.slice(0, 2)).toEqual([
      [2, 2],
      [3, 1]
    ])
  })

  it('carries the numbers on past an evening a session was moved off', async () => {
    await inUtc()
    await make()
    await addAt(today + DAY)
    await addAt(today + 2 * DAY)
    const at = today + 3 * DAY
    const second = (await sessions())[1]!
    await moveSession(env, second.id, { startsAt: at, endsAt: at + HOUR }).catch(() => {})
    await updateCampaign(
      env,
      'umbra',
      { recurrenceAnchor: today + 2 * DAY, intervalWeeks: 1 },
      'gm-1'
    )
    await materialiseHorizon(env, new Date())
    const days = (await sessions()).map(r => [(r.startsAt - today) / DAY, r.number])
    expect(days.slice(0, 3)).toEqual([
      [1, 1],
      [3, 2],
      [9, 3]
    ])
  })

  it('still makes an evening whose number a special took before the slot changed', async () => {
    await inUtc()
    await make(weekly)
    // The third evening of a weekly slot, so the third of a fortnightly one is another day.
    await add({ startsAt: weekly.recurrenceAnchor + 14 * DAY, title: 'Halloween' })
    await updateCampaign(env, 'umbra', { intervalWeeks: 2 }, 'gm-1')
    await materialiseHorizon(env, NOW)
    await materialiseHorizon(env, NOW)
    const days = (await sessions()).map(r => [
      (r.startsAt - weekly.recurrenceAnchor) / DAY,
      r.number
    ])
    expect(days).toContainEqual([28, 3])
    expect(days.filter(([, n]) => n === 3)).toHaveLength(1)
  })

  it('keeps one session a night when the slot changes its time', async () => {
    await inUtc()
    await make(weekly)
    const third = weekly.recurrenceAnchor + 14 * DAY
    await add({ startsAt: third, title: 'Halloween' })
    // Another in the morning of the second is its own session.
    await add({ startsAt: third - 7 * DAY - 9 * HOUR, title: 'Brunch' })
    const later = weekly.recurrenceAnchor + HOUR / 2
    await updateCampaign(env, 'umbra', { recurrenceAnchor: later }, 'gm-1')
    await materialiseHorizon(env, NOW)
    const names = (await sessions()).map(r => r.title ?? r.number)
    expect(names).toEqual([1, 'Brunch', 2, 'Halloween'])
  })

  it('keeps one session a night when a slot set over hand-added ones changes its time', async () => {
    await inUtc()
    await make()
    await addAt(today + DAY)
    await addAt(today + 2 * DAY)
    const slot = { recurrenceAnchor: today + 2 * DAY, intervalWeeks: 1 }
    await updateCampaign(env, 'umbra', slot, 'gm-1')
    const later = slot.recurrenceAnchor + HOUR / 2
    await updateCampaign(env, 'umbra', { recurrenceAnchor: later }, 'gm-1')
    await materialiseHorizon(env, new Date())
    expect((await sessions()).map(r => r.number).slice(0, 4)).toEqual([1, 2, 3, 4])
  })

  it('makes the regular evening beside a special that ends before it, or was called off', async () => {
    await inUtc()
    await make(weekly)
    const [second, third] = [7, 14].map(days => weekly.recurrenceAnchor + days * DAY)
    await add({ startsAt: second! - 5 * HOUR, durationMinutes: 120, title: 'Brunch' })
    const wrong = await add({ startsAt: third! - HOUR, title: 'Mistake' })
    if (!wrong.ok) throw new Error(wrong.why)
    await db(env)
      .update(schema.sessions)
      .set({ state: 'CANCELLED' })
      .where(eq(schema.sessions.id, wrong.sessionId))
    await materialiseHorizon(env, NOW)
    const names = (await sessions()).map(r => r.title ?? r.number)
    expect(names).toEqual([1, 'Brunch', 2, 'Mistake', 3])
  })

  it('goes by the time a special runs, whichever of the two starts first', async () => {
    await inUtc()
    await make(weekly)
    const [second, third] = [7, 14].map(days => weekly.recurrenceAnchor + days * DAY)
    // An hour in the middle of the second evening; twelve that begin long after the third.
    await add({ startsAt: second! + 2 * HOUR, durationMinutes: 60, title: 'Interlude' })
    await add({ startsAt: third! + 9 * HOUR, durationMinutes: 720, title: 'Marathon' })
    await materialiseHorizon(env, NOW)
    const names = (await sessions()).map(r => r.title ?? r.number)
    expect(names).toEqual([1, 'Interlude', 3, 'Marathon'])
  })

  it('never makes a number twice when the slot moves to another day', async () => {
    await inUtc()
    await make()
    await addAt(today + DAY)
    await addAt(today + 2 * DAY)
    const slot = { recurrenceAnchor: today + 2 * DAY, intervalWeeks: 1 }
    await updateCampaign(env, 'umbra', slot, 'gm-1')
    await updateCampaign(env, 'umbra', { recurrenceAnchor: today + 3 * DAY }, 'gm-1')
    await materialiseHorizon(env, new Date())
    const numbers = (await sessions()).map(r => r.number)
    expect(new Set(numbers).size).toBe(numbers.length)
    expect(numbers.slice(0, 3)).toEqual([1, 2, 3])
  })

  it('keeps an evening off when its special took the second id and was called off', async () => {
    await inUtc()
    await make(weekly)
    await add({ startsAt: weekly.recurrenceAnchor + 14 * DAY, title: 'Halloween' })
    await updateCampaign(env, 'umbra', { intervalWeeks: 2 }, 'gm-1')
    const third = weekly.recurrenceAnchor + 28 * DAY
    const added = await add({ startsAt: third, title: 'Finale' })
    if (!added.ok) throw new Error(added.why)
    await db(env)
      .update(schema.sessions)
      .set({ state: 'CANCELLED' })
      .where(eq(schema.sessions.id, added.sessionId))
    await materialiseHorizon(env, NOW)
    expect((await sessions()).filter(r => r.startsAt === third)).toHaveLength(1)
    // Both ids are had now, and the third evening on another day is still owed.
    const moved = weekly.recurrenceAnchor + 2 * DAY
    await updateCampaign(env, 'umbra', { recurrenceAnchor: moved }, 'gm-1')
    await materialiseHorizon(env, NOW)
    const owed = (await sessions()).find(r => r.number === 3)
    expect(owed?.startsAt).toBe(moved + 28 * DAY)
  })

  it('gives an evening back when the special over it moves away', async () => {
    await inUtc()
    await make(weekly)
    const second = weekly.recurrenceAnchor + 7 * DAY
    const added = await add({ startsAt: second - HOUR, title: 'Marathon' })
    if (!added.ok) throw new Error(added.why)
    const at = second + 2 * DAY
    await moveSession(env, added.sessionId, { startsAt: at, endsAt: at + HOUR }).catch(() => {})
    await materialiseHorizon(env, NOW)
    const names = (await sessions()).map(r => r.title ?? r.number)
    expect(names).toEqual([1, 2, 'Marathon', 3])
  })

  it('carries on from the last number, not from a special added far ahead', async () => {
    await inUtc()
    await make()
    const slot = { recurrenceAnchor: today + DAY, intervalWeeks: 1 }
    await updateCampaign(env, 'umbra', slot, 'gm-1')
    await materialiseHorizon(env, new Date())
    const made = (await sessions()).length
    const far = { startsAt: today + 29 * 7 * DAY + DAY, title: 'Halloween' }
    expect((await addSession(env, await campaign(), far, 'gm-1')).ok).toBe(true)
    await updateCampaign(env, 'umbra', { recurrenceAnchor: null, intervalWeeks: null }, 'gm-1')
    await updateCampaign(env, 'umbra', slot, 'gm-1')
    const row = await db(env).select().from(schema.campaigns).get()
    expect(row!.firstSessionNumber).toBe(1)
    expect(made).toBeGreaterThan(1)
  })

  it('makes the first evening after all when the special on it is called off', async () => {
    await inUtc()
    await make()
    await addAt(today + DAY)
    const special = { startsAt: today + 4 * DAY, title: 'Finale' }
    const added = await addSession(env, await campaign(), special, 'gm-1')
    if (!added.ok) throw new Error(added.why)
    const slot = { recurrenceAnchor: special.startsAt, intervalWeeks: 1 }
    await updateCampaign(env, 'umbra', slot, 'gm-1')
    await db(env)
      .update(schema.sessions)
      .set({ state: 'CANCELLED' })
      .where(eq(schema.sessions.id, added.sessionId))
    await materialiseHorizon(env, new Date())
    const standing = (await sessions()).filter(r => r.state !== 'CANCELLED')
    expect(standing.slice(0, 3).map(r => r.number)).toEqual([1, 2, 3])
    expect(standing[1]!.startsAt).toBe(special.startsAt)
  })

  it('counts a session called off and added again once toward its maximum', async () => {
    await inUtc()
    await make({ maxSessions: 3 })
    await addAt(today + DAY)
    await db(env).update(schema.sessions).set({ state: 'CANCELLED' })
    await addAt(today + DAY)
    await updateCampaign(
      env,
      'umbra',
      { recurrenceAnchor: today + 8 * DAY, intervalWeeks: 1 },
      'gm-1'
    )
    await materialiseHorizon(env, new Date())
    expect(await numbers()).toEqual([1, 1, 2, 3])
  })

  it('makes a capped campaign all it is owed, past a special in one of its evenings', async () => {
    await make({ ...weekly, maxSessions: 3 })
    await setSetting(env, SETTING_KEYS.horizonSessions, 6, FIRST_CIRCLE_ID)
    await add({ startsAt: weekly.recurrenceAnchor + 7 * DAY, title: 'Halloween' })
    await materialiseHorizon(env, NOW)
    await materialiseHorizon(env, NOW)
    expect(await numbers()).toEqual([1, null, 3, 4])
  })

  it('still plans with more sessions than one D1 statement can name', async () => {
    await make()
    for (let n = 1; n <= 101; n++) await add({ startsAt: now + n * DAY })
    expect((await campaignPage(env, 'umbra', NOW))!.upcoming).toHaveLength(101)
  })

  it('keeps the reminders of a whole season', async () => {
    await make()
    for (let n = 1; n <= 16; n++) await add({ startsAt: now + n * DAY })
    await env.DB.prepare("DELETE FROM jobs WHERE kind = 'session.day-of'").run()
    await materialiseHorizon(env, NOW)
    const jobs = await db(env).select().from(schema.jobs).all()
    expect(jobs.filter(j => j.kind === 'session.day-of')).toHaveLength(16)
  })

  it('makes one session of two adds at once', async () => {
    await make()
    const both = await Promise.all([add({ startsAt: now + DAY }), add({ startsAt: now + DAY })])
    expect(both.map(b => b.ok).sort()).toEqual([false, true])
    expect(await sessions()).toHaveLength(1)
    expect(await db(env).select().from(schema.jobs).all()).toHaveLength(3)
  })

  it('keeps its reminders on the hourly tick, as a campaign with a slot does', async () => {
    await make()
    const added = await add({ startsAt: now + 5 * DAY })
    if (!added.ok) throw new Error(added.why)
    const id = `session.day-of:${added.sessionId}`
    await db(env).delete(schema.jobs).where(eq(schema.jobs.id, id))
    expect(await materialiseHorizon(env, NOW)).toEqual([])
    expect(
      await db(env).select().from(schema.jobs).where(eq(schema.jobs.id, id)).get()
    ).toBeDefined()
  })
})

describe('what it refuses', () => {
  it('a time gone by, one over a year off, and one the campaign already has', async () => {
    await make()
    expect(await add({ startsAt: now - 1 })).toEqual({ ok: false, why: 'past' })
    expect(await add({ startsAt: now + 400 * DAY })).toEqual({ ok: false, why: 'too-far' })
    await add({ startsAt: now + DAY })
    expect(await add({ startsAt: now + DAY })).toEqual({ ok: false, why: 'taken' })
  })

  it('a paused table', async () => {
    await make({ state: 'HIATUS' })
    expect(await add({ startsAt: now + DAY })).toEqual({ ok: false, why: 'not-running' })
  })

  it('keeps a Discord event name inside its hundred characters', async () => {
    await make({ name: 'A'.repeat(90) })
    const added = await add({ startsAt: now + DAY, title: 'The Longest Night of the Year' })
    if (!added.ok) throw new Error(added.why)
    const body = scheduledEventBody((await loadProjectionTarget(env, added.sessionId))!)
    expect(String(body.name)).toHaveLength(100)
  })
})

describe('POST /campaigns/{id}/sessions', () => {
  const soon = () => Math.floor(Date.now() / 1000) + 3 * DAY

  it("is its GM's: a player and a stranger find no such campaign", async () => {
    await make()
    for (const who of ['p-1', 'x-1'])
      expect((await post(who, { startsAt: soon() })).status).toBe(404)
    expect(await sessions()).toEqual([])
    const made = await post('gm-1', { startsAt: soon(), title: 'Session 0' })
    expect(made.status).toBe(201)
    expect((await sessions()).map(r => r.id)).toEqual([((await made.json()) as { id: string }).id])
  })

  it('says why in words', async () => {
    await make({ state: 'HIATUS' })
    const res = await post('gm-1', { startsAt: soon() })
    expect(res.status).toBe(409)
    expect(await res.text()).toContain('paused')
  })
})

describe('a campaign with only its Session 0s so far', () => {
  const at = (days: number) => Math.floor(Date.now() / 1000) + days * DAY
  const state = async () =>
    (await db(env).select().from(schema.campaigns).where(eq(schema.campaigns.id, 'umbra')).get())
      ?.state

  it('has as many as it needs, and starts with its first numbered session', async () => {
    await make({ state: 'FORMING' })
    await post('gm-1', { startsAt: at(3), title: 'Session 0' })
    await post('gm-1', { startsAt: at(10), title: 'Session 0, part 2' })
    expect(await state()).toBe('FORMING')
    expect((await post('gm-1', { startsAt: at(17) })).status).toBe(201)
    expect(await state()).toBe('RUNNING')
    expect((await sessions()).map(r => [r.number, r.title])).toEqual([
      [null, 'Session 0'],
      [null, 'Session 0, part 2'],
      [1, null]
    ])
  })

  it('is started on the hour where it could not be at the time, and no other is', async () => {
    await make({ state: 'FORMING' })
    await post('gm-1', { startsAt: at(3), title: 'Session 0' })
    await beginRegular(env)
    expect(await state()).toBe('FORMING')
    await db(env)
      .update(schema.campaigns)
      .set({ recurrenceAnchor: at(7), intervalWeeks: 2 })
      .where(eq(schema.campaigns.id, 'umbra'))
    await beginRegular(env)
    expect(await state()).toBe('RUNNING')
  })
})

describe('closing time', () => {
  it('is the campaign’s own once it is set, for a regular session and an added one', async () => {
    await make({ ...weekly, durationMinutes: 150 })
    await add({ startsAt: now + 3 * DAY, title: 'Session 0' })
    await materialiseHorizon(env, NOW)
    expect((await sessions()).map(r => r.endsAt - r.startsAt)).toEqual([9000, 9000, 9000, 9000])
  })

  it('changed, moves the regular sessions still to come that kept the old one', async () => {
    const soon = Math.floor(Date.now() / 1000) + 5 * DAY
    await make({ recurrenceAnchor: soon, intervalWeeks: 1 })
    await materialiseHorizon(env, new Date())
    const [first] = await sessions()
    // A place typed in the calendar isn't hours of its own.
    const [, second] = await sessions()
    await moveSession(env, second!.id, {
      startsAt: second!.startsAt,
      endsAt: second!.endsAt,
      location: 'Mine'
    })
    // One somebody gave its own hours stays as it is.
    await moveSession(env, first!.id, {
      startsAt: first!.startsAt,
      endsAt: first!.startsAt + HOUR
    })
    await env.DB.prepare("UPDATE jobs SET state = 'done'").run()

    await updateCampaign(env, 'umbra', { durationMinutes: 180 }, 'gm-1')

    const rows = await sessions()
    expect(rows.map(r => (r.endsAt - r.startsAt) / HOUR)).toEqual([1, 3, 3])
    expect(rows.map(r => r.icsSequence)).toEqual([1, 2, 1])
    const jobs = await db(env).select().from(schema.jobs).all()
    const pending = jobs.filter(j => j.state === 'pending')
    expect(pending.map(j => j.id).sort()).toEqual(
      rows
        .slice(1)
        .flatMap(r => [`attendance.assume:${r.id}`, `session.project:${r.id}`])
        .sort()
    )
    expect(pending.find(j => j.id === `attendance.assume:${rows[1]!.id}`)!.runAt).toBe(
      rows[1]!.endsAt
    )
  })

  it('changed, reaches one that is called off, which may be put back on', async () => {
    const soon = Math.floor(Date.now() / 1000) + 5 * DAY
    await make({ recurrenceAnchor: soon, intervalWeeks: 1, durationMinutes: 240 })
    await materialiseHorizon(env, new Date())
    const [first] = await sessions()
    await db(env)
      .update(schema.sessions)
      .set({ state: 'CANCELLED' })
      .where(eq(schema.sessions.id, first!.id))
    await env.DB.prepare("UPDATE jobs SET state = 'done'").run()

    await updateCampaign(env, 'umbra', { durationMinutes: 180 }, 'gm-1')

    expect((await sessions()).map(r => (r.endsAt - r.startsAt) / HOUR)).toEqual([3, 3, 3])
    // Nothing goes back on a calendar while it is off.
    const jobs = await db(env).select().from(schema.jobs).all()
    expect(jobs.some(j => j.state === 'pending' && j.id.endsWith(first!.id))).toBe(false)
  })
})

describe('a closing time and the sessions already made', () => {
  const hours = async () => (await sessions()).map(r => (r.endsAt - r.startsAt) / HOUR)
  const soon = () => Math.floor(Date.now() / 1000) + 5 * DAY

  it('leaves them alone when the start changes too', async () => {
    const recurrenceAnchor = soon()
    await make({ recurrenceAnchor, intervalWeeks: 1 })
    await materialiseHorizon(env, new Date())
    const later = { recurrenceAnchor: recurrenceAnchor + HOUR, durationMinutes: 180 }
    await updateCampaign(env, 'umbra', later, 'gm-1')
    expect(await hours()).toEqual([4, 4, 4])
    // Nor does the next closing time reach them, at the start they no longer share.
    await updateCampaign(env, 'umbra', { durationMinutes: 120 }, 'gm-1')
    expect(await hours()).toEqual([4, 4, 4])
  })

  it('leaves one added by hand its own hours when a schedule is set', async () => {
    await make()
    await addSession(env, await campaign(), { startsAt: soon(), durationMinutes: 120 }, 'gm-1')
    const slot = { recurrenceAnchor: soon() + DAY, intervalWeeks: 1, durationMinutes: 180 }
    await updateCampaign(env, 'umbra', slot, 'gm-1')
    await updateCampaign(env, 'umbra', { durationMinutes: 300 }, 'gm-1')
    expect(await hours()).toEqual([2])
  })
})

describe('its time zone', () => {
  const edit = async (body: unknown) =>
    app.fetch(
      new Request('https://kith.test/api/v1/campaigns/umbra', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          cookie: `${SESSION_COOKIE}=${await signedIn(testEnv(), 'gm-1', new Date())}`
        },
        body: JSON.stringify(body)
      }),
      testEnv()
    )
  // Seven in the evening in London, in summer. Arizona keeps no summer time.
  const anchor = Date.parse('2026-07-01T18:00:00Z') / 1000
  const arizona = 'America/Phoenix'

  it('is its circle’s until its GM picks one, and only a real one', async () => {
    await make({ recurrenceAnchor: anchor, intervalWeeks: 1 })
    const own = await (await edit({ quorum: 2 })).json()
    expect(own).toMatchObject({ timezone: null, circleTimezone: 'Europe/London' })
    expect((await edit({ timezone: 'Middle/Earth' })).status).toBe(400)
    const picked = await (await edit({ timezone: arizona })).json()
    expect(picked).toMatchObject({ timezone: arizona, circleTimezone: 'Europe/London' })
  })

  it('changed, keeps the next evening where it was, with its number', async () => {
    await make({ recurrenceAnchor: anchor, intervalWeeks: 2, firstSessionNumber: 5 })
    const ahead = async (count: number) => {
      const { recurrenceAnchor, timezone } = await campaign()
      return occurrencesFrom({
        anchor: recurrenceAnchor!,
        intervalWeeks: 2,
        firstSessionNumber: 5,
        from: Math.floor(Date.now() / 1000),
        count,
        timezone: timezone ?? 'Europe/London',
        durationMinutes: 60
      })
    }
    const [next] = await ahead(1)
    await updateCampaign(env, 'umbra', { timezone: arizona }, 'gm-1')
    const after = await ahead(26)
    expect(after[0]).toEqual(next)
    // Two weeks to the second, a year round: its clocks never change.
    expect(new Set(after.slice(1).map((e, i) => e.startsAt - after[i]!.startsAt))).toEqual(
      new Set([14 * DAY])
    )
    // The one it is given in the same go is the one it keeps.
    await updateCampaign(
      env,
      'umbra',
      { timezone: null, recurrenceAnchor: anchor + 5 * HOUR, intervalWeeks: 2 },
      'gm-1'
    )
    expect((await campaign()).recurrenceAnchor).toBe(anchor + 5 * HOUR)
  })

  it('changed with the closing time, still moves the sessions already made', async () => {
    const soon = Math.floor(Date.now() / 1000) + 5 * DAY
    await make({ recurrenceAnchor: soon - 26 * 7 * DAY, intervalWeeks: 1, timezone: arizona })
    await materialiseHorizon(env, new Date())
    const starts = (await sessions()).map(r => r.startsAt)
    await updateCampaign(env, 'umbra', { timezone: 'UTC', durationMinutes: 180 }, 'gm-1')
    const rows = await sessions()
    expect(rows.map(r => r.startsAt)).toEqual(starts)
    expect(rows.map(r => r.endsAt - r.startsAt)).toEqual(starts.map(() => 3 * HOUR))
  })

  it('changes the closing time of those made in the old zone, till another start is chosen', async () => {
    const london = 'Europe/London'
    const seven = instantOf(
      { ...wallClockOf(Date.now() / 1000 + 5 * DAY, london), hour: 19, minute: 0, second: 0 },
      london
    )
    await make({ recurrenceAnchor: seven, intervalWeeks: 1, timezone: london })
    // Far enough out to pass a clock change that Arizona doesn't make.
    await setSetting(env, SETTING_KEYS.horizonSessions, 30, FIRST_CIRCLE_ID)
    await materialiseHorizon(env, new Date())
    const hours = async () => [
      ...new Set((await sessions()).map(r => (r.endsAt - r.startsAt) / HOUR))
    ]
    await updateCampaign(env, 'umbra', { timezone: arizona }, 'gm-1')
    await updateCampaign(env, 'umbra', { durationMinutes: 180 }, 'gm-1')
    expect(await hours()).toEqual([3])
    // Another first day, at the same time, in the same go as another zone.
    const week = (await campaign()).recurrenceAnchor! + 7 * DAY
    const moved = { timezone: 'UTC', recurrenceAnchor: week, intervalWeeks: 1 }
    await updateCampaign(env, 'umbra', { ...moved, durationMinutes: 240 }, 'gm-1')
    expect(await hours()).toEqual([4])
    await updateCampaign(env, 'umbra', { durationMinutes: 180 }, 'gm-1')
    expect(await hours()).toEqual([3])
    const later = (await campaign()).recurrenceAnchor! + 5 * HOUR
    await updateCampaign(env, 'umbra', { recurrenceAnchor: later, intervalWeeks: 1 }, 'gm-1')
    await updateCampaign(env, 'umbra', { durationMinutes: 120 }, 'gm-1')
    expect(await hours()).toEqual([3])
  })

  it('leaves those made alone when a new zone comes with a start an hour off', async () => {
    const london = 'Europe/London'
    const next = Date.now() / 1000 + 5 * DAY
    const seven = (year: number, month: number, day: number) =>
      instantOf({ year, month, day, hour: 19, minute: 0, second: 0 }, london)
    const { year, month, day } = wallClockOf(next, london)
    // Kept from the other side of a clock change, where UTC reads another hour.
    const first = [seven(year - 1, 1, 6), seven(year - 1, 7, 6)].find(
      at => wallClockOf(at, 'UTC').hour !== wallClockOf(seven(year, month, day), 'UTC').hour
    )!
    await make({ recurrenceAnchor: first, intervalWeeks: 1, timezone: london })
    await materialiseHorizon(env, new Date())
    const ends = async () => (await sessions()).map(r => r.endsAt)
    const before = await ends()
    const { hour } = wallClockOf(first, 'UTC')
    const moved = instantOf({ year, month, day, hour, minute: 0, second: 0 }, 'UTC')
    const input = { timezone: 'UTC', recurrenceAnchor: moved, intervalWeeks: 1 }
    await updateCampaign(env, 'umbra', { ...input, durationMinutes: 180 }, 'gm-1')
    await updateCampaign(env, 'umbra', { durationMinutes: 240 }, 'gm-1')
    expect(before.length).toBeGreaterThan(0)
    expect(await ends()).toEqual(before)
  })

  it('asks for another first day when the new zone skipped that time on it', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-22T12:00:00Z'), toFake: ['Date'] })
    // Saturdays at 20:30 in New York, since the night London's clocks went from 1:00 to 2:00.
    const first = Date.parse('2026-03-29T00:30:00Z') / 1000
    const timezone = 'Europe/London'
    await make({ recurrenceAnchor: first, intervalWeeks: 1, timezone: 'America/New_York' })
    const change = updateCampaign(env, 'umbra', { timezone }, 'gm-1')
    await expect(change).rejects.toThrow('choose a later session for it to count from')
    expect(await campaign()).toMatchObject({
      recurrenceAnchor: first,
      timezone: 'America/New_York'
    })
    const recurrenceAnchor = Date.parse('2026-12-27T01:30:00Z') / 1000
    const input = { timezone, recurrenceAnchor, intervalWeeks: 1, firstSessionNumber: 40 }
    await updateCampaign(env, 'umbra', input, 'gm-1')
    expect(await campaign()).toMatchObject(input)
  })

  it('closes one on a night the clocks skip its time when the others do', async () => {
    vi.useFakeTimers({ now: new Date('2027-03-10T12:00:00Z'), toFake: ['Date'] })
    // Sundays at 2:30 in New York, so at 3:30 on March 14.
    const recurrenceAnchor = Date.parse('2027-02-07T07:30:00Z') / 1000
    await make({ recurrenceAnchor, intervalWeeks: 1, timezone: 'America/New_York' })
    await materialiseHorizon(env, new Date())
    await updateCampaign(env, 'umbra', { timezone: 'UTC', durationMinutes: 180 }, 'gm-1')
    const made = await sessions()
    expect(made.length).toBeGreaterThan(1)
    expect(made[0]?.startsAt).toBe(Date.parse('2027-03-14T07:30:00Z') / 1000)
    expect(new Set(made.map(r => (r.endsAt - r.startsAt) / HOUR))).toEqual(new Set([3]))
  })

  it('refuses a session to count from at no date a game could be', async () => {
    await make({ recurrenceAnchor: Math.floor(Date.now() / 1000) + DAY, intervalWeeks: 1 })
    for (const recurrenceAnchor of [Date.now(), -1]) {
      const change = updateCampaign(env, 'umbra', { recurrenceAnchor, intervalWeeks: 1 }, 'gm-1')
      await expect(change).rejects.toThrow('send unix seconds')
    }
  })

  it('clears a schedule in the same go as a new zone', async () => {
    await make({ recurrenceAnchor: Math.floor(Date.now() / 1000) + 5 * DAY, intervalWeeks: 1 })
    const none = { timezone: arizona, recurrenceAnchor: null, intervalWeeks: null }
    await updateCampaign(env, 'umbra', none, 'gm-1')
    expect(await campaign()).toMatchObject(none)
  })

  it('moves the reminders still to go out', async () => {
    const day = Math.floor(Date.now() / 1000 / DAY) * DAY + 5 * DAY
    await make({ recurrenceAnchor: day + 23 * HOUR, intervalWeeks: 1 })
    await setSetting(env, SETTING_KEYS.timezone, 'UTC', FIRST_CIRCLE_ID)
    await materialiseHorizon(env, new Date())
    const reminders = async () =>
      (await db(env).select().from(schema.jobs).orderBy(asc(schema.jobs.runAt)).all())
        .filter(job => job.kind === 'session.day-of')
        .map(job => job.runAt)
    expect((await reminders())[0]).toBe(day + 8 * HOUR)
    await edit({ timezone: arizona })
    expect((await reminders())[0]).toBe(day + 15 * HOUR)
  })
})

describe('where it plays', () => {
  const ROLE = '100000000000000001'
  const OWN = '100000000000000002'
  const OTHER = '100000000000000003'
  const HALL = '100000000000000004'
  const VIEW = String(1 << 10)

  beforeEach(async () => {
    await env.DB.prepare(
      "UPDATE circles SET owner_user_id = 'x-1', guild_id = 'guild-1' WHERE id = ?"
    )
      .bind(FIRST_CIRCLE_ID)
      .run()
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input)
      const lets = (...ids: string[]) => ids.map(id => ({ id, type: 0, allow: VIEW }))
      if (url.endsWith('/channels'))
        return Response.json([
          { id: HALL, name: 'Hall', type: 2, permission_overwrites: lets(ROLE, 'r-2', 'r-3') },
          { id: OWN, name: 'Umbra table', type: 2, permission_overwrites: lets(ROLE) },
          { id: OTHER, name: 'Other table', type: 2, permission_overwrites: lets('r-2') }
        ])
      if (url.endsWith('/roles')) return Response.json([{ id: ROLE, name: 'Umbra' }])
      // The bot's own roles can't be read here, so no channel is ruled out.
      if (url.endsWith('/members/app-1')) return new Response('{}', { status: 404 })
      return Response.json({ roles: [] })
    }) as typeof fetch
  })

  const places = async (userId: string) =>
    (
      await app.fetch(
        new Request('https://kith.test/api/v1/campaigns/umbra/places', {
          headers: { cookie: `${SESSION_COOKIE}=${await signedIn(testEnv(), userId, new Date())}` }
        }),
        testEnv()
      )
    ).json()
  const soon = () => Math.floor(Date.now() / 1000) + 5 * DAY

  it('suggests the voice channel that goes with its role, and offers a GM only that one', async () => {
    await make({ discordRoleId: ROLE })
    const own = { id: OWN, name: 'Umbra table' }
    expect(await places('gm-1')).toEqual({ channels: [own], suggested: OWN })
    expect(await places('x-1')).toEqual({
      channels: [{ id: HALL, name: 'Hall' }, own, { id: OTHER, name: 'Other table' }],
      suggested: OWN
    })
  })

  it('suggests its own voice channel before its role’s, and nothing at a test campaign', async () => {
    await make({ discordRoleId: ROLE, discordVoiceChannelId: OTHER })
    expect(await places('gm-1')).toMatchObject({ suggested: OTHER })
    await db(env).update(schema.campaigns).set({ discordVoiceChannelId: null, staging: 1 })
    expect(await places('x-1')).toEqual({ channels: [], suggested: null })
  })

  it('meets in the channel picked, by name everywhere and as a voice event in Discord', async () => {
    await make({ discordRoleId: ROLE })
    const res = await post('gm-1', { startsAt: soon(), title: 'Session 0', voiceChannelId: OWN })
    expect(res.status).toBe(201)
    const [row] = await sessions()
    expect(row).toMatchObject({ location: 'Umbra table', discordVoiceChannelId: OWN })
    expect(scheduledEventBody((await loadProjectionTarget(env, row!.id))!)).toMatchObject({
      entity_type: 2,
      channel_id: OWN
    })
    // No other circle may take its channel for its own.
    expect(await claimedElsewhere(env, 'another', [OWN])).toBe(OWN)
    expect(await claimedElsewhere(env, FIRST_CIRCLE_ID, [OWN])).toBeUndefined()
    // The place wiped in the calendar is no other place.
    await moveSession(env, row!.id, {
      startsAt: row!.startsAt,
      endsAt: row!.endsAt,
      location: null
    })
    expect(scheduledEventBody((await loadProjectionTarget(env, row!.id))!)).toMatchObject({
      channel_id: OWN
    })
    // Somebody types another place over it in the calendar.
    await moveSession(env, row!.id, {
      startsAt: row!.startsAt,
      endsAt: row!.endsAt,
      location: 'Mine'
    })
    expect(scheduledEventBody((await loadProjectionTarget(env, row!.id))!)).toMatchObject({
      entity_type: 3,
      entity_metadata: { location: 'Mine' }
    })
  })

  it('names a channel the bot can’t join, as an outside event Discord will take', async () => {
    const open = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input)
      if (url.endsWith('/members/app-1')) return Response.json({ roles: [] })
      if (url.endsWith('/channels'))
        return Response.json([
          {
            id: OWN,
            name: 'Umbra table',
            type: 2,
            permission_overwrites: [
              { id: 'guild-1', type: 0, allow: '0', deny: VIEW },
              { id: ROLE, type: 0, allow: VIEW, deny: '0' }
            ]
          }
        ])
      if (url.endsWith('/roles'))
        return Response.json([
          { id: 'guild-1', name: '@everyone', permissions: String((1 << 10) | (1 << 20)) },
          { id: ROLE, name: 'Umbra', permissions: '0' }
        ])
      return open(input, init)
    }) as typeof fetch
    await make({ discordRoleId: ROLE })
    const res = await post('gm-1', { startsAt: soon(), title: 'Session 0', voiceChannelId: OWN })
    expect(res.status).toBe(201)
    const [row] = await sessions()
    expect(scheduledEventBody((await loadProjectionTarget(env, row!.id))!)).toMatchObject({
      entity_type: 3,
      entity_metadata: { location: 'Umbra table' }
    })
  })

  it('refuses a campaign’s GM a channel that isn’t the campaign’s', async () => {
    await make({ discordRoleId: ROLE })
    const body = { startsAt: soon(), title: 'Session 0', voiceChannelId: OTHER }
    expect((await post('gm-1', body)).status).toBe(400)
    expect((await post('x-1', body)).status).toBe(201)
  })

  it('plays somewhere else when a voice campaign’s GM says so', async () => {
    await make({ locationType: 'voice', discordVoiceChannelId: OWN })
    await add({ startsAt: now + DAY, title: 'Picnic', location: 'The park' })
    await add({ startsAt: now + 2 * DAY, title: 'Session 0' })
    const bodies = await Promise.all(
      (await sessions()).map(async r =>
        scheduledEventBody((await loadProjectionTarget(env, r.id))!)
      )
    )
    expect(bodies[0]).toMatchObject({ entity_type: 3, entity_metadata: { location: 'The park' } })
    expect(bodies[1]).toMatchObject({ entity_type: 2, channel_id: OWN })
  })
})
