import { usersToWrite } from '../src/db/people-tables.ts'
import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { canAct } from '../src/hub/visibility.ts'
import { resetSettings } from './reset-settings.ts'
import { makeGm } from './gm.ts'
import { bothIds } from './rows.ts'

/**
 * `canAct`, the one rule for who may run a circle: its GM (the owner) and,
 * for one campaign, that campaign's GMs. Kith has no role between GM and player.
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
  await makeGm(env, null, 'second')
  await makeGm(env, 'owner-1', FIRST)
  await db(env)
    .insert(usersToWrite)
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
