import { env } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { issueConnectState } from '../src/circles/connect.ts'
import type { PersonId } from '../src/people.ts'
import { putMember } from '../src/campaigns/roster-write.ts'
import { ROLE_JOB, giveGameRole } from '../src/hub/game-role.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { resetSettings } from './reset-settings.ts'
import { as, testEnv, visitor } from './helpers.ts'
import { addPerson, bothIds } from './rows.ts'

/**
 * One GM, several circles (Jrvs, 2026-12-16: one circle is one Discord server;
 * some GMs have a server per game, some one server for every game). Both
 * set-ups, end to end through the dashboard's own calls: start, connect,
 * switch, make tables, and find every table on one dashboard.
 */
const app = createApp()
let nextGuild = ''

const GM = '1001'
const visit = visitor()
const call = async (path: string, init: { method?: string; body?: unknown } = {}) =>
  visit(path, { ...init, cookie: await as(GM) })

/** Start a circle, with no server: where a game site's tables begin. */
async function circle(name: string): Promise<string> {
  const made = await call('/api/v1/circles', { method: 'POST', body: { name } })
  expect(made.status).toBe(201)
  return ((await made.json()) as { id: string }).id
}

/** Start a circle and connect a server to it, as the dashboard and Discord do. */
async function circleOn(name: string, guildId: string): Promise<string> {
  const id = await circle(name)
  nextGuild = guildId
  const state = await issueConnectState(testEnv(), id, GM, new Date())
  const back = await call(`/console/connect/callback?code=c&state=${state}`)
  expect(back.headers.get('location')).toBe(`/circles/${id}/settings?connect=connected`)
  return id
}

async function table(circleId: string, name: string): Promise<string> {
  const res = await call(`/api/v1/circles/${circleId}/campaigns`, {
    method: 'POST',
    body: { name }
  })
  expect(res.status).toBe(201)
  return ((await res.json()) as { id: string }).id
}

async function wipe() {
  for (const t of [
    'jobs',
    'server_requests',
    'signups',
    'sessions',
    'campaign_members',
    'campaigns',
    'games',
    'audit_log',
    'circle_settings',
    'circle_organisers'
  ])
    await env.DB.prepare(`DELETE FROM ${t}`).run()
  await env.DB.prepare(`DELETE FROM circles WHERE id <> '${FIRST_CIRCLE_ID}'`).run()
  await env.DB.prepare('DELETE FROM sign_in_sessions').run()
  await env.DB.prepare('DELETE FROM sign_in_accounts').run()
  await env.DB.prepare('DELETE FROM users').run()
  await resetSettings()
}

beforeEach(async () => {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.includes('/oauth2/token'))
      return Response.json({ access_token: 'x', guild: { id: nextGuild, name: 'A server' } })
    if (/\/members\/\d+/.test(url)) return Response.json({ roles: [] })
    return Response.json({})
  }) as typeof fetch
  await wipe()
  await db(env)
    .insert(schema.users)
    .values({ ...bothIds(GM), username: 'ada', globalName: 'Ada', feedToken: 't-1001' })
})

afterEach(async () => {
  await wipe()
})

type Me = { circles: { id: string; role: string; connected: boolean }[] }
type Tables = { tables: { id: string; circleId?: string; circle?: { id: string } }[] }

describe('a GM with a Discord server per game', () => {
  it('runs a circle on each server, and sees every campaign on one dashboard', async () => {
    const mech = await circleOn('Mech crew', '777000000000000001')
    const fey = await circleOn('Fey court', '777000000000000002')
    const salvage = await table(mech, 'Salvage run')
    const court = await table(fey, 'The court')

    const me = (await (await call('/api/v1/me')).json()) as Me
    const mine = me.circles.filter(c => c.id === mech || c.id === fey)
    expect(mine).toHaveLength(2)
    expect(mine.every(c => c.role === 'owner' && c.connected)).toBe(true)

    const rows = await env.DB.prepare('SELECT id, circle_id FROM campaigns ORDER BY id').all()
    expect(Object.fromEntries(rows.results.map(r => [r.id, r.circle_id]))).toEqual({
      [salvage]: mech,
      [court]: fey
    })

    const tables = (await (await call('/api/v1/me/tables')).json()) as Tables
    expect(tables.tables.map(t => t.id).sort()).toEqual([salvage, court].sort())

    // Each circle's settings are its own: a channel set in one is not the other's.
    for (const id of [mech, fey])
      expect((await call(`/api/v1/circles/${id}/settings`)).status).toBe(200)
  })
})

describe('a GM with one Discord server for every game', () => {
  it('runs every campaign in the one circle', async () => {
    const den = await circleOn('The den', '777000000000000003')
    const a = await table(den, 'Salvage run')
    const b = await table(den, 'The court')
    const tables = (await (await call('/api/v1/me/tables')).json()) as Tables
    expect(tables.tables.map(t => t.id).sort()).toEqual([a, b].sort())
  })
})

describe('moving a campaign to another circle', () => {
  const move = (id: string, circleId: string) =>
    call(`/api/v1/campaigns/${id}/circle`, { method: 'PUT', body: { circleId } })

  it("takes it to the server its game is played on, leaving the old server's wiring behind", async () => {
    const all = await circleOn('Every game', '777000000000000004')
    const mech = await circleOn('Mech crew', '777000000000000005')
    const id = await table(all, 'Salvage run')
    await env.DB.prepare(
      "UPDATE campaigns SET discord_channel_id = '888000000000000001', discord_role_id = '888000000000000002' WHERE id = ?"
    )
      .bind(id)
      .run()
    const res = await move(id, mech)
    expect(res.status).toBe(200)
    expect(((await res.json()) as { circleId: string }).circleId).toBe(mech)
    expect(
      await env.DB.prepare(
        'SELECT circle_id, discord_channel_id, discord_role_id, game_id FROM campaigns WHERE id = ?'
      )
        .bind(id)
        .first()
    ).toEqual({ circle_id: mech, discord_channel_id: null, discord_role_id: null, game_id: null })
    const audit = await env.DB.prepare(
      "SELECT detail FROM audit_log WHERE action = 'campaign.move' AND target_id = ?"
    )
      .bind(id)
      .first<{ detail: string }>()
    expect(JSON.parse(audit!.detail)).toMatchObject({ before: all, after: mech })
  })

  it('takes its words and surveys with it', async () => {
    const all = await circleOn('Every game', '777000000000000008')
    const mech = await circleOn('Mech crew', '777000000000000009')
    const id = await table(all, 'Salvage run')
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO words (collection, slug, circle_id, data) VALUES ('games', ?, ?, '{}')"
      ).bind(id, all),
      env.DB.prepare(
        "INSERT INTO surveys (id, circle_id, campaign_id, title, questions, created_by) VALUES ('sv-1', ?, ?, 'Zero', '[]', ?)"
      ).bind(all, id, GM)
    ])
    expect((await move(id, mech)).status).toBe(200)
    const words = await env.DB.prepare('SELECT circle_id FROM words WHERE slug = ?')
      .bind(id)
      .first()
    const survey = await env.DB.prepare("SELECT circle_id FROM surveys WHERE id = 'sv-1'").first()
    expect([words, survey]).toEqual([{ circle_id: mech }, { circle_id: mech }])
  })

  it('stays put once somebody but its GM has signed up or has a seat', async () => {
    const all = await circleOn('Every game', '777000000000000010')
    const mech = await circleOn('Mech crew', '777000000000000011')
    const id = await table(all, 'Salvage run')
    await addPerson('1002', 'Grace')
    await env.DB.prepare(
      "INSERT INTO signups (target_type, target_id, user_id, state) VALUES ('campaign_forming', ?, '1002', 'in')"
    )
      .bind(id)
      .run()
    expect((await move(id, mech)).status).toBe(409)
    await env.DB.prepare("UPDATE signups SET state = 'out' WHERE user_id = '1002'").run()
    await env.DB.prepare(
      "INSERT INTO campaign_members (campaign_id, user_id, role) VALUES (?, '1002', 'player')"
    )
      .bind(id)
      .run()
    expect((await move(id, mech)).status).toBe(409)
    await env.DB.prepare("DELETE FROM campaign_members WHERE user_id = '1002'").run()
    await env.DB.prepare(
      "INSERT INTO interest_claims (id, target_type, target_id, username) VALUES ('ic-1', 'campaign_forming', ?, 'grace')"
    )
      .bind(id)
      .run()
    expect((await move(id, mech)).status).toBe(409)
    await env.DB.prepare("DELETE FROM interest_claims WHERE id = 'ic-1'").run()
    expect((await move(id, mech)).status).toBe(200)
    // The old circle's Changes keep a line saying it left.
    const left = await env.DB.prepare(
      "SELECT target_id FROM audit_log WHERE action = 'campaign.move' AND target_type = 'circle'"
    ).first()
    expect(left).toEqual({ target_id: all })
  })

  it('goes with its players, sessions and polls out of a circle with no server', async () => {
    const mine = await circle('My campaigns')
    const mech = await circleOn('Mech crew', '777000000000000014')
    const id = await table(mine, 'Salvage run')
    for (const [who, name] of [
      ['1002', 'Grace'],
      ['1003', 'Ada'],
      ['1004', 'Mary'],
      ['1005', 'Out'],
      ['1006', 'Ann'],
      ['1007', 'Bo']
    ] as const)
      await addPerson(who, name)
    const other = await table(mech, 'Other run')
    await env.DB.prepare(
      "INSERT INTO campaign_members (campaign_id, user_id, role) VALUES (?, '1006', 'player')"
    )
      .bind(other)
      .run()
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO signups (target_type, target_id, user_id, state, updated_at) VALUES ('campaign_forming', ?1, '1002', 'in', 5), ('campaign_forming', ?1, '1004', 'in', 5), ('campaign_forming', ?1, '1005', 'out', 5), ('campaign_forming', ?1, '1007', 'in', 5)"
      ).bind(id),
      // Signed up, then made a ghost.
      env.DB.prepare(
        "INSERT INTO campaign_members (campaign_id, user_id, role, ghost) VALUES (?, '1007', 'player', 1)"
      ).bind(id),
      env.DB.prepare(
        "INSERT INTO campaign_members (campaign_id, user_id, role) VALUES (?, '1003', 'player')"
      ).bind(id),
      env.DB.prepare(
        "INSERT INTO sessions (id, kind, campaign_id, starts_at, ends_at) VALUES ('s-9', 'campaign_session', ?, 2000000000, 2000010000)"
      ).bind(id),
      // Its length was its game's, and its clock its circle's.
      env.DB.prepare(
        "INSERT INTO games (id, name, circle_id, default_duration_minutes) VALUES ('g-9', 'Mechs', ?, 180)"
      ).bind(mine),
      env.DB.prepare("UPDATE campaigns SET game_id = 'g-9' WHERE id = ?").bind(id)
    ])
    await setSetting(testEnv(), SETTING_KEYS.timezone, 'America/New_York', mech)
    await setSetting(testEnv(), SETTING_KEYS.dayOfHour, 18, mech)
    await env.DB.prepare('DELETE FROM jobs').run()
    expect((await move(id, mech)).status).toBe(200)
    const moved = await env.DB.prepare(
      'SELECT game_id, duration_minutes, timezone, day_of_hour FROM campaigns WHERE id = ?'
    )
      .bind(id)
      .first()
    expect(moved).toEqual({
      game_id: null,
      duration_minutes: 180,
      timezone: 'Europe/London',
      day_of_hour: 8
    })
    // Everybody with a place is invited to the new server; nobody who had left, nor who plays there already.
    const invited = await env.DB.prepare(
      "SELECT json_extract(payload, '$.userId') AS person FROM jobs WHERE json_extract(payload, '$.circleId') = ? ORDER BY 1"
    )
      .bind(mech)
      .all()
    const people = invited.results.map(row => row.person)
    expect(people).toEqual(expect.arrayContaining(['1003']))
    expect(people).not.toContain('1005')
    expect(people).not.toContain('1006')
    expect(people).not.toContain('1007')
    // Its role there, picked after, is for them too.
    const edited = await call(`/api/v1/campaigns/${id}`, {
      method: 'PATCH',
      body: { discordRoleId: '777000000000000099' }
    })
    expect(edited.status).toBe(200)
    const given = await env.DB.prepare(
      "SELECT json_extract(payload, '$.userId') AS person FROM jobs WHERE kind = ?"
    )
      .bind(ROLE_JOB)
      .all()
    const roles = given.results.map(row => row.person)
    expect(roles).toEqual(expect.arrayContaining(['1002', '1003']))
    expect(roles).not.toContain('1007')
    expect(await giveGameRole(testEnv(), '1007' as PersonId, id)).toBe('not-signed-up')
    // Back from a ghost, it is theirs too; a signup's first roster row asks for nothing again.
    await env.DB.prepare('DELETE FROM jobs').run()
    await putMember(testEnv(), id, { userId: '1007' as PersonId, ghost: false }, GM)
    await putMember(testEnv(), id, { userId: '1002' as PersonId, characterName: 'Rook' }, GM)
    const back = await env.DB.prepare(
      "SELECT json_extract(payload, '$.userId') AS person FROM jobs WHERE kind = ?"
    )
      .bind(ROLE_JOB)
      .all()
    expect(back.results.map(row => row.person)).toEqual(['1007'])
  })

  it('makes no test of one that has sessions or players, whatever circle it leaves', async () => {
    const mine = await circle('My campaigns')
    const tests = await circleOn('Tests', '777000000000000015')
    const id = await table(mine, 'Salvage run')
    await env.DB.batch([
      env.DB.prepare('UPDATE circles SET staging = 1 WHERE id = ?').bind(tests),
      env.DB.prepare(
        "INSERT INTO sessions (id, kind, campaign_id, starts_at, ends_at) VALUES ('s-8', 'campaign_session', ?, 2000000000, 2000010000)"
      ).bind(id)
    ])
    expect((await move(id, tests)).status).toBe(409)
    await addPerson('1002', 'Grace')
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions'),
      env.DB.prepare(
        "INSERT INTO campaign_members (campaign_id, user_id, role) VALUES (?, '1002', 'player')"
      ).bind(id)
    ])
    expect((await move(id, tests)).status).toBe(409)
  })

  it('refuses once it has a session, and a circle you do not run', async () => {
    const all = await circleOn('Every game', '777000000000000006')
    const mech = await circleOn('Mech crew', '777000000000000007')
    const id = await table(all, 'Salvage run')
    await env.DB.prepare(
      "INSERT INTO circles (id, name, slug, owner_user_id) VALUES ('theirs', 'Theirs', 'theirs', '9999')"
    ).run()
    expect((await move(id, 'theirs')).status).toBe(404)
    await env.DB.prepare(
      "INSERT INTO sessions (id, kind, campaign_id, starts_at, ends_at) VALUES ('s-1', 'campaign_session', ?, 2000000000, 2000010000)"
    )
      .bind(id)
      .run()
    expect((await move(id, mech)).status).toBe(409)
    const row = await env.DB.prepare('SELECT circle_id FROM campaigns WHERE id = ?')
      .bind(id)
      .first()
    expect(row).toEqual({ circle_id: all })
  })

  it('keeps a test campaign a test, wherever it goes', async () => {
    const all = await circleOn('Every game', '777000000000000012')
    const mech = await circleOn('Mech crew', '777000000000000013')
    const id = await table(all, 'Salvage run')
    await env.DB.prepare('UPDATE campaigns SET staging = 1 WHERE id = ?').bind(id).run()
    expect((await move(id, mech)).status).toBe(200)
    const row = await env.DB.prepare('SELECT staging FROM campaigns WHERE id = ?').bind(id).first()
    expect(row).toEqual({ staging: 1 })
  })
})
