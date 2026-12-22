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
      gm: 'Name gm-1',
      game: null,
      when: null,
      seatsLeft: null,
      joining: 'seat',
      mine: null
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

  it('says what it plays, when, and what pressing Join would do, and never who or where', async () => {
    const { code } = await linkFor('gm-1')
    const facts = async (who?: string) =>
      (await (await api('GET', `/invites/${code}`, who ? await as(who) : undefined)).json()) as {
        joining: string
        seatsLeft: number | null
        mine: string | null
        when: { startsAt: number } | null
      }
    const set = (values: Partial<typeof schema.campaigns.$inferInsert>) =>
      db(env).update(schema.campaigns).set(values).where(eq(schema.campaigns.id, 'hollowmere'))
    await db(env)
      .insert(schema.games)
      .values({ id: 'lamplighters', name: 'Lamplighters', circleId: FIRST_CIRCLE_ID })
      .onConflictDoNothing()
    // Half a regular time is none.
    await set({ gameId: 'lamplighters', capacity: 2, recurrenceAnchor: 2_000_000_000 })
    expect(await facts()).toMatchObject({ game: 'Lamplighters', when: null })
    await set({ intervalWeeks: 1 })
    const open = await facts()
    // One player; a ghost and the GM take no seat.
    expect(open).toMatchObject({
      when: { startsAt: 2_000_000_000, intervalWeeks: 1 },
      seatsLeft: 1,
      joining: 'seat',
      mine: null
    })
    expect(JSON.stringify(open)).not.toContain('p-1')
    // Once it has begun, the next evening rather than the first.
    const week = 7 * 86_400
    const now = Math.floor(Date.now() / 1000)
    await set({ recurrenceAnchor: now - 30 * week + 3600, timezone: 'UTC' })
    expect((await facts())?.when?.startsAt).toBe(now + 3600)
    await set({ recurrenceAnchor: 2_000_000_000 })
    expect(await facts('p-1')).toMatchObject({ mine: 'in' })

    await set({ capacity: 1 })
    expect(await facts('new-1')).toMatchObject({ seatsLeft: 0, joining: 'full', mine: null })
    // Forming, its player holds a seat as a signup does, and a full one has a waitlist.
    await set({ state: 'FORMING' })
    expect(await facts('new-1')).toMatchObject({ seatsLeft: 0, joining: 'waitlist' })
    await set({ capacity: 2 })
    expect(await facts('new-1')).toMatchObject({ seatsLeft: 1, joining: 'seat' })
    await db(env)
      .insert(schema.signups)
      .values([
        { targetType: 'campaign_forming', targetId: 'hollowmere', userId: 'owner-1', state: 'in' },
        {
          targetType: 'campaign_forming',
          targetId: 'hollowmere',
          userId: 'new-1',
          state: 'waitlisted'
        }
      ])
    expect(await facts()).toMatchObject({ seatsLeft: 0, joining: 'waitlist' })
    expect(await facts('owner-1')).toMatchObject({ mine: 'in' })
    expect(await facts('new-1')).toMatchObject({ mine: 'waitlisted' })
    // Still at the server's door, their place is only held.
    await db(env)
      .insert(schema.serverRequests)
      .values({ userId: 'owner-1', circleId: FIRST_CIRCLE_ID, state: 'pending' })
    expect(await facts('owner-1')).toMatchObject({ mine: 'held' })
    // Turned away, pressing Join is what tells them.
    await env.DB.prepare(
      "UPDATE server_requests SET state = 'declined', decided_at = 4000000000"
    ).run()
    expect(await facts('owner-1')).toMatchObject({ mine: null })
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
    // One seat is its player's already, so one is left.
    await env.DB.prepare(
      "UPDATE campaigns SET state = 'FORMING', capacity = 2 WHERE id = 'hollowmere'"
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

  it('says waitlist to somebody waiting for a seat, though they wait at the server’s door too', async () => {
    // One seat is its player's already, so one is left.
    await env.DB.prepare(
      "UPDATE campaigns SET state = 'FORMING', capacity = 2 WHERE id = 'hollowmere'"
    ).run()
    await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
    globalThis.fetch = (async () =>
      Response.json({ code: 10007, message: 'Unknown Member' }, { status: 404 })) as typeof fetch
    const { code } = await linkFor('gm-1')
    const press = async (who: string) =>
      (
        (await (await api('POST', `/invites/${code}`, await as(who), {})).json()) as {
          outcome: string
        }
      ).outcome
    expect([await press('new-1'), await press('new-1')]).toEqual(['held', 'held'])
    expect([await press('owner-1'), await press('owner-1')]).toEqual(['waitlisted', 'waitlisted'])
    // Turned away before they queued, they are in the queue all the same; turned away since, they aren't.
    const mine = async () =>
      (
        (await (await api('GET', `/invites/${code}`, await as('owner-1'))).json()) as {
          mine: string | null
        }
      ).mine
    const now = Math.floor(Date.now() / 1000)
    const declined = (decidedAt: number) =>
      db(env)
        .update(schema.serverRequests)
        .set({ state: 'declined', decidedAt })
        .where(eq(schema.serverRequests.userId, 'owner-1'))
    await env.DB.prepare('DELETE FROM jobs').run()
    await declined(now - 3600)
    expect(await mine()).toBe('waitlisted')
    await declined(now + 60)
    expect(await mine()).toBeNull()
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
