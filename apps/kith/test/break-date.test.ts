import { env } from 'cloudflare:test'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { endBreaks } from '../src/campaigns/break.ts'
import { daysAfter, longDay } from '../src/campaigns/days.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { dayOf } from '../src/console/agenda.ts'
import { handleScheduled } from '../src/cron/scheduled.ts'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import { api, as, testEnv } from './helpers.ts'
import { resetSettings } from './reset-settings.ts'
import { addCampaign, addMember } from './rows.ts'

/** A break that says which day it ends, and ends on it. */
const DAY = 86_400
const NOW = Math.floor(Date.now() / 1000)
const TODAY = dayOf(NOW, 'UTC')
const BACK = daysAfter(TODAY, 14)
const at = (day: string, hour: number) => new Date(`${day}T${String(hour).padStart(2, '0')}:30:00Z`)

let posts: string[] = []

const campaign = async () =>
  (await db(env).select().from(schema.campaigns).where(eq(schema.campaigns.id, 'umbra')).get())!
const move = async (body: object, who = 'gm-1') =>
  api('POST', '/campaigns/umbra/transition', await as(who), body)
const change = async (backOn: string | null) =>
  api('PUT', '/campaigns/umbra/back-on', await as('gm-1'), { backOn })
/** What its channel has heard by the time every notice is due. */
const told = async () => {
  await db(env).update(schema.jobs).set({ runAt: 0 })
  await drainJobs(testEnv())
  return posts.filter(post => /on a break|back on/.test(post))
}

beforeEach(async () => {
  posts = []
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    posts.push(String((JSON.parse(String(init?.body ?? '{}')) as { content?: string }).content))
    return Response.json({ id: `msg-${posts.length}`, channel_id: 'chan-1' })
  }) as typeof fetch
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
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await addCampaign('umbra', { discordChannelId: 'chan-1', timezone: 'UTC' })
  await addMember('umbra', 'gm-1', { role: 'gm' })
  await addMember('umbra', 'p-1')
})

describe('saying when a break ends', () => {
  it('keeps the day, tells the channel, and forgets it once back', async () => {
    const res = await move({ to: 'HIATUS', backOn: BACK })
    expect(res.status).toBe(200)
    expect(((await res.json()) as { plan: { backOn: string } }).plan.backOn).toBe(BACK)
    expect((await told()).join()).toContain(`on a break until ${longDay(BACK)}`)
    await move({ to: 'RUNNING' })
    expect((await campaign()).backOn).toBeNull()
  })

  it('takes another day while on it, tells the channel, and takes none', async () => {
    await move({ to: 'HIATUS' })
    expect(await told()).toHaveLength(1)
    // Some time later, as the clock would have it.
    await db(env)
      .update(schema.campaigns)
      .set({ updatedAt: NOW - 60 })
    // Twice before the word goes out is told once, with the last of them.
    await change(daysAfter(BACK, 1))
    await db(env)
      .update(schema.campaigns)
      .set({ updatedAt: NOW - 30 })
    await change(BACK)
    const heard = await told()
    expect(heard).toHaveLength(2)
    expect(heard[1]).toContain(longDay(BACK))
    // Without one, it is a second press of the same button and changes nothing.
    await move({ to: 'HIATUS' })
    expect((await campaign()).backOn).toBe(BACK)
    await change(null)
    expect((await campaign()).backOn).toBeNull()
  })

  it('is told once, with the later day, when changed before the word went out', async () => {
    await move({ to: 'HIATUS', backOn: BACK })
    await change(daysAfter(BACK, 7))
    const heard = await told()
    expect(heard).toHaveLength(1)
    expect(heard[0]).toContain(longDay(daysAfter(BACK, 7)))
  })

  it('starts no new break from a page left open on one that has ended', async () => {
    expect((await change(BACK)).status).toBe(409)
    expect(await campaign()).toMatchObject({ state: 'RUNNING', backOn: null })
  })

  it('refuses a day that is no day to come, or on anything but a break', async () => {
    for (const backOn of [TODAY, daysAfter(TODAY, -3), daysAfter(TODAY, 400), '2027-02-30'])
      expect((await move({ to: 'HIATUS', backOn })).status).toBe(400)
    expect((await move({ to: 'CONCLUDED', backOn: BACK })).status).toBe(400)
    expect((await move({ to: 'HIATUS', backOn: BACK }, 'p-1')).status).toBe(404)
    expect((await campaign()).state).toBe('RUNNING')
  })
})

describe('the day it ends', () => {
  it('waits for the morning, then brings it back and tells the channel', async () => {
    await move({ to: 'HIATUS', backOn: BACK })
    await told()
    expect(await endBreaks(env, at(daysAfter(BACK, -1), 23))).toEqual([])
    expect(await endBreaks(env, at(BACK, 7))).toEqual([])
    expect(await endBreaks(env, at(BACK, 8))).toEqual(['umbra'])
    expect(await campaign()).toMatchObject({ state: 'RUNNING', backOn: null })
    expect((await told()).at(-1)).toContain('is back on')
    expect(await endBreaks(env, at(BACK, 9))).toEqual([])
  })

  it('goes by the campaign’s own clock', async () => {
    await db(env).update(schema.campaigns).set({ timezone: 'America/New_York' })
    await move({ to: 'HIATUS', backOn: BACK })
    // Half past eight in the morning in London is still the night there.
    expect(await endBreaks(env, at(BACK, 8))).toEqual([])
    expect(await endBreaks(env, at(BACK, 14))).toEqual(['umbra'])
  })

  it('leaves a break with no day, and makes the sessions of one that ends in the same run', async () => {
    await addCampaign('ashes', { state: 'HIATUS', name: 'Ashes' })
    await db(env)
      .update(schema.campaigns)
      .set({ recurrenceAnchor: NOW - 7 * DAY, intervalWeeks: 1, firstSessionNumber: 1 })
      .where(eq(schema.campaigns.id, 'umbra'))
    await move({ to: 'HIATUS', backOn: BACK })
    await handleScheduled(
      { scheduledTime: Date.parse(`${BACK}T12:00:00Z`) } as ScheduledController,
      testEnv()
    )
    const sessions = await db(env).select().from(schema.sessions).all()
    expect(sessions.length).toBeGreaterThan(0)
    expect(sessions.every(session => session.campaignId === 'umbra')).toBe(true)
    const ashes = await db(env)
      .select()
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, 'ashes'))
      .get()
    expect(ashes?.state).toBe('HIATUS')
  })
})
