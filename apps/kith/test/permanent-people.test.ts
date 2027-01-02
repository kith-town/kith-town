import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { noteSeen } from '../src/circles/visits.ts'
import { openSession } from '@kithtown/worker/auth'
import { d1Sql } from '@kithtown/worker/d1'
import { issueLoginToken, readLoginToken } from '../src/console/cookies.ts'
import { onTodaysTables, testEnv } from './helpers.ts'
import { openKithSession, sessionFrom, SIGN_IN_TABLES } from '../src/console/session.ts'
import { InvalidSetting, putSetting } from '../src/console/settings.ts'
import { SETTING_KEYS } from '../src/db/settings.ts'
import { currentPerson, ensureUser, personOfDiscord, rememberUser } from '../src/db/users.ts'
import { ACCOUNT_ID, type DiscordId } from '../src/people.ts'
import type { Interaction } from '../src/discord/types.ts'
import { deleteUserData } from '../src/privacy/delete.ts'
import { PERSON_COLUMNS } from '../src/people-move.ts'

/**
 * Everybody keyed by a permanent id (#360): migration 0057 turns the ids of
 * before into them, and somebody new gets one from the start.
 */
const queries = (name: string) => env.TEST_MIGRATIONS.find(m => m.name.startsWith(name))!.queries
/** Tables 0057 also went through, dropped since (0088). */
const DROPPED =
  /(UPDATE|UPDATE OR IGNORE|DELETE FROM) `(interest_claims|game_days|pages|api_tokens|discord_tokens|circle_organisers)`/
const convert = () =>
  env.DB.batch(
    queries('0057_')
      .filter(query => !DROPPED.test(query))
      .map(query => env.DB.prepare(onTodaysTables(query)))
  )

const EMAIL = '0b6c8f0e-6f1e-4c39-9d0a-5a4f1c2b3d4e'
const BORN = '1c7d9f1f-7a2f-4d4a-8e1b-6b5a2d3c4e5f'
/** Signed in with Discord; never signed in; a game site's GM with no row; by email. */
const [ADA, CY, GM, BEA] = [
  '100000000000000001',
  '100000000000000002',
  '100000000000000003',
  `account:${EMAIL}`
]
/** Made a campaign on a site by email, never opened Kith; and somebody who deleted their data. */
const FAY = '2d8eaf20-8b30-4e5b-9f2c-7c6b3e4d5f60'
const GONE = '100000000000000007'
const NOW = new Date('2026-12-22T12:00:00Z')
const MERGED = '100000000000000009'

const all = async (sql: string) => (await env.DB.prepare(sql).all()).results
const one = async (sql: string) => (await env.DB.prepare(sql).first()) ?? undefined

const TABLES = [
  'audit_log',
  'publications',
  'jobs',
  'circle_settings',
  'site_backports',
  'circle_visits',
  'campaigns',
  'circles',
  'person_ids',
  'sign_in_sessions',
  'sign_in_accounts',
  'users'
]

beforeEach(async () => {
  for (const table of TABLES) await env.DB.prepare(`DELETE FROM ${table}`).run()
})

describe('the conversion', () => {
  beforeEach(async () => {
    // As the schema was before it: the release before's triggers.
    const triggers = queries('0054_').filter(query => query.includes('CREATE TRIGGER'))
    expect(triggers).toHaveLength(2)
    for (const trigger of triggers) await env.DB.prepare(onTodaysTables(trigger)).run()
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO sign_in_accounts (account_id, name, discord_id, created_at, updated_at)
         VALUES (?1, 'Bea', NULL, 1, 1), (?2, 'Ada', ?3, 1, 1)`
      ).bind(EMAIL, BORN, ADA),
      env.DB.prepare(
        `INSERT INTO users (person_id, discord_user_id, feed_token)
         VALUES (?1, ?1, 'feed-ada'), (?2, ?2, 'feed-cy'), (?3, NULL, 'feed-bea')`
      ).bind(ADA, CY, BEA),
      env.DB.prepare('INSERT INTO person_ids (old_id, user_id) VALUES (?, ?)').bind(MERGED, ADA),
      env.DB.prepare(
        "INSERT INTO circles (id, name, slug, owner_user_id) VALUES ('c1', 'Folk', 'folk', ?1), ('c2', 'My campaigns', 'tables-1', ?2), ('c3', 'Left', 'left', ?3), ('c4', 'My campaigns', 'tables-2', ?4)"
      ).bind(BEA, GM, GONE, `account:${FAY}`),
      env.DB.prepare(
        "INSERT INTO sign_in_accounts (account_id, name, created_at, updated_at) VALUES (?, 'Fay', 1, 1)"
      ).bind(FAY),
      env.DB.prepare(
        "INSERT INTO campaigns (id, circle_id, name, kind) VALUES ('t1', 'c2', 'One', 'run'), ('t2', 'c4', 'Two', 'run')"
      ),
      env.DB.prepare(
        "INSERT INTO site_backports (site, site_campaign_id, campaign_id, gm_user_id) VALUES ('duality-town', 's1', 't1', ?), ('duality-town', 's2', 't2', ?)"
      ).bind(GM, `account:${FAY}`),
      env.DB.prepare(
        "INSERT INTO circle_settings (circle_id, key, value) VALUES ('c1', 'discord.admin_user_id', json_quote(?))"
      ).bind(CY),
      env.DB.prepare(
        `INSERT INTO audit_log (id, actor_user_id, action, target_type, target_id, detail) VALUES
         ('a1', ?1, 'member.remove', 'campaign', 'c', json_object('userId', ?2, 'by', ?1)),
         ('a2', ?1, 'server.let-in', 'user', ?2, NULL)`
      ).bind(ADA, CY),
      env.DB.prepare(
        `INSERT INTO publications (id, surface, kind, target_id, state) VALUES
         ('discord:message:server-request:' || ?1 || '.c2:ask:dm:' || ?2, 'discord', 'message', 'server-request:' || ?1 || '.c2', 'published')`
      ).bind(CY, ADA),
      env.DB.prepare(
        `INSERT INTO jobs (id, kind, payload, idempotency_key, run_at, state) VALUES
         ('ask:' || ?1, 'ask', json_object('userId', ?1), 'ask:' || ?1, 1, 'done'),
         ('ask:' || ?2, 'ask', json_object('userId', ?2), 'ask:' || ?2, 1, 'pending')`
      ).bind(CY, ADA)
    ])
    // Merged before, with a finished job, a post and a visit under each id.
    for (const id of [MERGED, ADA])
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO jobs (id, kind, payload, idempotency_key, run_at, state) VALUES ('role:' || ?1, 'role', '{}', 'role:' || ?1, 1, 'done')"
        ).bind(id),
        env.DB.prepare(
          "INSERT INTO publications (id, surface, kind, target_id, state) VALUES ('discord:message:role:' || ?1, 'discord', 'message', 'role', 'published')"
        ).bind(id),
        env.DB.prepare(
          "INSERT INTO circle_visits (user_id, circle_id, seen_at) VALUES (?, 'c1', 1)"
        ).bind(id)
      ])
    await convert()
  })

  it('keeps one of what somebody merged has twice', async () => {
    expect(await all('SELECT user_id AS id FROM circle_visits')).toEqual([{ id: BORN }])
    const roles = await all("SELECT id FROM jobs WHERE kind = 'role'")
    expect(roles).toContainEqual({ id: `role:${BORN}` })
    expect(
      await one(`SELECT 1 AS n FROM publications WHERE id = 'discord:message:role:${BORN}'`)
    ).toEqual({ n: 1 })
  })

  it('gives everybody their sign-in account’s id, or a new one, and keeps their Discord', async () => {
    const people = await all(
      'SELECT person_id AS id, discord_user_id AS discord, feed_token AS feed FROM users'
    )
    const byDiscord = new Map(people.map(row => [row.discord, row]))
    expect(people).toHaveLength(5)
    expect(byDiscord.get(ADA)).toMatchObject({ id: BORN, feed: 'feed-ada' })
    expect(people).toContainEqual({ id: EMAIL, discord: null, feed: 'feed-bea' })
    expect(people).toContainEqual(expect.objectContaining({ id: FAY, discord: null }))
    // Whoever deleted their data is not made again.
    expect(byDiscord.has(GONE)).toBe(false)
    for (const discord of [CY, GM]) expect(byDiscord.get(discord)?.id).toMatch(ACCOUNT_ID)
    expect(new Set(people.map(row => row.id)).size).toBe(5)
  })

  it('finds everybody by who they were, somebody merged before too', async () => {
    expect(await currentPerson(env, ADA)).toBe(BORN)
    expect(await currentPerson(env, BEA)).toBe(EMAIL)
    expect(await currentPerson(env, MERGED)).toBe(BORN)
    expect(await currentPerson(env, GM)).toBe(await personOfDiscord(env, GM as DiscordId))
  })

  it('moves what is written down with them', async () => {
    const cy = await personOfDiscord(env, CY as DiscordId)
    const gm = await personOfDiscord(env, GM as DiscordId)
    expect(await all('SELECT owner_user_id AS owner FROM circles ORDER BY id')).toEqual([
      { owner: EMAIL },
      { owner: gm },
      { owner: GONE },
      { owner: FAY }
    ])
    expect(await all('SELECT gm_user_id AS gm FROM site_backports ORDER BY campaign_id')).toEqual([
      { gm },
      { gm: FAY }
    ])
    expect(await one('SELECT value FROM circle_settings')).toEqual({ value: JSON.stringify(cy) })
    expect(
      await all(
        'SELECT actor_user_id AS actor, target_id AS target, detail FROM audit_log ORDER BY id'
      )
    ).toEqual([
      { actor: BORN, target: 'c', detail: JSON.stringify({ userId: cy, by: BORN }) },
      { actor: BORN, target: cy, detail: null }
    ])
    expect(
      await one("SELECT id, target_id AS target FROM publications WHERE target_id <> 'role'")
    ).toEqual({
      id: `discord:message:server-request:${cy}.c2:ask:dm:${BORN}`,
      target: `server-request:${cy}.c2`
    })
    // One still to run keeps the id the queue holds it by.
    expect(
      await all(
        "SELECT id, idempotency_key AS key, payload FROM jobs WHERE kind = 'ask' ORDER BY state"
      )
    ).toEqual([
      { id: `ask:${cy}`, key: `ask:${cy}`, payload: JSON.stringify({ userId: cy }) },
      { id: `ask:${ADA}`, key: `ask:${ADA}`, payload: JSON.stringify({ userId: BORN }) }
    ])
  })

  it('leaves no trigger that would write a Discord id again', async () => {
    expect(
      await all(
        // `site_links`' own (0078) raise a number and write no id.
        "SELECT name FROM sqlite_master WHERE type = 'trigger' AND name NOT LIKE 'site_links_%'"
      )
    ).toEqual([])
  })
})

/** Made since the conversion, so never held an old id. */
const SINCE = [
  'survey_templates.user_id',
  'person_conduct.user_id',
  'person_availability.user_id',
  'blocks.user_id',
  'blocks.blocked_id',
  'stop_signs.gm_user_id',
  'unread_news.user_id',
  'unread_recaps.user_id',
  'push_devices.user_id',
  'named_invites.user_id',
  'played_again.made_by',
  'join_requests.user_id',
  'join_requests.decided_by',
  'site_links.gm_user_id',
  'wiki_pages.player_id',
  'wiki_pages.changed_by',
  'wiki_edits.person_id'
]

it('converts every column that names a person', () => {
  const sql = queries('0057_').join('\n')
  for (const [table, column] of PERSON_COLUMNS.filter(name => !SINCE.includes(name.join('.'))))
    expect(sql).toMatch(new RegExp(`UPDATE (OR IGNORE )?\`${table}\` SET \`${column}\` =`))
})

describe('somebody new', () => {
  const DEE = '100000000000000004' as DiscordId
  const dee = { id: DEE, username: 'dee', global_name: 'Dee' }

  it('gets an id of their own on Discord, which their sign-in account takes', async () => {
    const person = await rememberUser(env, dee)
    expect(person).toMatch(ACCOUNT_ID)
    expect(await rememberUser(env, dee)).toBe(person)
    const cookie = `kith_session=${await openKithSession(env, person, NOW)}`
    expect(await sessionFrom(env, cookie, NOW)).toEqual({ userId: person })
    expect(await one('SELECT account_id AS id FROM sign_in_accounts')).toEqual({ id: person })
  })

  it('is the account they already sign in with', async () => {
    await env.DB.prepare(
      "INSERT INTO sign_in_accounts (account_id, name, discord_id, created_at, updated_at) VALUES (?, 'Dee', ?, 1, 1)"
    )
      .bind(BORN, DEE)
      .run()
    expect(await rememberUser(env, dee)).toBe(BORN)
  })

  it('named by their Discord id before Kith met them stays one person', async () => {
    const named = await ensureUser(env, '100000000000000004')
    expect(named).toMatch(ACCOUNT_ID)
    expect(await ensureUser(env, '100000000000000004')).toBe(named)
    expect(await ensureUser(env, named)).toBe(named)
    expect(await rememberUser(env, dee)).toBe(named)
  })

  it('stays gone after deleting their data, though the click that did it came from a server', async () => {
    await env.DB.prepare(
      "INSERT INTO circles (id, name, slug, guild_id) VALUES ('c1', 'Folk', 'folk', 'g-1')"
    ).run()
    const click = {
      guild_id: 'g-1',
      member: { user: dee, roles: [] }
    } as unknown as Interaction
    await deleteUserData(env, await rememberUser(env, dee))
    await noteSeen(env, click, NOW)
    expect(await one('SELECT 1 FROM users')).toBeUndefined()
    expect(await one('SELECT 1 FROM circle_visits')).toBeUndefined()
    const person = await rememberUser(env, dee)
    await noteSeen(env, click, NOW)
    expect(await one('SELECT user_id, circle_id FROM circle_visits')).toEqual({
      user_id: person,
      circle_id: 'c1'
    })
  })

  it('takes back what outlived them, or was named by their Discord id alone', async () => {
    const before = await rememberUser(env, dee)
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO circles (id, name, slug, owner_user_id) VALUES ('c1', 'Folk', 'folk', ?), ('c2', 'My campaigns', 'tables-1', ?)"
      ).bind(before, CY),
      env.DB.prepare(
        `INSERT INTO audit_log (id, action, target_type, target_id, detail) VALUES
         ('a1', 'member.remove', 'campaign', 'c', json_object('userId', ?))`
      ).bind(before)
    ])
    await deleteUserData(env, before)
    expect(await all("SELECT owner_user_id AS owner FROM circles WHERE id = 'c1'")).toEqual([
      { owner: DEE }
    ])
    const after = await rememberUser(env, dee)
    expect(after).not.toBe(before)
    const cy = await ensureUser(env, CY)
    expect(await all('SELECT owner_user_id AS owner FROM circles ORDER BY id')).toEqual([
      { owner: after },
      { owner: cy }
    ])
    expect(await one('SELECT detail FROM audit_log')).toEqual({
      detail: JSON.stringify({ userId: after })
    })
  })

  it('has the name they signed up with, named by a site before they opened Kith', async () => {
    await env.DB.prepare(
      "INSERT INTO sign_in_accounts (account_id, name, created_at, updated_at) VALUES (?, 'Bea', 1, 1)"
    )
      .bind(EMAIL)
      .run()
    expect(await ensureUser(env, EMAIL)).toBe(EMAIL)
    expect(await one('SELECT global_name AS name, dm_state AS dm, bot FROM users')).toEqual({
      name: 'Bea',
      dm: 'closed',
      bot: 0
    })
  })

  it('is made on a first visit, and only once confirmed', async () => {
    await env.DB.prepare(
      "INSERT INTO sign_in_accounts (account_id, name, password_email, created_at, updated_at) VALUES (?, 'Bea', 'bea@example.com', 1, 1)"
    )
      .bind(EMAIL)
      .run()
    const token = await openSession(d1Sql(env.DB), EMAIL, NOW.getTime(), SIGN_IN_TABLES)
    await ensureUser(env, EMAIL)
    expect(await sessionFrom(env, `kith_session=${token}`, NOW)).toBeUndefined()
    await env.DB.prepare('UPDATE sign_in_accounts SET email_verified_at = 1').run()
    expect(await sessionFrom(env, `kith_session=${token}`, NOW)).toEqual({ userId: EMAIL })
  })

  it('signs in by a link made out to an id they had before', async () => {
    const person = await rememberUser(env, dee)
    const link = await issueLoginToken(testEnv(), DEE as string, NOW)
    expect(await readLoginToken(testEnv(), link, NOW)).toBe(person)
  })

  it('is never made of a setting that names nobody', async () => {
    const admin = (value: string) => putSetting(env, SETTING_KEYS.adminUserId, value, 'gm-1')
    await expect(admin('ada')).rejects.toThrow(InvalidSetting)
    await expect(admin(BORN)).rejects.toThrow(InvalidSetting)
    expect(await one('SELECT 1 FROM users')).toBeUndefined()
  })
})
