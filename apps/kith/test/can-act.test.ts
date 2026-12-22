import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { canAct, isAdministered } from '../src/hub/visibility.ts'
import { resetSettings } from './reset-settings.ts'
import { makeGm } from './gm.ts'
import { bothIds } from './rows.ts'

/**
 * `canAct`, the one rule for who may run a circle: its GM (the owner) and,
 * for one campaign, that campaign's GMs. Kith has no role between GM and
 * player, so a retired organiser row grants nothing.
 */
const FIRST = FIRST_CIRCLE_ID

beforeEach(async () => {
  for (const table of ['campaign_members', 'campaigns', 'users']) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
  await db(env)
    .insert(schema.circles)
    .values({ id: 'second', name: 'Second', slug: 'second' })
    .onConflictDoNothing()
  await env.DB.prepare('DELETE FROM circle_organisers').run()
  await makeGm(env, null, 'second')
  await makeGm(env, 'owner-1', FIRST)
  await db(env)
    .insert(schema.users)
    .values({ ...bothIds('gm-1'), feedToken: 't-gm' })
  await db(env)
    .insert(schema.campaigns)
    .values({ id: 'c1', name: 'One', kind: 'run', circleId: FIRST })
  await db(env)
    .insert(schema.campaigns)
    .values({ id: 'c2', name: 'Two', kind: 'run', circleId: FIRST })
  await db(env)
    .insert(schema.campaignMembers)
    .values({ campaignId: 'c1', userId: 'gm-1', role: 'gm' })
})

describe('canAct', () => {
  it("lets the circle's GM run it", async () => {
    expect(await canAct(env, 'owner-1', { circleId: FIRST })).toBe(true)
  })

  it('grants nothing to a retired organiser row', async () => {
    await db(env).insert(schema.circleOrganisers).values({ circleId: FIRST, userId: 'org-1' })
    expect(await canAct(env, 'org-1', { circleId: FIRST })).toBe(false)
  })

  it('lets a GM act on their own campaign, and no other', async () => {
    expect(await canAct(env, 'gm-1', { circleId: FIRST, campaignId: 'c1' })).toBe(true)
    expect(await canAct(env, 'gm-1', { circleId: FIRST, campaignId: 'c2' })).toBe(false)
    expect(await canAct(env, 'gm-1', { circleId: FIRST })).toBe(false)
  })

  it("keeps one circle's GM out of another", async () => {
    expect(await canAct(env, 'owner-1', { circleId: 'second' })).toBe(false)
  })

  it('refuses somebody not signed in', async () => {
    expect(await canAct(env, undefined, { circleId: FIRST })).toBe(false)
  })
})

describe('isAdministered', () => {
  it('is whether the circle has a GM', async () => {
    expect(await isAdministered(env, FIRST)).toBe(true)
    expect(await isAdministered(env, 'second')).toBe(false)
    await makeGm(env, 'org-2', 'second')
    expect(await isAdministered(env, 'second')).toBe(true)
  })
})

describe('migration 0049', () => {
  const promote = async () => {
    const migration = env.TEST_MIGRATIONS.find(m => m.name.startsWith('0049_'))
    if (!migration) throw new Error('no migration 0049')
    for (const query of migration.queries) await env.DB.prepare(query).run()
  }
  const ownerOf = async (id: string) =>
    (
      await env.DB.prepare('SELECT owner_user_id AS owner FROM circles WHERE id = ?')
        .bind(id)
        .first<{ owner: string | null }>()
    )?.owner

  it("makes a circle's first organiser who still has an account its GM when it has none", async () => {
    await db(env)
      .insert(schema.users)
      .values([
        { ...bothIds('first'), feedToken: 't-first' },
        { ...bothIds('later'), feedToken: 't-later' }
      ])
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO circle_organisers (circle_id, user_id, created_at) VALUES ('second', 'gone', 50)"
      ),
      env.DB.prepare(
        "INSERT INTO circle_organisers (circle_id, user_id, created_at) VALUES ('second', 'later', 200)"
      ),
      env.DB.prepare(
        "INSERT INTO circle_organisers (circle_id, user_id, created_at) VALUES ('second', 'first', 100)"
      )
    ])
    await promote()
    expect(await ownerOf('second')).toBe('first')
    expect(await canAct(env, 'first', { circleId: 'second' })).toBe(true)
    expect(await canAct(env, 'later', { circleId: 'second' })).toBe(false)
  })

  it('leaves a circle that has a GM, and one with nobody listed', async () => {
    await env.DB.prepare(
      "INSERT INTO circle_organisers (circle_id, user_id) VALUES ('kith', 'someone')"
    ).run()
    await promote()
    expect(await ownerOf(FIRST)).toBe('owner-1')
    expect(await ownerOf('second')).toBeNull()
  })
})
