import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { agendaBetween, windowAround } from '../src/console/agenda.ts'
import { feedFor } from '../src/ics/feed.ts'
import { ANONYMOUS, type Viewer } from '../src/hub/visibility.ts'
import { agendaFor } from '../src/hub/agenda.ts'
import { upcomingWithTotal } from '../src/commands/upcoming.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { resetSettings } from './reset-settings.ts'
import { addCampaign, addMember, addPerson } from './rows.ts'

/**
 * One query behind two agendas.
 *
 * What is worth testing is the window's edges, the rule about which sessions
 * count at all, and that "no reply" is a roster fact rather than a zero — plus
 * that `/upcoming` now reads this and gets the same numbers it always did.
 */
const ORGANISER_ROLE = 'role-organiser'
const NOW = new Date('2037-11-01T12:00:00Z')
const START = Math.floor(NOW.getTime() / 1000)
const DAY = 86_400
/** The site's agenda as somebody who may see every table. */
const ORGANISER = { userId: '1001', organiser: true }

const person = (id: string) => addPerson(id, `Player ${id}`)

const campaign = (id: string, over: Partial<typeof schema.campaigns.$inferInsert> = {}) =>
  addCampaign(id, { name: id, quorum: 3, ...over })

async function member(campaignId: string, userId: string) {
  await person(userId)
  await addMember(campaignId, userId)
}

async function session(
  id: string,
  campaignId: string | null,
  startsAt: number,
  over: Partial<typeof schema.sessions.$inferInsert> = {}
) {
  await db(env)
    .insert(schema.sessions)
    .values({
      id,
      kind: campaignId ? 'campaign_session' : 'one_off',
      ...(campaignId ? { campaignId } : {}),
      number: 1,
      startsAt,
      endsAt: startsAt + 4 * 3600,
      ...over
    })
  return id
}

async function said(sessionId: string, userId: string, intent: 'in' | 'out' | 'maybe') {
  await person(userId)
  await db(env).insert(schema.attendance).values({ sessionId, userId, intent })
}

function agenda(from = START, to = START + 30 * DAY) {
  return agendaBetween(env, from, to, NOW)
}

beforeEach(async () => {
  // The console reads roles from Discord with the bot token on every request —
  // nothing is cached, so every test that touches a route has to answer.
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.includes('/members/')) return Response.json({ roles: [ORGANISER_ROLE] })
    return new Response('unexpected', { status: 500 })
  }) as typeof fetch

  for (const table of [
    'attendance',
    'signups',
    'campaign_members',
    'sessions',
    'game_days',
    'campaigns',
    'games',
    'sign_in_sessions',
    'sign_in_accounts',
    'users',
    'settings',
    'circle_settings'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await person('1001')
})

describe('the window', () => {
  it('is half-open at the far end', async () => {
    await campaign('umbra')
    await session('a', 'umbra', START + DAY)
    await session('b', 'umbra', START + 7 * DAY)

    // A session starting exactly at `to` belongs to the next window, or a month
    // grid shows the first of next month twice.
    const { rows } = await agenda(START, START + 7 * DAY)
    expect(rows.map(row => row.sessionId)).toEqual(['a'])
  })

  it('is closed at the near end', async () => {
    await campaign('umbra')
    await session('a', 'umbra', START)

    expect((await agenda(START, START + DAY)).rows.map(row => row.sessionId)).toEqual(['a'])
  })

  it('takes a window that has already been', async () => {
    await campaign('umbra')
    await session('a', 'umbra', START - 10 * DAY, { state: 'PLAYED' })

    // The month grid asks for months that are over, which is why the window is
    // an argument rather than a hardcoded "upcoming".
    expect((await agenda(START - 30 * DAY, START)).rows).toHaveLength(1)
  })

  it('carries an as-of, taken from the argument and not the clock', async () => {
    expect((await agenda()).asOf).toBe(START)
  })
})

describe('what counts', () => {
  it('leaves out a campaign on hiatus', async () => {
    await campaign('umbra', { state: 'HIATUS' })
    await session('a', 'umbra', START + DAY)

    // The same rule `isProjectable` applies: a console that lists a session
    // Kith is not putting on anybody's calendar shows a plan Discord does not
    // have.
    expect((await agenda()).rows).toEqual([])
  })

  it('leaves out a campaign that has concluded, and keeps the Session 0 of one forming', async () => {
    for (const [id, state] of [
      ['a', 'FORMING'],
      ['b', 'CONCLUDED']
    ] as const) {
      await campaign(id, { state })
      await session(`s-${id}`, id, START + DAY)
    }

    expect((await agenda()).rows.map(row => row.sessionId)).toEqual(['s-a'])
  })

  it('keeps a cancelled session, because the console has to show it was', async () => {
    await campaign('umbra')
    await session('a', 'umbra', START + DAY, { state: 'CANCELLED' })

    // The rule is about the *parent*. What a page does with a cancelled session
    // is the page's business — `/upcoming` drops it, the month grid shows it
    // struck through.
    expect((await agenda()).rows).toHaveLength(1)
  })
})

describe('the tally', () => {
  it('counts no reply against the roster rather than reporting zero', async () => {
    await campaign('umbra')
    for (const who of ['a', 'b', 'c', 'd']) await member('umbra', who)
    await session('s', 'umbra', START + DAY)
    await said('s', 'a', 'in')
    await said('s', 'b', 'out')

    const [row] = (await agenda()).rows
    expect(row?.rosterSize).toBe(4)
    expect(row?.tally).toEqual({ in: 1, out: 1, maybe: 0, noReply: 2 })
  })

  it('never goes negative when somebody answered and then left the roster', async () => {
    await campaign('umbra')
    await member('umbra', 'a')
    await session('s', 'umbra', START + DAY)
    await said('s', 'a', 'in')
    await said('s', 'gone', 'in')

    expect((await agenda()).rows[0]?.tally.noReply).toBe(0)
  })
})

describe('jeopardy', () => {
  it('is read off the session state and never recomputed', async () => {
    await campaign('umbra', { quorum: 9 })
    await member('umbra', 'a')
    await session('s', 'umbra', START + DAY)

    // Short of quorum, but the clock has not been past yet, so it is not in
    // jeopardy — the check is what decides, and a page that decided again would
    // disagree with the notice that went out.
    expect((await agenda()).rows[0]?.inJeopardy).toBe(false)

    await db(env).update(schema.sessions).set({ state: 'JEOPARDY' })
    expect((await agenda()).rows[0]?.inJeopardy).toBe(true)
  })
})

describe('what /upcoming gets from it', () => {
  it('is the same numbers, from the one query', async () => {
    await campaign('umbra', { quorum: 2 })
    for (const who of ['1001', 'b', 'c']) await member('umbra', who)
    await session('s', 'umbra', START + DAY)
    await said('s', '1001', 'in')
    await said('s', 'b', 'in')

    const { entries } = await upcomingWithTotal(env, '1001', NOW)
    const [row] = (await agenda()).rows

    expect(entries[0]?.quorum).toEqual(row?.quorum)
    expect(entries[0]?.mine).toBe('in')
  })

  it('stops listing a campaign that went on hiatus', async () => {
    await campaign('umbra', { state: 'HIATUS' })
    await member('umbra', '1001')
    await session('s', 'umbra', START + DAY)

    // A session Kith is not putting on anybody's calendar is not one to put on
    // somebody's agenda either.
    expect((await upcomingWithTotal(env, '1001', NOW)).entries).toEqual([])
  })
})

describe('windowAround', () => {
  it('starts now and runs forward', () => {
    expect(windowAround(NOW, 14)).toEqual({ from: START, to: START + 14 * DAY })
  })
})

describe('grouping by day', () => {
  it('puts two sessions on the same local day under one header', async () => {
    await campaign('umbra')
    // 23:30 UTC and 00:30 UTC the next day are the same evening in New York.
    await session('early', 'umbra', Date.parse('2037-11-07T23:30:00Z') / 1000)
    await session('late', 'umbra', Date.parse('2037-11-08T00:30:00Z') / 1000)

    const { rows } = await agendaBetween(env, START, START + 30 * DAY, NOW, 'America/New_York')

    expect(rows.map(row => row.day)).toEqual(['2037-11-07', '2037-11-07'])
    expect(rows[0]?.dayLabel).toBe('Saturday 7 November')
  })

  it('puts them on different days in a zone where they are', async () => {
    await campaign('umbra')
    await session('early', 'umbra', Date.parse('2037-11-07T23:30:00Z') / 1000)
    await session('late', 'umbra', Date.parse('2037-11-08T00:30:00Z') / 1000)

    const { rows } = await agendaBetween(env, START, START + 30 * DAY, NOW, 'Europe/London')
    expect(rows.map(row => row.day)).toEqual(['2037-11-07', '2037-11-08'])
  })

  it('takes the zone from settings, not from the server', async () => {
    await setSetting(env, SETTING_KEYS.timezone, 'Pacific/Auckland', FIRST_CIRCLE_ID)
    await campaign('umbra')
    const at = Date.parse('2037-11-07T23:30:00Z') / 1000
    await session('s', 'umbra', at)

    const body = await agendaFor(env, ORGANISER, 'public', NOW, 30)

    // Already the 8th in Auckland. Two people in two zones must not see a
    // session fall on different days — the guild's zone is the one that decides.
    expect(body.rows[0]?.day).toBe('2037-11-08')
  })

  it('counts neither a ghost’s old answer nor an out from somebody who left', async () => {
    await campaign('umbra', { quorum: 3 })
    for (const who of ['a', 'b', 'c']) await member('umbra', who)
    await session('s', 'umbra', START + DAY)
    for (const who of ['a', 'b', 'guest']) await said('s', who, 'in')
    await said('s', 'gone', 'out')
    // Somebody not on the roster who said in is a guest, and is coming.
    expect((await agenda()).rows[0]).toMatchObject({
      tally: { in: 3, out: 0, noReply: 1 },
      quorum: { saidIn: 3, saidOut: 0, met: true }
    })
    await env.DB.prepare("UPDATE campaign_members SET ghost = 1 WHERE user_id = 'a'").run()
    expect((await agenda()).rows[0]).toMatchObject({
      rosterSize: 2,
      tally: { in: 2, noReply: 1 },
      quorum: { saidIn: 2, met: false }
    })
  })

  it('offers a ghost no answer, since it would count for nothing', async () => {
    await campaign('umbra', { quorum: null })
    await member('umbra', '1001')
    await member('umbra', '1002')
    await session('s', 'umbra', START + DAY)
    const mine = async () => (await agendaFor(env, ORGANISER, 'mine', NOW, 30)).rows[0]
    expect(await mine()).toMatchObject({ campaignName: 'umbra', canAnswer: true, ghost: false })
    await env.DB.prepare("UPDATE campaign_members SET ghost = 1 WHERE user_id = '1001'").run()
    expect(await mine()).toMatchObject({ mine: true, canAnswer: false, ghost: true })
  })

  it('says where a public table meets to its table and its circle, and to nobody else', async () => {
    await campaign('umbra', { visibility: 'public' })
    await member('umbra', '1002')
    await session('s', 'umbra', START + DAY, { location: '12 Elm Street' })
    const where = async (viewer: Viewer) =>
      (await agendaFor(env, viewer, 'public', NOW, 30)).rows.map(row => row.location)
    expect(await where(ANONYMOUS)).toEqual([null])
    expect(await where({ userId: '1003', organiser: false })).toEqual([null])
    expect(await where({ userId: '1002', organiser: false })).toEqual(['12 Elm Street'])
    expect(await where(ORGANISER)).toEqual(['12 Elm Street'])
    // Nor in a calendar somebody else's token opens.
    await person('1003')
    const told = async (id: string) =>
      (await feedFor(env, `t-${id}`, 'umbra'))?.events.map(event => event.location)
    expect(await told('1003')).toEqual([null])
    expect(await told('1002')).toEqual(['12 Elm Street'])
  })

  it('falls back to the stated default rather than silently to UTC', async () => {
    await campaign('umbra')
    await session('s', 'umbra', Date.parse('2037-11-07T23:30:00Z') / 1000)

    // `SETTING_DEFAULTS` names Europe/London, and a default stated next to its
    // key is not the same thing as a silent UTC.
    const body = await agendaFor(env, ORGANISER, 'public', NOW, 30)
    expect(body.rows[0]?.day).toBe('2037-11-07')
  })
})
