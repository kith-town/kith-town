import { usersToWrite } from '../src/db/people-tables.ts'
import { env } from 'cloudflare:test'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { dmPlayers } from '../src/attendance/player-dm.ts'
import { attendanceRows } from '../src/attendance/rows.ts'
import { rosterOf } from '../src/campaigns/roster.ts'
import { flakeForRoster } from '../src/campaigns/flake.ts'
import { playersOf } from '../src/surveys/index.ts'
import { resetSettings } from './reset-settings.ts'
import { api, as, testEnv } from './helpers.ts'
import { addCampaign, bothIds } from './rows.ts'

/**
 * Ghosts (Jrvs, 2026-12-15): people who hold a table's seat, and its role, but
 * no longer play. An old player, or a bot. They never come up in what reaches
 * the table, and whoever runs it still sees them, under Ghosts.
 */
const app = createApp()
const GM = '100000000000000001'
const ADA = '100000000000000002'
const OLD = '100000000000000003'
const BOT = '100000000000000004'
let dms: string[] = []
let asked: string[] = []

const call = async (method: string, path: string, who: string, body?: unknown) =>
  api(method, path, await as(who), body)

type Roster = { members: { person: { id: string }; role: string; ghost: boolean; bot: boolean }[] }
const ghosts = (r: Roster) => r.members.filter(m => m.ghost).map(m => m.person.id)

beforeEach(async () => {
  dms = []
  asked = []
  let open = ''
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith('/users/@me/channels')) {
      open = (JSON.parse(String(init?.body)) as { recipient_id: string }).recipient_id
      return Response.json({ id: `dm-${open}` })
    }
    const dm = url.match(/\/channels\/dm-(\d+)\/messages$/)
    if (dm) {
      dms.push(dm[1]!)
      return Response.json({ id: `m${dms.length}` })
    }
    const user = url.match(/\/users\/(\d+)$/)
    if (user) {
      asked.push(user[1]!)
      return Response.json({
        id: user[1],
        username: 'x',
        ...(user[1] === BOT ? { bot: true } : {})
      })
    }
    if (/\/members\/\d+/.test(url)) return Response.json({ roles: [] })
    return new Response('unexpected', { status: 500 })
  }) as typeof fetch
  for (const table of [
    'survey_answers',
    'surveys',
    'sessions',
    'jobs',
    'publications',
    'audit_log',
    'campaign_members',
    'campaigns',
    'sign_in_sessions',
    'sign_in_accounts',
    'users'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await db(env)
    .insert(usersToWrite)
    .values(
      [GM, ADA, OLD, BOT].map((id, i) => ({
        ...bothIds(id),
        username: `u${i}`,
        globalName: ['Gale', 'Ada', 'Old', 'Botty'][i]!,
        feedToken: `t${i}`
      }))
    )
  await addCampaign('umbra', {
    name: 'Umbra',
    visibility: 'public',
    playerDms: 1,
    circleId: FIRST_CIRCLE_ID
  })
  await db(env)
    .insert(schema.campaignMembers)
    .values([
      { campaignId: 'umbra', userId: GM, role: 'gm' },
      { campaignId: 'umbra', userId: ADA, role: 'player' },
      { campaignId: 'umbra', userId: OLD, role: 'player', ghost: 1 },
      { campaignId: 'umbra', userId: BOT, role: 'player' }
    ])
})

describe('a ghost', () => {
  it('is left out of the roster everything that reaches the table reads', async () => {
    expect((await rosterOf(testEnv(), 'umbra')).map(m => m.userId)).toEqual([GM, ADA, BOT])
    expect(await playersOf(testEnv(), 'umbra')).toEqual([ADA, BOT])
    expect((await flakeForRoster(testEnv(), 'umbra')).map(f => f.userId)).toEqual([GM, ADA, BOT])
  })

  it('gets no player DM: no day-of pointer, no poll, no recap', async () => {
    expect(
      (
        await dmPlayers(testEnv(), {
          campaignId: 'umbra',
          targetId: 's1',
          label: 'recap-dm:1',
          content: 'Recap'
        })
      ).sort()
    ).toEqual([ADA, BOT])
    expect(dms).not.toContain(OLD)
  })

  it('is left out of who said what, though they said In before', async () => {
    const day = Math.floor(Date.now() / 1000) + 86_400
    await db(env)
      .insert(schema.sessions)
      .values({
        id: 'umbra-next',
        kind: 'campaign_session',
        campaignId: 'umbra',
        startsAt: day,
        endsAt: day + 3600
      })
    await db(env)
      .insert(schema.attendance)
      .values([
        { sessionId: 'umbra-next', userId: OLD, intent: 'in' },
        { sessionId: 'umbra-next', userId: ADA, intent: 'in' }
      ])
    const who = async (asked?: { ghosts: boolean }) =>
      (await attendanceRows(testEnv(), 'umbra-next', asked))
        .filter(row => row.intent)
        .map(row => [row.userId, row.ghost === true])
    expect(await who()).toEqual([[ADA, false]])
    expect(await who({ ghosts: true })).toHaveLength(2)
    // And another answer is refused, in words, rather than kept and ignored.
    const res = await call('PUT', '/sessions/umbra-next/rsvp', OLD, { intent: 'out' })
    expect(res.status).toBe(409)
    expect(await res.text()).toContain('You’re marked as not playing in this campaign.')
  })

  it("is still on the GM's roster, marked, and a bot is found and made one", async () => {
    const roster = (await (await call('GET', '/campaigns/umbra/members', GM)).json()) as Roster
    expect(ghosts(roster).sort()).toEqual([OLD, BOT])
    expect(roster.members.find(m => m.person.id === BOT)?.bot).toBe(true)
    expect(roster.members).toHaveLength(4)
    // Asked once per person: the answer is remembered.
    await call('GET', '/campaigns/umbra/members', GM)
    expect(asked.filter(id => id === BOT)).toHaveLength(1)
    expect(await playersOf(testEnv(), 'umbra')).toEqual([ADA])
  })

  it('holds no session up with an answer that no longer counts', async () => {
    const day = Math.floor(Date.now() / 1000) + 86_400
    await db(env)
      .insert(schema.sessions)
      .values({
        id: 'umbra-next',
        kind: 'campaign_session',
        campaignId: 'umbra',
        startsAt: day,
        endsAt: day + 3600
      })
    const state = async () =>
      (
        await db(env)
          .select()
          .from(schema.sessions)
          .where(eq(schema.sessions.id, 'umbra-next'))
          .get()
      )?.state
    const out = () => call('PUT', '/sessions/umbra-next/rsvp', ADA, { intent: 'out' })
    const ada = '/campaigns/umbra/members/' + ADA
    expect((await out()).status).toBe(200)
    expect(await state()).toBe('JEOPARDY')
    await call('PUT', ada, GM, { ghost: true })
    expect(await state()).not.toBe('JEOPARDY')
    // Back, as a GM even, their answer counts again; taken off, it doesn't.
    await call('PUT', ada, GM, { role: 'gm' })
    expect(await state()).toBe('JEOPARDY')
    await call('PUT', ada, GM, { role: 'player' })
    await db(env)
      .update(schema.sessions)
      .set({ startsAt: day - 90_000 })
    await call('DELETE', ada, GM, {})
    // Its start has passed with nobody deciding: a change of roster doesn't say it went ahead.
    expect(await state()).toBe('JEOPARDY')
    await db(env).update(schema.sessions).set({ startsAt: day })
    await call('PUT', '/campaigns/umbra/members/' + OLD, GM, { ghost: false })
    expect(await state()).not.toBe('JEOPARDY')
  })

  it('can be brought back, and a bot brought back stays back', async () => {
    await call('GET', '/campaigns/umbra/members', GM)
    for (const who of [OLD, BOT]) {
      const res = await call('PUT', `/campaigns/umbra/members/${who}`, GM, { ghost: false })
      expect(res.status).toBe(200)
    }
    const roster = (await (await call('GET', '/campaigns/umbra/members', GM)).json()) as Roster
    expect(ghosts(roster)).toEqual([])
    expect(await playersOf(testEnv(), 'umbra')).toEqual([ADA, OLD, BOT])
  })

  it('is set by whoever runs the campaign, never on a GM, and never by a player', async () => {
    expect((await call('PUT', `/campaigns/umbra/members/${ADA}`, GM, { ghost: true })).status).toBe(
      200
    )
    expect(await playersOf(testEnv(), 'umbra')).toEqual([])
    expect((await call('PUT', `/campaigns/umbra/members/${GM}`, GM, { ghost: true })).status).toBe(
      400
    )
    expect(
      (await call('PUT', `/campaigns/umbra/members/${OLD}`, ADA, { ghost: false })).status
    ).toBe(404)
  })

  it('made a GM stops being a ghost', async () => {
    expect((await call('PUT', `/campaigns/umbra/members/${OLD}`, GM, { role: 'gm' })).status).toBe(
      200
    )
    const roster = (await (await call('GET', '/campaigns/umbra/members', GM)).json()) as Roster
    expect(roster.members.find(m => m.person.id === OLD)).toMatchObject({
      role: 'gm',
      ghost: false
    })
  })

  it('shows as one on People, per campaign', async () => {
    const res = (await (await call('GET', '/me/people', GM)).json()) as {
      people: { person: { id: string }; bot: boolean; tables: { id: string; ghost: boolean }[] }[]
    }
    const of = (id: string) => res.people.find(p => p.person.id === id)!
    expect(of(OLD).tables).toEqual([expect.objectContaining({ id: 'umbra', ghost: true })])
    expect(of(BOT)).toMatchObject({ bot: true, tables: [expect.objectContaining({ ghost: true })] })
    expect(of(ADA).tables).toEqual([expect.objectContaining({ ghost: false })])
  })
})
