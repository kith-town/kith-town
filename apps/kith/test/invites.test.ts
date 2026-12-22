import { env } from 'cloudflare:test'
import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { gatewayAllows } from '../src/gateway/index.ts'
import { otherDoorAllows } from '../src/api/doors.ts'
import { ROLE_JOB } from '../src/hub/game-role.ts'
import { resetSettings } from './reset-settings.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { NO_SITES, as, caller, testEnv } from './helpers.ts'
import { bothIds } from './rows.ts'

/**
 * A table's invite link: whoever runs the table reads and replaces it; anybody
 * holding it sees whose table it is; whoever follows it, signed in, is seated
 * as a player, and only once.
 */
const app = createApp()

const bindings = () => testEnv(NO_SITES)

const api = caller({ env: bindings, base: '/api/v1' })

type Link = { code: string; url: string }

async function linkFor(who: string): Promise<Link> {
  const res = await api('GET', '/campaigns/hollowmere/invite', await as(who))
  expect(res.status).toBe(200)
  return (await res.json()) as Link
}

async function seat(userId: string) {
  return db(env)
    .select({ role: schema.campaignMembers.role, ghost: schema.campaignMembers.ghost })
    .from(schema.campaignMembers)
    .where(
      and(
        eq(schema.campaignMembers.campaignId, 'hollowmere'),
        eq(schema.campaignMembers.userId, userId)
      )
    )
    .get()
}

beforeEach(async () => {
  globalThis.fetch = (async () => Response.json({ roles: [] })) as typeof fetch
  for (const table of [
    'audit_log',
    'server_requests',
    'campaign_invites',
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
  for (const id of ['owner-1', 'gm-1', 'p-1', 'new-1', 'ghost-1']) {
    await db(env)
      .insert(schema.users)
      .values({ ...bothIds(id), username: `u${id}`, globalName: `Name ${id}`, feedToken: `t${id}` })
  }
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
      { id: 'done', name: 'Done', kind: 'run', circleId: FIRST_CIRCLE_ID, state: 'CONCLUDED' }
    ])
  await db(env)
    .insert(schema.campaignMembers)
    .values([
      { campaignId: 'hollowmere', userId: 'gm-1', role: 'gm' },
      { campaignId: 'hollowmere', userId: 'p-1', role: 'player' },
      { campaignId: 'hollowmere', userId: 'ghost-1', role: 'player', ghost: 1 },
      { campaignId: 'done', userId: 'gm-1', role: 'gm' }
    ])
})

describe("a campaign's invite link", () => {
  it('is made once for whoever runs the campaign, and for nobody else', async () => {
    const first = await linkFor('gm-1')
    expect(first.url).toBe(`https://kith.town/invite/${first.code}`)
    expect((await linkFor('owner-1')).code).toBe(first.code)
    expect((await api('GET', '/campaigns/hollowmere/invite', await as('p-1'))).status).toBe(404)
    expect((await api('GET', '/campaigns/hollowmere/invite')).status).toBe(401)
    expect((await api('POST', '/campaigns/hollowmere/invite', await as('p-1'), {})).status).toBe(
      404
    )
  })

  it('shows anybody holding it whose campaign it is, signed in or not', async () => {
    const { code } = await linkFor('gm-1')
    const res = await api('GET', `/invites/${code}`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      campaign: { id: 'hollowmere', name: 'Hollowmere' },
      gm: 'Name gm-1'
    })
    expect((await api('GET', '/invites/not-a-code-of-anybodys')).status).toBe(404)
    const cut = await api('GET', '/invites/x')
    expect(cut.status).toBe(400)
    // In words, never the rule it broke.
    expect(await cut.json()).toEqual({
      error: { code: 'invalid', message: 'That link is cut off or mistyped.' }
    })
    const long = await api('GET', `/campaigns/${'x'.repeat(90)}`)
    expect(long.status).toBe(400)
    expect(await long.json()).toMatchObject({
      error: { message: 'That link is cut off or mistyped.' }
    })
  })

  it('seats whoever follows it as a player, once', async () => {
    const { code } = await linkFor('gm-1')
    expect((await api('POST', `/invites/${code}`, undefined, {})).status).toBe(401)
    let res = await api('POST', `/invites/${code}`, await as('new-1'), {})
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ campaignId: 'hollowmere', outcome: 'seated' })
    expect(await seat('new-1')).toEqual({ role: 'player', ghost: 0 })
    res = await api('POST', `/invites/${code}`, await as('new-1'), {})
    expect(await res.json()).toEqual({ campaignId: 'hollowmere', outcome: 'already' })
    const added = await db(env).select().from(schema.auditLog).all()
    expect(added.map(a => [a.action, a.actorUserId])).toEqual([
      ['invite.mint', 'gm-1'],
      ['member.add', 'new-1']
    ])
  })

  it('keeps a GM a GM and a ghost a ghost', async () => {
    const { code } = await linkFor('gm-1')
    expect(
      await (await api('POST', `/invites/${code}`, await as('gm-1'), {})).json()
    ).toMatchObject({ outcome: 'already' })
    expect(await seat('gm-1')).toMatchObject({ role: 'gm' })
    expect(
      await (await api('POST', `/invites/${code}`, await as('ghost-1'), {})).json()
    ).toMatchObject({ outcome: 'already' })
    expect(await seat('ghost-1')).toEqual({ role: 'player', ghost: 1 })
  })

  it('never seats anybody past its capacity', async () => {
    await env.DB.prepare("UPDATE campaigns SET capacity = 1 WHERE id = 'hollowmere'").run()
    const { code } = await linkFor('gm-1')
    const res = await api('POST', `/invites/${code}`, await as('new-1'), {})
    expect(res.status).toBe(409)
    expect(((await res.json()) as { error: { message: string } }).error.message).toMatch(/full/)
    expect(await seat('new-1')).toBeUndefined()
  })

  it('does not let somebody taken off put themselves back, even with a new link', async () => {
    const { code } = await linkFor('gm-1')
    await api('DELETE', '/campaigns/hollowmere/members/p-1', await as('gm-1'), {})
    expect((await api('POST', `/invites/${code}`, await as('p-1'), {})).status).toBe(409)
    const fresh = (await (
      await api('POST', '/campaigns/hollowmere/invite', await as('gm-1'), {})
    ).json()) as Link
    expect((await api('POST', `/invites/${fresh.code}`, await as('p-1'), {})).status).toBe(409)
    expect(await seat('p-1')).toBeUndefined()
  })

  it('lets somebody the GM put back, who left on their own, come back', async () => {
    const { code } = await linkFor('gm-1')
    await api('DELETE', '/campaigns/hollowmere/members/p-1', await as('gm-1'), {})
    await api('PUT', '/campaigns/hollowmere/members/p-1', await as('gm-1'), { role: 'player' })
    const { removeMember } = await import('../src/campaigns/roster-write.ts')
    await removeMember(env, 'hollowmere', 'p-1', 'p-1')
    expect((await api('POST', `/invites/${code}`, await as('p-1'), {})).status).toBe(200)
  })

  it('lets somebody who left on their own come back', async () => {
    const { code } = await linkFor('gm-1')
    await api('POST', `/invites/${code}`, await as('new-1'), {})
    const { removeMember } = await import('../src/campaigns/roster-write.ts')
    await removeMember(env, 'hollowmere', 'new-1', 'new-1')
    expect((await api('POST', `/invites/${code}`, await as('new-1'), {})).status).toBe(200)
  })

  it('has none in a test campaign, or one Kith does not run', async () => {
    await env.DB.prepare("UPDATE campaigns SET staging = 1 WHERE id = 'hollowmere'").run()
    expect((await api('GET', '/campaigns/hollowmere/invite', await as('gm-1'))).status).toBe(409)
    await env.DB.prepare(
      "UPDATE campaigns SET staging = 0, kind = 'tracked' WHERE id = 'hollowmere'"
    ).run()
    expect((await api('GET', '/campaigns/hollowmere/invite', await as('gm-1'))).status).toBe(409)
  })

  it('hides a link once its campaign becomes a test', async () => {
    const { code } = await linkFor('gm-1')
    await env.DB.prepare("UPDATE campaigns SET staging = 1 WHERE id = 'hollowmere'").run()
    expect((await api('GET', `/invites/${code}`)).status).toBe(404)
    expect((await api('POST', `/invites/${code}`, await as('new-1'), {})).status).toBe(404)
  })

  it('stops the old link when a new one is made, and keeps everybody seated', async () => {
    const old = await linkFor('gm-1')
    await api('POST', `/invites/${old.code}`, await as('new-1'), {})
    const res = await api('POST', '/campaigns/hollowmere/invite', await as('gm-1'), {})
    const fresh = (await res.json()) as Link
    expect(fresh.code).not.toBe(old.code)
    expect((await linkFor('gm-1')).code).toBe(fresh.code)
    const stale = await api('GET', `/invites/${old.code}`)
    expect(stale.status).toBe(404)
    expect(((await stale.json()) as { error: { message: string } }).error.message).toMatch(
      /replaced/
    )
    expect((await api('POST', `/invites/${old.code}`, await as('owner-1'), {})).status).toBe(404)
    expect(await seat('owner-1')).toBeUndefined()
    expect(await seat('new-1')).toMatchObject({ role: 'player' })
  })

  it('refuses a campaign that has ended', async () => {
    const res = await api('GET', '/campaigns/done/invite', await as('gm-1'))
    const { code } = (await res.json()) as Link
    expect((await api('GET', `/invites/${code}`)).status).toBe(409)
    expect((await api('POST', `/invites/${code}`, await as('new-1'), {})).status).toBe(409)
  })

  it('fills a forming campaign through its signups, seats then waitlist', async () => {
    await env.DB.prepare(
      "UPDATE campaigns SET state = 'FORMING', capacity = 1 WHERE id = 'hollowmere'"
    ).run()
    const { code } = await linkFor('gm-1')
    expect(await (await api('POST', `/invites/${code}`, await as('new-1'), {})).json()).toEqual({
      campaignId: 'hollowmere',
      outcome: 'seated'
    })
    expect(await (await api('POST', `/invites/${code}`, await as('owner-1'), {})).json()).toEqual({
      campaignId: 'hollowmere',
      outcome: 'waitlisted'
    })
    expect(await (await api('POST', `/invites/${code}`, await as('new-1'), {})).json()).toEqual({
      campaignId: 'hollowmere',
      outcome: 'already'
    })
    const signups = await db(env)
      .select({ userId: schema.signups.userId, state: schema.signups.state })
      .from(schema.signups)
      .orderBy(schema.signups.position)
      .all()
    expect(signups).toEqual([
      { userId: 'new-1', state: 'in' },
      { userId: 'owner-1', state: 'waitlisted' }
    ])
    expect(await seat('new-1')).toBeUndefined()
  })

  it('seats nobody the circle’s server turned away', async () => {
    await env.DB.prepare("UPDATE campaigns SET state = 'FORMING' WHERE id = 'hollowmere'").run()
    // Not in the server: Discord knows no such member.
    globalThis.fetch = (async () =>
      Response.json({ code: 10007, message: 'Unknown Member' }, { status: 404 })) as typeof fetch
    await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
    await db(env)
      .insert(schema.serverRequests)
      .values({ userId: 'new-1', circleId: FIRST_CIRCLE_ID, state: 'declined' })
    const { code } = await linkFor('gm-1')
    expect((await api('POST', `/invites/${code}`, await as('new-1'), {})).status).toBe(409)
    expect(await db(env).select().from(schema.signups).all()).toEqual([])
    await env.DB.prepare("UPDATE campaigns SET state = 'RUNNING' WHERE id = 'hollowmere'").run()
    expect((await api('POST', `/invites/${code}`, await as('new-1'), {})).status).toBe(409)
    expect(await seat('new-1')).toBeUndefined()
  })

  it('arms the game’s Discord role for a player an invite seats on a running campaign', async () => {
    const { code } = await linkFor('gm-1')
    await api('POST', `/invites/${code}`, await as('new-1'), {})
    const jobs = await db(env)
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.kind, ROLE_JOB))
      .all()
    expect(jobs.map(j => j.payload)).toContainEqual({ userId: 'new-1', campaignId: 'hollowmere' })
  })

  it('seats somebody turned away once who is in the server since', async () => {
    globalThis.fetch = (async () =>
      Response.json({ user: { id: 'new-1' }, roles: [] })) as typeof fetch
    await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
    await db(env)
      .insert(schema.serverRequests)
      .values({ userId: 'new-1', circleId: FIRST_CIRCLE_ID, state: 'declined' })
    const { code } = await linkFor('gm-1')
    expect((await api('POST', `/invites/${code}`, await as('new-1'), {})).status).toBe(200)
    expect(await seat('new-1')).toBeDefined()
  })

  it('seats nobody on a running campaign while Discord can’t say whether they’re in its server', async () => {
    globalThis.fetch = (async () => new Response('down', { status: 500 })) as typeof fetch
    await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
    const { code } = await linkFor('gm-1')
    const res = await api('POST', `/invites/${code}`, await as('new-1'), {})
    expect(res.status).toBe(409)
    expect(JSON.stringify(await res.json())).toContain('Try again in a minute')
    expect(await seat('new-1')).toBeUndefined()
  })

  it('seats nobody on a running campaign while they still wait at the server’s door', async () => {
    globalThis.fetch = (async () =>
      Response.json({ code: 10007, message: 'Unknown Member' }, { status: 404 })) as typeof fetch
    await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
    await db(env)
      .insert(schema.serverRequests)
      .values({ userId: 'new-1', circleId: FIRST_CIRCLE_ID, state: 'pending' })
    const { code } = await linkFor('gm-1')
    const res = await api('POST', `/invites/${code}`, await as('new-1'), {})
    expect(res.status).toBe(409)
    expect(JSON.stringify(await res.json())).toContain('follow the link again')
    expect(await seat('new-1')).toBeUndefined()
  })

  it('is only on kith.town’s own door', () => {
    expect(gatewayAllows('POST', '/invites/abcdefghijklmnopqrstuv')).toBe(false)
    expect(gatewayAllows('GET', '/campaigns/hollowmere/invite')).toBe(false)
    expect(otherDoorAllows('POST', '/campaigns/hollowmere/invite')).toBe(false)
    expect(otherDoorAllows('GET', '/campaigns/hollowmere/invite')).toBe(false)
  })
})
