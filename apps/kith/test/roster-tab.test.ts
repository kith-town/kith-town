import { env } from 'cloudflare:test'
import type { DiscordId } from '../src/people.ts'
import { personOfDiscord } from '../src/db/users.ts'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { resetSettings } from './reset-settings.ts'
import { api, as } from './helpers.ts'
import { bothIds } from './rows.ts'

/**
 * A table's Party tab: who is on it, changed by its GMs and whoever runs its
 * circle, and nobody else; a GM can't take away their own say over it.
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

describe("a campaign's Party tab", () => {
  const ids = (r: Roster) => r.members.map(m => `${m.person.id}:${m.role}`)

  it('shows who is on it to its GM and its circle, and to nobody else', async () => {
    const res = await api('GET', '/campaigns/hollowmere/members', await as('gm-1'))
    expect(ids((await res.json()) as Roster)).toEqual(['gm-1:gm', 'p-1:player'])
    expect((await api('GET', '/campaigns/hollowmere/members', await as('owner-1'))).status).toBe(
      200
    )
    for (const who of ['p-1', 'owner-2']) {
      expect((await api('GET', '/campaigns/hollowmere/members', await as(who))).status).toBe(404)
      expect(
        (await api('PUT', '/campaigns/hollowmere/members/owner-2', await as(who), {})).status
      ).toBe(404)
      expect(
        (await api('DELETE', '/campaigns/hollowmere/members/p-1', await as(who), {})).status
      ).toBe(404)
    }
  })

  it('adds anybody by Discord id, changes a role and a character, and logs each under who did it', async () => {
    const cookie = await as('gm-1')
    let res = await api('PUT', '/campaigns/hollowmere/members/123456789012345678', cookie, {
      role: 'player'
    })
    expect(res.status).toBe(200)
    expect(ids((await res.json()) as Roster)).toContain(
      `${await personOfDiscord(env, '123456789012345678' as DiscordId)}:player`
    )
    res = await api('PUT', '/campaigns/hollowmere/members/p-1', cookie, {
      role: 'gm',
      characterName: 'Vess'
    })
    expect(((await res.json()) as Roster).members.find(m => m.person.id === 'p-1')).toMatchObject({
      role: 'gm',
      characterName: 'Vess'
    })
    res = await api('PUT', '/campaigns/hollowmere/members/p-1', cookie, { characterName: '' })
    expect(
      ((await res.json()) as Roster).members.find(m => m.person.id === 'p-1')?.characterName
    ).toBeNull()
    const audit = await db(env).select().from(schema.auditLog).all()
    expect(audit.map(a => [a.action, a.actorUserId])).toEqual([
      ['member.add', 'gm-1'],
      ['member.update', 'gm-1'],
      ['member.update', 'gm-1']
    ])
    expect((await api('PUT', '/campaigns/hollowmere/members/not-an-id', cookie, {})).status).toBe(
      400
    )
    expect(
      (await api('PUT', '/campaigns/hollowmere/members/p-1', cookie, { role: 'owner' })).status
    ).toBe(400)
  })

  it('takes somebody off, keeping what they answered', async () => {
    const res = await api('DELETE', '/campaigns/hollowmere/members/p-1', await as('gm-1'), {})
    expect(res.status).toBe(200)
    expect(ids((await res.json()) as Roster)).toEqual(['gm-1:gm'])
  })

  it('never lets a GM take away their own say, unless their circle gives it to them anyway', async () => {
    expect(
      (await api('DELETE', '/campaigns/hollowmere/members/gm-1', await as('gm-1'), {})).status
    ).toBe(409)
    expect(
      (
        await api('PUT', '/campaigns/hollowmere/members/gm-1', await as('gm-1'), {
          role: 'player'
        })
      ).status
    ).toBe(409)
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'hollowmere', userId: 'owner-1', role: 'gm' })
    expect(
      (await api('DELETE', '/campaigns/hollowmere/members/owner-1', await as('owner-1'), {})).status
    ).toBe(200)
  })
})
