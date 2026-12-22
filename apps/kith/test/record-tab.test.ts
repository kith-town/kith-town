import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { resetSettings } from './reset-settings.ts'
import { api, as } from './helpers.ts'
import { bothIds } from './rows.ts'

/**
 * A table's Record tab: what it played and who came, and its open polls, for
 * whoever runs it and nobody else.
 */
const app = createApp()

type Roster = {
  members: { person: { id: string; name: string }; role: string; characterName: string | null }[]
}
type Plan = {
  id: string
  state: string
  nextStates: string[]
  runsCircle: boolean
  quorum: number | null
  gameId: string | null
  games: { id: string }[]
  discordChannelId: string | null
  roster: unknown[]
}

beforeEach(async () => {
  globalThis.fetch = (async () => Response.json({ roles: [] })) as typeof fetch
  for (const table of [
    'poll_responses',
    'poll_dates',
    'date_polls',
    'attendance',
    'sessions',
    'audit_log',
    'signups',
    'campaign_members',
    'campaigns',
    'games',
    'sign_in_sessions',
    'sign_in_accounts',
    'users',
    'circle_organisers'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
  await env.DB.prepare("UPDATE circles SET owner_user_id = 'owner-1' WHERE id = ?")
    .bind(FIRST_CIRCLE_ID)
    .run()
  await db(env)
    .insert(schema.circles)
    .values({ id: 'second', name: 'Second', slug: 'second' })
    .onConflictDoNothing()
  await env.DB.prepare(
    "UPDATE circles SET owner_user_id = 'owner-2', guild_id = NULL WHERE id = 'second'"
  ).run()
  for (const id of ['owner-1', 'owner-2', 'gm-1', 'p-1']) {
    await db(env)
      .insert(schema.users)
      .values({ ...bothIds(id), username: `u${id}`, feedToken: `t${id}` })
  }
  await db(env)
    .insert(schema.games)
    .values([
      { id: 'mothership', name: 'Mothership', circleId: FIRST_CIRCLE_ID },
      { id: 'theirs', name: 'Theirs', circleId: 'second' }
    ])
  await db(env)
    .insert(schema.campaigns)
    .values([
      {
        id: 'hollowmere',
        name: 'Hollowmere',
        kind: 'run',
        circleId: FIRST_CIRCLE_ID,
        state: 'FORMING'
      },
      { id: 'elsewhere', name: 'Elsewhere', kind: 'run', circleId: 'second', state: 'RUNNING' }
    ])
  await db(env)
    .insert(schema.campaignMembers)
    .values([
      { campaignId: 'hollowmere', userId: 'gm-1', role: 'gm' },
      { campaignId: 'hollowmere', userId: 'p-1', role: 'player' }
    ])
})

type TableRecord = {
  sessions: { number: number | null; came: number; missed: number }[]
  members: { userId: string; name: string; played: number }[]
  note: string | null
  polls: { pollId: string; dates: { yes: number; proposed: boolean }[] }[]
}

describe("a campaign's Record tab", () => {
  it("says there is nothing yet, to whoever runs it, and is nobody else's", async () => {
    const res = await api('GET', '/campaigns/hollowmere/record', await as('gm-1'))
    expect(res.status).toBe(200)
    const body = (await res.json()) as TableRecord
    expect(body.sessions).toEqual([])
    expect(body.note).toBeTruthy()
    for (const who of ['p-1', 'owner-2'])
      expect((await api('GET', '/campaigns/hollowmere/record', await as(who))).status).toBe(404)
  })

  it('names a member who has not played yet, never as a raw mention', async () => {
    const body = (await (
      await api('GET', '/campaigns/hollowmere/record', await as('gm-1'))
    ).json()) as TableRecord
    expect(body.members.length).toBeGreaterThan(0)
    for (const m of body.members) expect(m.name).not.toMatch(/^<@/)
  })

  it('shows what it played, newest first, who came, and its open polls', async () => {
    const now = Math.floor(Date.now() / 1000)
    for (const n of [1, 2]) {
      const startsAt = now - (30 - n) * 86_400
      await db(env)
        .insert(schema.sessions)
        .values({
          id: `h-${n}`,
          kind: 'campaign_session',
          campaignId: 'hollowmere',
          number: n,
          startsAt,
          endsAt: startsAt + 3600,
          state: 'PLAYED'
        })
      await db(env)
        .insert(schema.attendance)
        .values([
          {
            sessionId: `h-${n}`,
            userId: 'gm-1',
            intent: 'in',
            attended: 1,
            attendedSource: 'auto'
          },
          {
            sessionId: `h-${n}`,
            userId: 'p-1',
            intent: 'in',
            attended: n === 2 ? 0 : 1,
            attendedSource: 'auto'
          }
        ])
    }
    await db(env).insert(schema.datePolls).values({
      id: 'poll-1',
      campaignId: 'hollowmere',
      circleId: FIRST_CIRCLE_ID,
      winRule: 'min_players',
      winThreshold: 1,
      status: 'open'
    })
    await db(env)
      .insert(schema.pollDates)
      .values({ id: 'd-1', pollId: 'poll-1', startsAt: now + 86_400, endsAt: now + 90_000 })
    await db(env).insert(schema.pollResponses).values({ pollDateId: 'd-1', userId: 'p-1' })
    const body = (await (
      await api('GET', '/campaigns/hollowmere/record', await as('owner-1'))
    ).json()) as TableRecord
    expect(body.sessions.map(s => [s.number, s.came, s.missed])).toEqual([
      [2, 1, 1],
      [1, 2, 0]
    ])
    expect(body.polls).toEqual([
      expect.objectContaining({
        pollId: 'poll-1',
        dates: [expect.objectContaining({ yes: 1, proposed: true })]
      })
    ])
  })
})
