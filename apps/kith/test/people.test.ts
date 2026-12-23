import { signedIn } from './sign-in.ts'
import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { SESSION_COOKIE } from '../src/console/cookies.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { resetSettings } from './reset-settings.ts'
import { testEnv } from './helpers.ts'
import { bothIds } from './rows.ts'

/** The dashboard's People: everybody at the tables you run, and only those tables. */
const app = createApp()
const GM = '100000000000000001'
const ADA = '100000000000000002'
const BEA = '100000000000000003'
const OTHER_GM = '100000000000000004'
const HOUR = 3600

async function people(who: string) {
  const cookie = `${SESSION_COOKIE}=${await signedIn(testEnv(), who, new Date())}`
  return app.fetch(
    new Request('https://kith.test/api/v1/me/people', { headers: { cookie } }),
    testEnv()
  )
}

type Row = {
  person: { id: string; name: string }
  tables: { id: string; role: string; signedUp: boolean }[]
  played: number
  attended: number
  lastOut: { sessionId: string; note: string | null } | null
  dms: string
  botDms: boolean
  characters: string[]
}

beforeEach(async () => {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (/\/members\/\d+/.test(url)) return Response.json({ roles: [] })
    return new Response('unexpected', { status: 500 })
  }) as typeof fetch
  for (const table of [
    'attendance',
    'sessions',
    'signups',
    'server_requests',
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
    .insert(schema.users)
    .values(
      [GM, ADA, BEA, OTHER_GM].map((id, i) => ({
        ...bothIds(id),
        username: `u${i}`,
        globalName: ['Gale', 'Ada', 'Bea', 'Oz'][i]!,
        feedToken: `t${i}`
      }))
    )
  await db(env)
    .insert(schema.campaigns)
    .values([
      { id: 'umbra', name: 'Umbra', kind: 'run', state: 'RUNNING', circleId: FIRST_CIRCLE_ID },
      { id: 'rust', name: 'Rust', kind: 'run', state: 'RUNNING', circleId: FIRST_CIRCLE_ID }
    ])
  await db(env)
    .insert(schema.campaignMembers)
    .values([
      { campaignId: 'umbra', userId: GM, role: 'gm' },
      { campaignId: 'umbra', userId: ADA, role: 'player', characterName: 'Thessaly' },
      { campaignId: 'rust', userId: OTHER_GM, role: 'gm' },
      { campaignId: 'rust', userId: BEA, role: 'player' },
      { campaignId: 'rust', userId: ADA, role: 'player', characterName: 'Quill' }
    ])
  const past = Math.floor(Date.now() / 1000) - 7 * 24 * HOUR
  await db(env)
    .insert(schema.sessions)
    .values([
      {
        id: 'u1',
        kind: 'campaign_session',
        campaignId: 'umbra',
        startsAt: past,
        endsAt: past + HOUR,
        state: 'PLAYED'
      },
      {
        id: 'r1',
        kind: 'campaign_session',
        campaignId: 'rust',
        startsAt: past + HOUR,
        endsAt: past + 2 * HOUR,
        state: 'PLAYED'
      }
    ])
  await db(env)
    .insert(schema.attendance)
    .values([
      { sessionId: 'u1', userId: ADA, intent: 'out', attended: 0, note: 'work trip' },
      { sessionId: 'r1', userId: ADA, intent: 'out', attended: 0, note: 'elsewhere' }
    ])
  await env.DB.prepare(`UPDATE campaign_members SET joined_at = ${past - HOUR}`).run()
  await env.DB.prepare(`UPDATE users SET dm_state = 'closed' WHERE discord_id = '${ADA}'`).run()
})

describe('People', () => {
  it('lists everybody in your campaigns, counted from your campaigns only', async () => {
    const res = await people(GM)
    expect(res.status).toBe(200)
    const { people: rows } = (await res.json()) as { people: Row[] }
    expect(rows.map(r => r.person.name)).toEqual(['Ada', 'Gale'])
    const ada = rows[0]!
    expect(ada.tables).toEqual([
      { id: 'umbra', name: 'Umbra', role: 'player', ghost: false, signedUp: false }
    ])
    expect(ada.characters).toEqual(['Thessaly'])
    expect([ada.played, ada.attended]).toEqual([1, 0])
    expect(ada.lastOut).toMatchObject({ sessionId: 'u1', note: 'work trip' })
    expect(ada.dms).toBe('closed')
    expect(ada.botDms).toBe(true)
  })

  it('lists who has signed up to one still forming, and nobody still waiting for a place', async () => {
    await db(env).insert(schema.campaigns).values({
      id: 'tide',
      name: 'Tide',
      kind: 'run',
      state: 'FORMING',
      circleId: FIRST_CIRCLE_ID
    })
    await db(env)
      .insert(schema.campaignMembers)
      .values([
        { campaignId: 'tide', userId: GM, role: 'gm' },
        { campaignId: 'tide', userId: ADA, role: 'player' }
      ])
    const signup = { targetType: 'campaign_forming' as const, targetId: 'tide' }
    await db(env)
      .insert(schema.signups)
      .values([
        // Seated already: once, by the seat.
        { ...signup, userId: ADA, state: 'in', position: 1 },
        { ...signup, userId: BEA, state: 'in', position: 2, characterName: 'Moss' },
        { ...signup, userId: OTHER_GM, state: 'waitlisted', position: 3 }
      ])
    const { people: rows } = (await (await people(GM)).json()) as { people: Row[] }
    expect(rows.map(r => r.person.name)).toEqual(['Ada', 'Bea', 'Gale'])
    expect(rows[0]!.tables.map(t => [t.id, t.signedUp])).toEqual([
      ['tide', false],
      ['umbra', false]
    ])
    expect(rows[1]).toMatchObject({
      tables: [{ id: 'tide', role: 'player', signedUp: true }],
      characters: ['Moss'],
      played: 0
    })
    // Still at the server's door: no place there, so starting it wouldn't seat them.
    await env.DB.prepare(
      `INSERT INTO server_requests (user_id, circle_id, state) SELECT user_id, '${FIRST_CIRCLE_ID}', 'pending' FROM signups WHERE position = 2`
    ).run()
    const { people: later } = (await (await people(GM)).json()) as { people: Row[] }
    expect(later.map(r => r.person.name)).toEqual(['Ada', 'Gale'])
  })

  it('is empty for somebody who runs nothing', async () => {
    expect(await (await people(BEA)).json()).toEqual({ people: [] })
  })
})

describe('Download my data', () => {
  it('is everything about you, less your credentials', async () => {
    await env.DB.prepare(
      `INSERT INTO api_tokens (id, user_id, name, hash) VALUES ('tok1', '${ADA}', 'obs', 'secret-hash')`
    ).run()
    const cookie = `${SESSION_COOKIE}=${await signedIn(testEnv(), ADA, new Date())}`
    const res = await app.fetch(
      new Request('https://kith.test/api/v1/me/data', { headers: { cookie } }),
      testEnv()
    )
    expect(res.status).toBe(200)
    expect(res.headers.get('content-disposition')).toContain('attachment')
    const body = await res.text()
    const data = JSON.parse(body) as {
      user: { discordId: string }
      seats: unknown[]
      attendance: unknown[]
      apiTokens: { name: string }[]
      signIn: { sessionsExpireAt: number[] } | null
    }
    expect(data.user.discordId).toBe(ADA)
    // The sign-in this request came with, but never a session's id (its hash).
    expect(data.signIn?.sessionsExpireAt).toHaveLength(1)
    const ids = await env.DB.prepare('SELECT id FROM sign_in_sessions').all<{ id: string }>()
    for (const { id } of ids.results) expect(body).not.toContain(id)
    expect(data.seats).toHaveLength(2)
    expect(data.attendance).toHaveLength(2)
    expect(data.apiTokens).toEqual([expect.objectContaining({ name: 'obs' })])
    expect(body).not.toContain('secret-hash')
    expect(body).not.toContain('"t1"')
  })

  it('asks you to sign in first', async () => {
    expect(
      (await app.fetch(new Request('https://kith.test/api/v1/me/data'), testEnv())).status
    ).toBe(401)
  })
})
