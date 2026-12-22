import { personOfDiscord } from '../src/db/users.ts'
import { env } from 'cloudflare:test'
import type { DiscordId } from '../src/people.ts'
import { asc, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { resetSettings } from './reset-settings.ts'
import { makeGm } from './gm.ts'
import { api, as } from './helpers.ts'
import { addCampaign, bothIds } from './rows.ts'

/**
 * Rosters and games, entered from the dashboard the same way everything else
 * is: through a domain function, with the audit row in the same batch.
 */
const app = createApp()
const NOW = new Date('2026-09-14T12:00:00Z')
const seconds = Math.floor(NOW.getTime() / 1000)
const ORGANISER_ROLE = 'role-organiser'
const CAMPAIGN = 'age-of-umbra'
/** Somebody Kith has never seen: a Discord id, which is a long number. */
const STRANGER = '200200200200200200' as DiscordId
/** Whom they are on Kith, once added. */
const stranger = () => personOfDiscord(env, STRANGER)

let roles = [ORGANISER_ROLE]

const send = async (method: string, path: string, body?: unknown) =>
  api(method, path, await as('1001'), body)

const member = (userId: string, body: unknown = {}) =>
  send('PUT', `/campaigns/${CAMPAIGN}/members/${userId}`, body)
const games = `/circles/${FIRST_CIRCLE_ID}/games`

function audit() {
  return db(env).select().from(schema.auditLog).orderBy(asc(schema.auditLog.createdAt)).all()
}

function members() {
  return db(env).select().from(schema.campaignMembers).all()
}

beforeEach(async () => {
  roles = [ORGANISER_ROLE]
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.includes('/members/')) return Response.json({ roles })
    return new Response('unexpected', { status: 500 })
  }) as typeof fetch

  for (const table of [
    'audit_log',
    'attendance',
    'campaign_members',
    'sessions',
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
  await makeGm(env, '1001')
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await db(env)
    .insert(schema.users)
    .values({ ...bothIds('1001'), username: 'ada', feedToken: 't' })
  await addCampaign(CAMPAIGN)
})

describe('the roster', () => {
  it('adds somebody Kith has never seen, and learns nothing it was not told', async () => {
    const response = await member(STRANGER, { role: 'gm', characterName: 'The GM' })

    expect(response.status).toBe(200)
    expect(await members()).toMatchObject([
      { userId: await stranger(), role: 'gm', characterName: 'The GM' }
    ])

    // A person can be put on a roster before they have clicked anything. The row
    // is made with no names in it — those are a cache Kith fills in when they
    // first speak to it.
    const user = await db(env)
      .select()
      .from(schema.users)
      .where(eq(schema.users.discordId, STRANGER))
      .get()
    expect(user).toMatchObject({ username: null, globalName: null })
    expect(user?.feedToken).toMatch(/^[0-9a-v]{32}$/)
  })

  it('edits a member without rewriting when they joined', async () => {
    await member(STRANGER, { role: 'player' })
    const joinedAt = (await members())[0]?.joinedAt

    await member(STRANGER, { role: 'gm' })

    const [row] = await members()
    expect(row).toMatchObject({ role: 'gm' })
    expect(row?.joinedAt).toBe(joinedAt)
  })

  it('logs an add and an edit as different things', async () => {
    await member(STRANGER, { role: 'player' })
    await member(STRANGER, { role: 'gm' })

    expect((await audit()).map(row => row.action)).toEqual(['member.add', 'member.update'])
    expect((await audit())[1]).toMatchObject({
      detail: { userId: await stranger(), before: { role: 'player' }, after: { role: 'gm' } }
    })
  })

  it('removes somebody, and keeps what they already answered', async () => {
    await member(STRANGER)
    await db(env)
      .insert(schema.sessions)
      .values({
        id: 's1',
        kind: 'campaign_session',
        campaignId: CAMPAIGN,
        startsAt: seconds,
        endsAt: seconds + 3600
      })
    await db(env)
      .insert(schema.attendance)
      .values({ sessionId: 's1', userId: await stranger(), intent: 'in' })

    await send('DELETE', `/campaigns/${CAMPAIGN}/members/${await stranger()}`, {})

    expect(await members()).toEqual([])
    // Leaving the roster is not the same as never having been on it: they said
    // they were coming, and that is still true of them.
    expect(await db(env).select().from(schema.attendance).all()).toHaveLength(1)
  })

  it('removing somebody who is not there is not history', async () => {
    const response = await send('DELETE', `/campaigns/${CAMPAIGN}/members/999999999999999999`, {})

    expect(response.status).toBe(200)
    expect(await audit()).toEqual([])
    // Somebody who signed up by email: a longer id, and nobody here either.
    const byEmail = `/campaigns/${CAMPAIGN}/members/account:${crypto.randomUUID()}`
    expect((await send('DELETE', byEmail, {})).status).toBe(response.status)
  })

  it("refuses somebody who isn't a Discord id, and a campaign that isn't there", async () => {
    expect((await member('not-a-person')).status).toBe(400)
    expect((await send('PUT', `/campaigns/nope/members/${STRANGER}`, {})).status).toBe(404)
    expect(await members()).toEqual([])
  })

  it('refuses a role that is not one of the two', async () => {
    // There is no CHECK behind this column. "OWNER" used to be stored happily.
    const response = await member(STRANGER, { role: 'OWNER' })

    expect(response.status).toBe(400)
    expect(await members()).toEqual([])
  })

  it('records a removal and the removal itself together', async () => {
    await member(STRANGER, { role: 'gm' })
    // Another GM, or it would be the last one and stay.
    await member('444444444444444444', { role: 'gm' })
    await env.DB.prepare('DELETE FROM audit_log').run()

    await send('DELETE', `/campaigns/${CAMPAIGN}/members/${await stranger()}`, {})

    // Removing somebody and then failing to record it is the one outcome the
    // log cannot be read around afterwards, so the two go in one batch.
    expect(await audit()).toMatchObject([
      { action: 'member.remove', detail: { userId: await stranger(), before: { role: 'gm' } } }
    ])
  })

  it('reads back with the cached names beside the ids', async () => {
    await member('1001', { role: 'gm' })

    const body = (await (await send('GET', `/campaigns/${CAMPAIGN}/members`)).json()) as {
      members: { person: { id: string; name: string }; role: string }[]
    }
    expect(body.members).toMatchObject([{ person: { id: '1001', name: 'ada' }, role: 'gm' }])
  })
})

describe('games', () => {
  it('creates one at an id derived from the name', async () => {
    const response = await send('POST', games, {
      name: 'Mörk Borg',
      minPlayers: 3,
      maxPlayers: 5,
      defaultDurationMinutes: 240
    })

    expect(response.status).toBe(201)
    expect(await db(env).select().from(schema.games).get()).toMatchObject({
      id: 'm-rk-borg',
      name: 'Mörk Borg',
      maxPlayers: 5
    })
    expect((await audit()).map(row => row.action)).toEqual(['game.create'])
  })

  it('edits one at the id it has', async () => {
    await send('POST', games, { name: 'Twilight Imperium', maxPlayers: 6 })
    const [game] = await db(env).select().from(schema.games).all()
    await send('PUT', `${games}/${game?.id}`, { name: 'Twilight Imperium', maxPlayers: 8 })

    expect(await db(env).select().from(schema.games).get()).toMatchObject({ maxPlayers: 8 })
    expect((await audit()).map(row => row.action)).toEqual(['game.create', 'game.update'])
  })

  it('refuses a game that needs more players than it seats', async () => {
    const response = await send('POST', games, { name: 'Impossible', minPlayers: 6, maxPlayers: 5 })

    // The CHECK says this too. Saying it here as well turns a constraint failure
    // into a sentence somebody can act on.
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({
      error: { message: expect.stringContaining('more players than it seats') }
    })
    expect(await audit()).toEqual([])
  })

  it('refuses a nameless game and a nonsense count', async () => {
    expect((await send('POST', games, { name: '  ' })).status).toBe(400)
    expect((await send('POST', games, { name: 'X', minPlayers: 0 })).status).toBe(400)
    // No name at all used to be a 500 on create.
    expect((await send('POST', games, { minPlayers: 3 })).status).toBe(400)
    expect(await db(env).select().from(schema.games).all()).toEqual([])
  })
})

describe('all of it is for whoever runs the circle', () => {
  it('answers everybody else as though there were nothing there', async () => {
    roles = []
    await makeGm(env, null)

    for (const [method, path, body] of [
      ['GET', `/campaigns/${CAMPAIGN}/members`, undefined],
      ['PUT', `/campaigns/${CAMPAIGN}/members/${STRANGER}`, {}],
      ['DELETE', `/campaigns/${CAMPAIGN}/members/${STRANGER}`, {}],
      ['POST', games, { name: 'X' }]
    ] as const) {
      expect((await send(method, path, body)).status, path).toBe(404)
    }
  })
})
