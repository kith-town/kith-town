import { usersToWrite } from '../src/db/people-tables.ts'
import { rearm } from '../src/jobs/arm.ts'
import { placeJob } from '../src/jobs/place.ts'
import { env } from 'cloudflare:test'
import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { personOfDiscord } from '../src/db/users.ts'
import type { DiscordId, PersonId } from '../src/people.ts'
import { settleUpcoming } from '../src/campaigns/starting.ts'
import { mergePeople } from '../src/people-move.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import { resetSettings } from './reset-settings.ts'
import { as, caller, testEnv } from './helpers.ts'
import { bothIds } from './rows.ts'

/** Giving up a place at a campaign, or being taken off it, and coming back. */
const NEW = '300000000000000001'
const bindings = () => testEnv({})
const api = caller({ env: bindings, base: '/api/v1', settle: true })

async function onKith(discordId: string) {
  const userId = await personOfDiscord(env, discordId as DiscordId)
  return db(env)
    .select({ role: schema.campaignMembers.role })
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
    'jobs',
    'attendance',
    'date_polls',
    'sessions',
    'campaign_invites',
    'server_requests',
    'signups',
    'campaign_members',
    'campaigns',
    'sign_in_sessions',
    'sign_in_accounts',
    'users'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
  for (const id of ['gm-1', 'p-1']) {
    await db(env)
      .insert(usersToWrite)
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
      { id: 'forming', name: 'Forming', kind: 'run', circleId: FIRST_CIRCLE_ID, state: 'FORMING' }
    ])
  await db(env)
    .insert(schema.campaignMembers)
    .values([
      { campaignId: 'hollowmere', userId: 'gm-1', role: 'gm' },
      { campaignId: 'forming', userId: 'gm-1', role: 'gm' }
    ])
})

describe('leaving', () => {
  const LEAVE = '/campaigns/hollowmere/leave'
  const seat = (userId: string, campaignId = 'hollowmere') =>
    db(env).insert(schema.campaignMembers).values({ campaignId, userId, role: 'player' })
  const signUp = (userId: string, campaignId = 'forming') =>
    db(env).insert(schema.signups).values({
      targetType: 'campaign_forming',
      targetId: campaignId,
      userId,
      state: 'in'
    })
  const newcomer = () =>
    db(env)
      .insert(usersToWrite)
      .values({ ...bothIds(NEW), username: 'new', globalName: 'New', feedToken: 'tn' })
  const invite = async (campaignId = 'hollowmere') => {
    const link = await api('GET', `/campaigns/${campaignId}/invite`, await as('gm-1'))
    return ((await link.json()) as { code: string }).code
  }

  it('takes a player off, and an invite brings them back', async () => {
    await seat('p-1')
    expect((await api('POST', LEAVE, await as('p-1'), {})).status).toBe(200)
    // Their own leaving: an invite brings them back.
    expect((await api('POST', `/invites/${await invite()}`, await as('p-1'), {})).status).toBe(200)
    expect(await onKith('p-1')).toEqual({ role: 'player' })
  })

  it('refuses its GM, somebody not on it, and one that has ended', async () => {
    expect((await api('POST', LEAVE, await as('gm-1'), {})).status).toBe(409)
    expect((await api('POST', LEAVE, await as('p-1'), {})).status).toBe(404)
    expect((await api('POST', '/campaigns/nowhere/leave', await as('p-1'), {})).status).toBe(404)
    await seat('p-1')
    await env.DB.prepare("UPDATE campaigns SET state = 'CONCLUDED' WHERE id = 'hollowmere'").run()
    expect((await api('POST', LEAVE, await as('p-1'), {})).status).toBe(409)
  })

  it('gives up the signup they came by too, or the place held for them, once it started', async () => {
    await seat('p-1')
    await signUp('p-1', 'hollowmere')
    expect((await api('POST', LEAVE, await as('p-1'), {})).status).toBe(200)
    await newcomer()
    await signUp(NEW, 'hollowmere')
    expect((await api('POST', LEAVE, await as(NEW), {})).status).toBe(200)
    const states = await db(env).select({ state: schema.signups.state }).from(schema.signups)
    expect(states).toEqual([{ state: 'out' }, { state: 'out' }])
    expect((await api('POST', LEAVE, await as('p-1'), {})).status).toBe(404)
  })

  it('seats whoever waited as somebody leaves a forming campaign', async () => {
    await env.DB.prepare("UPDATE campaigns SET capacity = 1 WHERE id = 'forming'").run()
    await newcomer()
    await signUp('p-1')
    await api('POST', `/invites/${await invite('forming')}`, await as(NEW), {})
    await api('POST', '/campaigns/forming/leave', await as('p-1'), {})
    const now = await db(env)
      .select({ userId: schema.signups.userId, state: schema.signups.state })
      .from(schema.signups)
      .where(eq(schema.signups.state, 'in'))
    expect(now).toEqual([{ userId: NEW, state: 'in' }])
  })

  it('forgets a removal once they are back on it, so their own leaving is just that', async () => {
    await signUp('p-1')
    const code = await invite('forming')
    const join = async () => (await api('POST', `/invites/${code}`, await as('p-1'), {})).status
    await api('DELETE', '/campaigns/forming/members/p-1', await as('gm-1'), {})
    expect(await join()).toBe(409)
    await api('PUT', '/campaigns/forming/members/p-1', await as('gm-1'), { role: 'player' })
    expect((await api('POST', '/campaigns/forming/leave', await as('p-1'), {})).status).toBe(200)
    expect(await join()).toBe(200)
  })

  it('keeps a removal from a running campaign when their accounts become one', async () => {
    const from = NEW as string as PersonId
    await newcomer()
    await seat('p-1')
    await api('DELETE', '/campaigns/hollowmere/members/p-1', await as('gm-1'), {})
    // Signups outlived a removal once.
    await signUp('p-1', 'hollowmere')
    await env.DB.prepare("UPDATE users SET discord_user_id = NULL WHERE discord_id = 'p-1'").run()
    await mergePeople(env, from, 'p-1' as PersonId, NEW as DiscordId)
    const back = await api('POST', `/invites/${await invite()}`, await as(NEW), {})
    expect(back.status).toBe(409)
  })

  it('keeps a removal though they give up a signup left over from before it', async () => {
    await seat('p-1')
    await api('DELETE', '/campaigns/hollowmere/members/p-1', await as('gm-1'), {})
    await signUp('p-1', 'hollowmere')
    expect((await api('POST', LEAVE, await as('p-1'), {})).status).toBe(200)
    expect((await api('POST', `/invites/${await invite()}`, await as('p-1'), {})).status).toBe(409)
    // But not at another campaign made under the same name since.
    await env.DB.prepare('UPDATE audit_log SET created_at = 1000').run()
    expect((await api('POST', `/invites/${await invite()}`, await as('p-1'), {})).status).toBe(200)
  })

  it('asks no door for somebody taken off who signs up again', async () => {
    await env.DB.prepare("UPDATE campaigns SET visibility = 'public' WHERE id = 'forming'").run()
    await signUp('p-1')
    await api('DELETE', '/campaigns/forming/members/p-1', await as('gm-1'), {})
    const again = await api('PUT', '/campaigns/forming/signup', await as('p-1'), {
      action: 'seat'
    })
    expect(again.status).toBe(409)
    expect(await db(env).select().from(schema.serverRequests)).toEqual([])
  })

  it('ends the signup too when the GM takes them off a forming campaign', async () => {
    await signUp('p-1')
    await seat('p-1', 'forming')
    await api('DELETE', '/campaigns/forming/members/p-1', await as('gm-1'), {})
    const { state } = (await db(env).select().from(schema.signups).get())!
    expect(state).toBe('out')
  })

  it('leaves no place to a GM taken off a forming campaign they had signed up to', async () => {
    await signUp('p-1')
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'forming', userId: 'p-1', role: 'gm' })
    await api('DELETE', '/campaigns/forming/members/p-1', await as('gm-1'), {})
    await drainJobs(bindings())
    expect(await db(env).select({ state: schema.signups.state }).from(schema.signups)).toEqual([
      { state: 'out' }
    ])
  })

  it('drops the answers of a guest who was only signed up', async () => {
    await signUp('p-1', 'hollowmere')
    const startsAt = Math.floor(Date.now() / 1000) + 90_000
    await db(env)
      .insert(schema.sessions)
      .values({
        id: 'ahead',
        kind: 'campaign_session',
        campaignId: 'hollowmere',
        startsAt,
        endsAt: startsAt + 3600
      })
    await db(env)
      .insert(schema.attendance)
      .values({ sessionId: 'ahead', userId: 'p-1', intent: 'in' })
    expect((await api('POST', LEAVE, await as('p-1'), {})).status).toBe(200)
    expect(await db(env).select().from(schema.attendance)).toEqual([])
  })

  it('knows their own leaving from being taken off once their account is gone', async () => {
    await seat('p-1')
    await api('POST', LEAVE, await as('p-1'), {})
    await env.DB.prepare('UPDATE audit_log SET actor_user_id = NULL').run()
    expect((await api('POST', `/invites/${await invite()}`, await as('p-1'), {})).status).toBe(200)
  })

  it('drops what they answered about sessions to come, and keeps what was played', async () => {
    await seat('p-1')
    const now = Math.floor(Date.now() / 1000)
    for (const [id, startsAt] of [
      ['played', now - 90_000],
      ['ahead', now + 90_000]
    ] as const) {
      await db(env)
        .insert(schema.sessions)
        .values({
          id,
          kind: 'campaign_session',
          campaignId: 'hollowmere',
          startsAt,
          endsAt: startsAt + 3600
        })
      await db(env).insert(schema.attendance).values({ sessionId: id, userId: 'p-1', intent: 'in' })
      await db(env)
        .insert(schema.datePolls)
        .values({
          id: `moved-${id}`,
          campaignId: 'hollowmere',
          targetSessionId: id,
          status: 'closed',
          openedBy: 'p-1'
        })
    }
    expect((await api('POST', LEAVE, await as('p-1'), {})).status).toBe(200)
    const polls = await db(env)
      .select({ id: schema.datePolls.id })
      .from(schema.datePolls)
      .where(eq(schema.datePolls.openedBy, 'p-1'))
    expect(polls).toEqual([{ id: 'moved-played' }])
    const left = await db(env).select({ id: schema.attendance.sessionId }).from(schema.attendance)
    expect(left).toEqual([{ id: 'played' }])
  })

  it('keeps the answer for a session under way of somebody who leaves, not the next', async () => {
    const now = Math.floor(Date.now() / 1000)
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'hollowmere', userId: 'p-1', role: 'player' })
    for (const [id, starts] of [
      ['on', now - 3600],
      ['next', now + 86_400]
    ] as const)
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO sessions (id, kind, campaign_id, starts_at, ends_at, state) VALUES (?, 'campaign_session', 'hollowmere', ?, ?, 'CONFIRMED')"
        ).bind(id, starts, starts + 7200),
        env.DB.prepare(
          "INSERT INTO attendance (session_id, user_id, intent) VALUES (?, 'p-1', 'in')"
        ).bind(id)
      ])
    expect((await api('POST', '/campaigns/hollowmere/leave', await as('p-1'), {})).status).toBe(200)
    const kept = await env.DB.prepare('SELECT session_id FROM attendance').all()
    expect(kept.results).toEqual([{ session_id: 'on' }])
  })

  it('settles nothing on a break, and settles it as the campaign is taken up again', async () => {
    const starts = Math.floor(Date.now() / 1000) + 86_400
    await env.DB.batch([
      env.DB.prepare("UPDATE campaigns SET state = 'HIATUS', quorum = 1 WHERE id = 'hollowmere'"),
      env.DB.prepare(
        "INSERT INTO sessions (id, kind, campaign_id, starts_at, ends_at, state) VALUES ('s', 'campaign_session', 'hollowmere', ?, ?, 'SCHEDULED')"
      ).bind(starts, starts + 3600),
      env.DB.prepare(
        "INSERT INTO attendance (session_id, user_id, intent) VALUES ('s', 'gm-1', 'in')"
      )
    ])
    const state = async () => {
      await settleUpcoming(bindings(), 'hollowmere', 'leave')
      return (await env.DB.prepare('SELECT state FROM sessions').first<{ state: string }>())?.state
    }
    expect(await state()).toBe('SCHEDULED')
    await env.DB.prepare("UPDATE campaigns SET state = 'RUNNING' WHERE id = 'hollowmere'").run()
    expect(await state()).toBe('CONFIRMED')
  })

  it('seats a signup that landed as the campaign started', async () => {
    await db(env).insert(schema.signups).values({
      targetType: 'campaign_forming',
      targetId: 'hollowmere',
      userId: 'p-1',
      state: 'in',
      characterName: 'Vex'
    })
    const startsAt = Math.floor(Date.now() / 1000) + 86_400
    await db(env)
      .insert(schema.sessions)
      .values({
        id: 'tomorrow',
        campaignId: 'hollowmere',
        kind: 'campaign_session',
        startsAt,
        endsAt: startsAt + 3600,
        state: 'SCHEDULED'
      })
    await db(env)
      .insert(schema.attendance)
      .values({ sessionId: 'tomorrow', userId: 'p-1', intent: 'out' })
    await rearm(db(env), [placeJob('p-1' as PersonId, 'hollowmere')])
    await drainJobs(bindings())
    expect(await onKith('p-1')).toEqual({ role: 'player' })
    // The session they had said no to, as a guest, is on hold now.
    const met = await db(env).select({ state: schema.sessions.state }).from(schema.sessions)
    expect(met).toEqual([{ state: 'JEOPARDY' }])
  })
})
