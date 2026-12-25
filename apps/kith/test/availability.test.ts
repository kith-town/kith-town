import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { clashOf, daysThatSuit, MAX_AWAY } from '../src/availability/fits.ts'
import { withoutAway } from '../src/availability/kept.ts'
import { mergePeople } from '../src/people-move.ts'
import type { DiscordId, PersonId } from '../src/people.ts'
import { deleteUserData } from '../src/privacy/delete.ts'
import { exportUserData } from '../src/privacy/export.ts'
import { as, caller, testEnv } from './helpers.ts'
import { resetSettings } from './reset-settings.ts'
import { addAnswer, addCampaign, addMember, addPerson, addSession } from './rows.ts'

/** When people can play: their own to say, and their GM's to read when picking a date. */
const call = caller({ env: () => testEnv() })
const [ADA, BO, GM, ZED] = ['1001', '1002', '1004', '1009']
const DAY = 86_400
/** Noon in UTC, that many days from now. */
const noon = (days: number) => Math.floor(Date.now() / 1000 / DAY) * DAY + days * DAY + DAY / 2
const day = (unix: number) => new Date(unix * 1000).toISOString().slice(0, 10)
const put = async (who: string, body: object) =>
  call('PUT', '/api/v1/me/availability', await as(who), { timezone: 'UTC', ...body })
const mine = async (who: string) =>
  (await call('GET', '/api/v1/me/availability', await as(who))).json()
const party = async (who = GM) =>
  (await (await call('GET', '/api/v1/campaigns/umbra/availability', await as(who))).json()) as {
    said: { name: string; days: number[]; away: object[]; timezone: string }[]
    quiet: string[]
    clashes: { sessionId: string; away: string[] }[]
  }

beforeEach(async () => {
  for (const table of ['audit_log', 'campaigns', 'sign_in_sessions', 'users'])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await resetSettings()
  await addPerson(ADA, 'Ada')
  await addPerson(BO, 'Bo')
  await addPerson(GM, 'Morgan')
  await addPerson(ZED, 'Zed')
  await addCampaign('umbra', { visibility: 'public' })
  await addMember('umbra', GM, { role: 'gm' })
  await addMember('umbra', ADA)
  await addMember('umbra', BO)
  await addPerson('1005', 'Cy')
  await addMember('umbra', '1005')
  // Holds a seat and no longer plays.
  await addMember('umbra', ZED, { ghost: 1 })
})

describe('what somebody says', () => {
  it('is kept a part at a time, less what is over, and gone once empty', async () => {
    expect(await mine(ADA)).toEqual({ days: [], away: [], timezone: null })
    await put(ADA, { days: [5, 2, 5] })
    const ahead = { from: day(noon(3)), until: day(noon(9)) }
    const over = { from: day(noon(-9)), until: day(noon(-3)) }
    expect((await put(ADA, { away: [ahead, over] })).status).toBe(200)
    expect(await mine(ADA)).toEqual({ days: [2, 5], away: [ahead], timezone: 'UTC' })
    await put(ADA, { days: [] })
    await put(ADA, { away: [] })
    expect(await env.DB.prepare('SELECT 1 FROM person_availability').first()).toBeNull()
  })

  it('has to be days', async () => {
    const [a, b] = [day(noon(3)), day(noon(9))]
    for (const body of [
      { days: [7] },
      { away: [{ from: b, until: a }] },
      { away: [{ from: '2027-02-30', until: '2027-03-01' }] },
      { timezone: 'Middle/Earth' }
    ])
      expect((await put(ADA, body)).status).toBe(400)
    expect((await call('PUT', '/api/v1/me/availability', undefined, {})).status).toBe(401)
  })

  it('is in their data, and goes with it', async () => {
    await put(ADA, { days: [5] })
    const data = await exportUserData(env, ADA as PersonId, new Date())
    expect(data?.whenYouCanPlay).toMatchObject({ days: [5], away: [], timezone: 'UTC' })
    const { removed } = await deleteUserData(env, ADA as PersonId)
    expect(removed.person_availability).toBe(1)
  })

  it('is joined when two accounts become one', async () => {
    const [one, two] = [3, 20].map(n => ({ from: day(noon(n)), until: day(noon(n + 1)) }))
    await put(ADA, { away: [one] })
    await put(BO, { days: [6], away: [one, two] })
    await mergePeople(env, BO as PersonId, ADA as PersonId, BO as DiscordId, [
      env.DB.prepare('UPDATE users SET discord_user_id = NULL WHERE discord_id = ?').bind(ADA)
    ])
    expect(await mine(ADA)).toEqual({ days: [6], away: [one, two], timezone: 'UTC' })
  })

  it('is joined to no more dates than can be saved again', async () => {
    const single = (n: number) => ({ from: day(noon(n)), until: day(noon(n)) })
    const everyOther = (first: number) =>
      Array.from({ length: 20 }, (_, i) => single(first + i * 2))
    await put(ADA, { away: everyOther(3) })
    await put(BO, { away: everyOther(4) })
    await mergePeople(env, BO as PersonId, ADA as PersonId, BO as DiscordId, [
      env.DB.prepare('UPDATE users SET discord_user_id = NULL WHERE discord_id = ?').bind(ADA)
    ])
    const { away } = (await mine(ADA)) as { away: object[] }
    expect(away).toEqual(Array.from({ length: MAX_AWAY }, (_, i) => single(3 + i)))
    expect((await put(ADA, { away: away.slice(1) })).status).toBe(200)
  })
})

describe('what their GM reads', () => {
  it('names who said when, who hasn’t, and nobody whose account is off', async () => {
    await put(ADA, { days: [5] })
    await put(BO, { days: [1] })
    await env.DB.prepare('UPDATE users SET off_at = 1 WHERE discord_id = ?').bind(BO).run()
    // The zone they chose on Account wins over their browser's.
    await env.DB.prepare("UPDATE users SET timezone = 'Asia/Tokyo' WHERE discord_id = ?")
      .bind(ADA)
      .run()
    expect(await party()).toEqual({
      said: [{ id: ADA, name: 'Ada', days: [5], away: [], timezone: 'Asia/Tokyo' }],
      quiet: ['Cy'],
      clashes: []
    })
  })

  it('is nobody else’s to read', async () => {
    for (const who of [ADA, ZED])
      expect(
        (await call('GET', '/api/v1/campaigns/umbra/availability', await as(who))).status
      ).toBe(404)
  })

  it('has the sessions somebody is away for, until they answer', async () => {
    await addSession('s1', 'umbra', noon(5))
    await addSession('s2', 'umbra', noon(12))
    await addSession('s3', 'umbra', noon(6), { state: 'CANCELLED' })
    await put(ADA, { away: [{ from: day(noon(5)), until: day(noon(7)) }] })
    await put(BO, { away: [{ from: day(noon(5)), until: day(noon(12)) }] })
    expect((await party()).clashes).toEqual([
      { sessionId: 's1', away: ['Ada', 'Bo'] },
      { sessionId: 's2', away: ['Bo'] }
    ])
    await addAnswer('s1', ADA, 'in')
    await addAnswer('s2', BO, 'maybe')
    expect((await party()).clashes).toEqual([{ sessionId: 's1', away: ['Bo'] }])
  })

  it('keeps the bot from asking about days somebody is away, unless that is all of them', async () => {
    const days = [1, 2, 3].map(n => ({ startsAt: noon(n) }))
    const people = [ADA, BO] as PersonId[]
    await put(ADA, { away: [{ from: day(noon(2)), until: day(noon(2)) }] })
    expect(await withoutAway(env, people, days)).toEqual([days[0], days[2]])
    await put(BO, { away: [{ from: day(noon(1)), until: day(noon(3)) }] })
    expect(await withoutAway(env, people, days)).toEqual(days)
  })
})

describe('a day', () => {
  // Friday, January 1, 2027, 7 PM in New York: 1 AM on Saturday in Berlin.
  const friday = Date.parse('2027-01-02T00:00:00Z') / 1000
  const who = { days: [5], away: [], timezone: 'America/New_York' }

  it('is the one in their own zone, and a late night belongs to the evening before', () => {
    expect(clashOf(who, friday)).toBeNull()
    expect(clashOf({ ...who, timezone: 'Europe/Berlin' }, friday)).toBeNull()
    expect(clashOf({ ...who, timezone: 'Asia/Tokyo' }, friday)).toBe('unusual')
    expect(clashOf({ ...who, days: [] }, friday)).toBeNull()
    const away = [{ from: '2026-12-28', until: '2027-01-01' }]
    expect(clashOf({ ...who, away }, friday)).toBe('away')
    expect(clashOf({ ...who, away }, friday + 7 * DAY)).toBeNull()
  })

  it('suits the most of them first, at the same hour whatever the clocks do', () => {
    const at = { clock: '19:00', timezone: 'America/New_York', now: friday }
    const away = [{ from: '2027-01-08', until: '2027-01-15' }]
    const days = daysThatSuit([who, { ...who, days: [5, 6], away }], at)
    expect(days.map(one => [day(one.startsAt - DAY / 2), one.clashes])).toEqual([
      ['2027-01-02', 1],
      ['2027-01-08', 1],
      ['2027-01-15', 1],
      ['2027-01-22', 0],
      ['2027-01-29', 0]
    ])
    expect(daysThatSuit([], at)).toEqual([])
  })
})
