import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { resetSettings } from './reset-settings.ts'
import { makeGm } from './gm.ts'
import { api, as } from './helpers.ts'
import { bothIds } from './rows.ts'

/**
 * The dashboard's Circle page: a circle's GM and its people, read by its GM
 * (canAct) and nobody else.
 */
const app = createApp()

beforeEach(async () => {
  // Nothing here asks Discord.
  globalThis.fetch = (async () => new Response('unexpected', { status: 500 })) as typeof fetch
  for (const table of [
    'audit_log',
    'campaign_members',
    'campaigns',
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
    "UPDATE circles SET owner_user_id = NULL, guild_id = NULL WHERE id = 'second'"
  ).run()
  for (const id of ['owner-1', 'gm-1', 'p-1', 'org-2']) {
    await db(env)
      .insert(schema.users)
      .values({ ...bothIds(id), username: `u${id}`, feedToken: `t${id}` })
  }
  await makeGm(env, 'org-2', 'second')
  await db(env)
    .insert(schema.campaigns)
    .values([
      {
        id: 'hollowmere',
        name: 'Hollowmere',
        kind: 'run',
        circleId: FIRST_CIRCLE_ID,
        state: 'RUNNING'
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

type People = {
  owner: { id: string } | null
  people: { id: string; name: string }[]
}
const ids = (people: { id: string }[]) => people.map(p => p.id)

describe('the Circle page', () => {
  it('shows its GM and who sits in its campaigns, to its GM', async () => {
    const res = await api('GET', `/circles/${FIRST_CIRCLE_ID}/people`, await as('owner-1'))
    expect(res.status).toBe(200)
    const body = (await res.json()) as People
    expect(body.owner?.id).toBe('owner-1')
    expect(ids(body.people).sort()).toEqual(['gm-1', 'p-1'])
  })

  it("is nobody else's: a GM of one of its campaigns, a player, another circle's GM, a stranger", async () => {
    for (const who of ['gm-1', 'p-1', 'org-2']) {
      expect((await api('GET', `/circles/${FIRST_CIRCLE_ID}/people`, await as(who))).status).toBe(
        404
      )
    }
    expect((await api('GET', `/circles/${FIRST_CIRCLE_ID}/people`)).status).toBe(401)
    expect((await api('GET', '/circles/nowhere/people', await as('owner-1'))).status).toBe(404)
  })

  it('has no way to add or remove people who run it: Kith has only GM and player', async () => {
    const cookie = await as('owner-1')
    for (const method of ['PUT', 'DELETE']) {
      const res = await api(method, `/circles/${FIRST_CIRCLE_ID}/organisers/p-1`, cookie, {})
      expect(res.status).toBe(409)
      expect(await db(env).select().from(schema.circleOrganisers).all()).toEqual([])
    }
    const stranger = await api(
      'PUT',
      `/circles/${FIRST_CIRCLE_ID}/organisers/p-1`,
      await as('p-1'),
      {}
    )
    expect(stranger.status).toBe(404)
  })

  it('still answers the old organisers read, in its old shape, for old clients', async () => {
    const res = await api('GET', `/circles/${FIRST_CIRCLE_ID}/organisers`, await as('owner-1'))
    expect(res.status).toBe(200)
    const body = (await res.json()) as People & {
      organisers: unknown[]
      candidates: { id: string }[]
      role: boolean
    }
    expect(body.owner?.id).toBe('owner-1')
    expect(body.organisers).toEqual([])
    expect(ids(body.candidates).sort()).toEqual(['gm-1', 'p-1'])
    expect(body.role).toBe(false)
    expect(
      (await api('GET', `/circles/${FIRST_CIRCLE_ID}/organisers`, await as('p-1'))).status
    ).toBe(404)
  })

  it('grants nothing to a retired organiser row', async () => {
    await db(env)
      .insert(schema.circleOrganisers)
      .values({ circleId: FIRST_CIRCLE_ID, userId: 'p-1' })
    expect((await api('GET', `/circles/${FIRST_CIRCLE_ID}/people`, await as('p-1'))).status).toBe(
      404
    )
    const me = (await (await api('GET', '/me', await as('p-1'))).json()) as {
      circles: { id: string; role: string }[]
    }
    expect(me.circles.find(c => c.id === FIRST_CIRCLE_ID)?.role).toBe('member')
  })

  it('reads a big circle: more campaigns and people than D1 binds in one statement', async () => {
    const many = Array.from({ length: 220 }, (_, i) => `big-${String(i).padStart(3, '0')}`)
    for (let i = 0; i < many.length; i += 5) {
      const part = many.slice(i, i + 5)
      await db(env)
        .insert(schema.users)
        .values(part.map(id => ({ ...bothIds(id), username: id, feedToken: `t${id}` })))
      await db(env)
        .insert(schema.campaigns)
        .values(
          part.map(id => ({
            id,
            name: id,
            kind: 'run' as const,
            circleId: FIRST_CIRCLE_ID,
            state: 'RUNNING' as const
          }))
        )
      await db(env)
        .insert(schema.campaignMembers)
        .values(part.map(id => ({ campaignId: id, userId: id, role: 'player' as const })))
    }
    const res = await api('GET', `/circles/${FIRST_CIRCLE_ID}/people`, await as('owner-1'))
    expect(res.status).toBe(200)
    const body = (await res.json()) as People
    expect(ids(body.people).sort()).toEqual([...many, 'gm-1', 'p-1'])
  })
})
