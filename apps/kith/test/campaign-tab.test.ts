import { env } from 'cloudflare:test'
import { eq, ne } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import type { PersonId } from '../src/people.ts'
import { moveTable } from '../src/circles/move.ts'
import { resetSettings } from './reset-settings.ts'
import { api, as } from './helpers.ts'
import { bothIds } from './rows.ts'

/**
 * A table's Campaign tab: its plan, its settings and its lifecycle, for its
 * GMs and whoever runs its circle, and nobody else. Its Discord wiring and its
 * test flag are the circle's alone.
 */
const app = createApp()

type Plan = {
  id: string
  state: string
  nextStates: string[]
  runsCircle: boolean
  quorum: number | null
  system: string | null
  usualMinutes?: number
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

describe("a campaign's Campaign tab", () => {
  it('shows its plan to its GM and to whoever runs its circle, and says which may wire it', async () => {
    const gm = (await (
      await api('GET', '/campaigns/hollowmere/plan', await as('gm-1'))
    ).json()) as Plan
    expect(gm).toMatchObject({
      id: 'hollowmere',
      state: 'FORMING',
      nextStates: ['CONCLUDED'],
      runsCircle: false
    })
    const owner = (await (
      await api('GET', '/campaigns/hollowmere/plan', await as('owner-1'))
    ).json()) as Plan
    expect(owner.runsCircle).toBe(true)
  })

  it("is nobody else's: a player, another circle's owner, a stranger, nobody signed in", async () => {
    for (const who of ['p-1', 'owner-2']) {
      expect((await api('GET', '/campaigns/hollowmere/plan', await as(who))).status).toBe(404)
      expect(
        (await api('PATCH', '/campaigns/hollowmere', await as(who), { quorum: 3 })).status
      ).toBe(404)
      expect(
        (await api('POST', '/campaigns/hollowmere/transition', await as(who), { to: 'RUNNING' }))
          .status
      ).toBe(404)
    }
    expect((await api('GET', '/campaigns/hollowmere/plan')).status).toBe(401)
  })

  it('lets its GM change how it runs, in the audit log under their name', async () => {
    const res = await api('PATCH', '/campaigns/hollowmere', await as('gm-1'), {
      quorum: 3,
      system: 'Mothership'
    })
    expect(res.status).toBe(200)
    expect((await res.json()) as Plan).toMatchObject({ quorum: 3, system: 'Mothership' })
    const audit = await db(env)
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, 'campaign.update'))
      .all()
    expect(audit.map(a => a.actorUserId)).toEqual(['gm-1'])
    // Its page says it too, and clearing it leaves none.
    const words = await api('GET', '/campaigns/hollowmere/words', await as('gm-1'))
    expect(await words.json()).toMatchObject({ system: 'Mothership' })
    const cleared = await api('PATCH', '/campaigns/hollowmere', await as('gm-1'), { system: null })
    expect((await cleared.json()) as Plan).toMatchObject({ quorum: 3, system: null })
  })

  it('lets go of a game picked from its circle’s old list, but not of its length', async () => {
    await env.DB.prepare(
      "UPDATE games SET default_duration_minutes = 200 WHERE id = 'mothership'"
    ).run()
    await env.DB.prepare(
      "UPDATE campaigns SET game_id = 'mothership' WHERE id = 'hollowmere'"
    ).run()
    const before = await api('GET', '/campaigns/hollowmere/plan', await as('gm-1'))
    expect((await before.json()) as Plan).toMatchObject({ system: 'Mothership' })
    const cleared = await api('PATCH', '/campaigns/hollowmere', await as('gm-1'), { system: null })
    expect((await cleared.json()) as Plan).toMatchObject({ system: null, usualMinutes: 200 })
  })

  it('keeps the name of that game when it moves to another circle', async () => {
    await env.DB.prepare("UPDATE campaigns SET game_id = 'theirs' WHERE id = 'elsewhere'").run()
    expect(await moveTable(env, 'elsewhere', FIRST_CIRCLE_ID, 'owner-2' as PersonId)).toBe('moved')
    const plan = await api('GET', '/campaigns/elsewhere/plan', await as('owner-1'))
    expect((await plan.json()) as Plan).toMatchObject({ system: 'Theirs' })
  })

  it('keeps its Discord channels, role and test flag for whoever runs its circle', async () => {
    for (const edit of [
      { discordChannelId: '123456789012345678' },
      { discordRoleId: '123456789012345678' },
      { staging: true }
    ]) {
      expect((await api('PATCH', '/campaigns/hollowmere', await as('gm-1'), edit)).status).toBe(403)
    }
    const res = await api('PATCH', '/campaigns/hollowmere', await as('owner-1'), {
      discordChannelId: '123456789012345678'
    })
    expect(res.status).toBe(200)
    expect(((await res.json()) as Plan).discordChannelId).toBe('123456789012345678')
  })

  it("refuses a field it doesn't keep, and a half-set cadence", async () => {
    const cookie = await as('owner-1')
    expect((await api('PATCH', '/campaigns/hollowmere', cookie, { state: 'RUNNING' })).status).toBe(
      400
    )
    expect((await api('PATCH', '/campaigns/hollowmere', cookie, { intervalWeeks: 2 })).status).toBe(
      400
    )
    expect(
      (await api('PATCH', '/campaigns/hollowmere', cookie, { discordChannelId: '#general' })).status
    ).toBe(400)
  })

  it("won't point a campaign at another circle's channel, but lets it keep its own", async () => {
    const cookie = await as('owner-1')
    await env.DB.prepare(
      "UPDATE campaigns SET discord_channel_id = '999999999999999999' WHERE circle_id = 'second'"
    ).run()
    expect(
      (
        await api('PATCH', '/campaigns/hollowmere', cookie, {
          discordChannelId: '999999999999999999'
        })
      ).status
    ).toBe(400)
    expect(
      (
        await api('PATCH', '/campaigns/hollowmere', cookie, {
          discordChannelId: '123456789012345678'
        })
      ).status
    ).toBe(200)
    expect(
      (
        await api('PATCH', '/campaigns/hollowmere', cookie, {
          discordChannelId: '123456789012345678',
          quorum: 2
        })
      ).status
    ).toBe(200)
  })

  it("concludes one that never played regularly, and refuses a move it can't make", async () => {
    const cookie = await as('gm-1')
    const to = async (state: string) =>
      (await api('POST', '/campaigns/hollowmere/transition', cookie, { to: state })).status
    expect(await to('HIATUS')).toBe(409)
    expect(await to('CONCLUDED')).toBe(200)
    expect(await to('RUNNING')).toBe(409)
  })

  it('starts by itself with its first regular time, moving its signups onto the roster', async () => {
    await db(env)
      .insert(schema.signups)
      .values({
        targetType: 'campaign_forming',
        targetId: 'hollowmere',
        userId: 'owner-2',
        state: 'in'
      })
      .onConflictDoNothing()
    const cookie = await as('gm-1')
    const nextWeek = Math.floor(Date.now() / 1000) + 7 * 86_400
    const res = await api('PATCH', '/campaigns/hollowmere', cookie, {
      recurrenceAnchor: nextWeek,
      intervalWeeks: 1
    })
    expect(res.status).toBe(200)
    const plan = (await res.json()) as Plan & { upcoming: unknown[] }
    expect(plan).toMatchObject({ state: 'RUNNING', nextStates: ['HIATUS', 'CONCLUDED'] })
    // Its sessions are there at once, and only its own.
    expect(plan.upcoming.length).toBeGreaterThan(1)
    const elsewhere = await db(env)
      .select()
      .from(schema.sessions)
      .where(ne(schema.sessions.campaignId, 'hollowmere'))
      .all()
    expect(elsewhere).toEqual([])
    const roster = await db(env)
      .select({ who: schema.campaignMembers.userId })
      .from(schema.campaignMembers)
      .where(eq(schema.campaignMembers.campaignId, 'hollowmere'))
      .all()
    expect(roster.map(seat => seat.who)).toContain('owner-2')
  })

  it('is a write only from Kith itself', async () => {
    const cookie = await as('owner-1')
    expect(
      (
        await api(
          'PATCH',
          '/campaigns/hollowmere',
          cookie,
          { quorum: 2 },
          { origin: 'https://evil.test' }
        )
      ).status
    ).toBe(403)
  })
})
