import { env } from 'cloudflare:test'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { resetSettings } from './reset-settings.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { api, as } from './helpers.ts'
import { bothIds } from './rows.ts'

/**
 * A session's own actions from the dashboard: its plan, a date poll, lock,
 * call off, never happened. For its table's GMs and whoever runs its circle.
 */
const app = createApp()

type SessionPlan = {
  sessionId: string
  state: string
  roster: { userId: string; intent: string | null; excused: boolean }[]
  can: Record<string, boolean>
  outKey: string
  openPollIds: string[]
}

beforeEach(async () => {
  globalThis.fetch = (async () =>
    Response.json({ roles: [], id: 'msg-1', channel_id: 'chan-1' })) as typeof fetch
  for (const table of [
    'date_polls',
    'attendance',
    'sessions',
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
  const later = Math.floor(Date.now() / 1000) + 7 * 86_400
  await db(env)
    .insert(schema.sessions)
    .values([
      {
        id: 'h-next',
        kind: 'campaign_session',
        campaignId: 'hollowmere',
        startsAt: later,
        endsAt: later + 3600
      },
      {
        id: 'h-played',
        kind: 'campaign_session',
        campaignId: 'hollowmere',
        state: 'PLAYED',
        startsAt: later - 30 * 86_400,
        endsAt: later - 30 * 86_400 + 3600
      },
      {
        id: 'e-next',
        kind: 'campaign_session',
        campaignId: 'elsewhere',
        startsAt: later,
        endsAt: later + 3600
      }
    ])
  await db(env)
    .insert(schema.attendance)
    .values({ sessionId: 'h-next', userId: 'p-1', intent: 'out' })
})

const stateOf = async (id: string) =>
  (await db(env).select().from(schema.sessions).where(eq(schema.sessions.id, id)).get())?.state

describe("a session's own actions", () => {
  it('shows its plan, with who has said what and what can be done, to its GM and its circle', async () => {
    for (const who of ['gm-1', 'owner-1']) {
      const res = await api('GET', '/sessions/h-next/plan', await as(who))
      expect(res.status).toBe(200)
      const plan = (await res.json()) as SessionPlan
      expect(plan).toMatchObject({
        sessionId: 'h-next',
        can: { poll: true, lock: true, playWithout: false, cancel: true, neverHappened: false },
        openPollIds: []
      })
      expect(plan.roster.find(r => r.userId === 'p-1')?.intent).toBe('out')
    }
    const played = (await (
      await api('GET', '/sessions/h-played/plan', await as('gm-1'))
    ).json()) as SessionPlan
    expect(played.can).toEqual({
      poll: false,
      recap: true,
      lock: false,
      unlock: false,
      playWithout: false,
      change: false,
      note: false,
      cancel: false,
      restore: false,
      neverHappened: true
    })
  })

  it("is nobody else's: a player, another circle's owner, nobody signed in", async () => {
    for (const who of ['p-1', 'owner-2']) {
      const cookie = await as(who)
      expect((await api('GET', '/sessions/h-next/plan', cookie)).status).toBe(404)
      expect((await api('POST', '/sessions/h-next/lock', cookie, {})).status).toBe(404)
      expect((await api('POST', '/sessions/h-next/cancel', cookie, {})).status).toBe(404)
      expect(
        (await api('POST', '/sessions/h-next/poll', cookie, { dates: '2027-01-09 19:00' })).status
      ).toBe(404)
    }
    expect((await api('GET', '/sessions/e-next/plan', await as('owner-1'))).status).toBe(404)
    expect((await api('GET', '/sessions/h-next/plan')).status).toBe(401)
    expect(
      (
        await api(
          'POST',
          '/sessions/h-next/lock',
          await as('gm-1'),
          {},
          { origin: 'https://evil.test' }
        )
      ).status
    ).toBe(403)
  })

  it("locks once, under the GM's name, and refuses a played one", async () => {
    const cookie = await as('gm-1')
    expect(await (await api('POST', '/sessions/h-next/lock', cookie, {})).json()).toEqual({
      outcome: 'locked'
    })
    expect(await (await api('POST', '/sessions/h-next/lock', cookie, {})).json()).toEqual({
      outcome: 'already'
    })
    expect(await stateOf('h-next')).toBe('LOCKED')
    expect((await api('POST', '/sessions/h-played/lock', cookie, {})).status).toBe(409)
    const audit = await db(env)
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, 'session.lock'))
      .all()
    expect(audit.map(a => a.actorUserId)).toEqual(['gm-1'])
  })

  it('unlocks for its GM until it starts, and its answers decide how it stands', async () => {
    const cookie = await as('gm-1')
    const unlock = (who = cookie) => api('POST', '/sessions/h-next/unlock', who, {})
    const planNow = async () =>
      (await (await api('GET', '/sessions/h-next/plan', cookie)).json()) as SessionPlan
    expect(await (await unlock()).json()).toEqual({ outcome: 'not-locked' })
    await api('POST', '/sessions/h-next/lock', cookie, {})
    expect((await planNow()).can).toMatchObject({ lock: false, unlock: true, poll: false })
    expect((await unlock(await as('p-1'))).status).toBe(404)
    // Nobody holds up a table still forming.
    expect(await (await unlock()).json()).toEqual({ outcome: 'unlocked' })
    expect(await stateOf('h-next')).toBe('SCHEDULED')
    expect((await planNow()).can).toMatchObject({ lock: true, unlock: false, poll: true })
    expect((await api('PUT', '/sessions/h-next/rsvp', cookie, { intent: 'in' })).status).toBe(200)

    // Started since, the one who is out holds it up.
    await api('POST', '/sessions/h-next/lock', cookie, {})
    await env.DB.prepare("UPDATE campaigns SET state = 'RUNNING' WHERE id = 'hollowmere'").run()
    await unlock()
    expect(await stateOf('h-next')).toBe('JEOPARDY')
    // Asking its GM is on its way by now, and it is still on hold after another round.
    await api('POST', '/sessions/h-next/lock', cookie, {})
    await unlock()
    expect(await stateOf('h-next')).toBe('JEOPARDY')

    // The GM plays without them, and that outlives a lock.
    const { outKey } = await planNow()
    await api('POST', '/sessions/h-next/play', cookie, { out: outKey })
    await api('POST', '/sessions/h-next/lock', cookie, {})
    await unlock()
    expect(await stateOf('h-next')).toBe('CONFIRMED')

    await api('POST', '/sessions/h-next/lock', cookie, {})
    await db(env)
      .update(schema.sessions)
      .set({ startsAt: Math.floor(Date.now() / 1000) - 60 })
      .where(eq(schema.sessions.id, 'h-next'))
    expect((await planNow()).can.unlock).toBe(false)
    expect((await unlock()).status).toBe(409)
    expect(await stateOf('h-next')).toBe('LOCKED')
  })

  it('calls one off, and says a played one never happened, never the other way round', async () => {
    const cookie = await as('owner-1')
    expect((await api('POST', '/sessions/h-played/cancel', cookie, {})).status).toBe(409)
    expect((await api('POST', '/sessions/h-next/cancel', cookie, { played: true })).status).toBe(
      409
    )
    expect(await (await api('POST', '/sessions/h-next/cancel', cookie, {})).json()).toEqual({
      outcome: 'cancelled'
    })
    expect(await stateOf('h-next')).toBe('CANCELLED')
    expect(
      await (await api('POST', '/sessions/h-played/cancel', cookie, { played: true })).json()
    ).toEqual({ outcome: 'cancelled' })
    expect(await stateOf('h-played')).toBe('CANCELLED')
  })

  it('goes ahead without whoever is out, until somebody else drops out', async () => {
    await db(env)
      .update(schema.campaigns)
      .set({ state: 'RUNNING' })
      .where(eq(schema.campaigns.id, 'hollowmere'))
    const cookie = await as('gm-1')
    const planNow = async () =>
      (await (await api('GET', '/sessions/h-next/plan', cookie)).json()) as SessionPlan
    const held = await planNow()
    const out = held.outKey
    expect(held.can).toMatchObject({ playWithout: true, lock: false, cancel: true })
    expect((await api('POST', '/sessions/h-next/play', cookie, { out: 'old' })).status).toBe(409)

    expect((await api('POST', '/sessions/h-next/play', await as('p-1'), { out: 'k' })).status).toBe(
      404
    )
    expect(await (await api('POST', '/sessions/h-next/play', cookie, { out })).json()).toEqual({
      outcome: 'playing'
    })
    const on = await planNow()
    expect(on.state).toBe('CONFIRMED')
    expect(on.can).toMatchObject({ playWithout: false, lock: true })
    // Their answer stands, and is still shown.
    expect(on.roster.find(r => r.userId === 'p-1')?.intent).toBe('out')
    expect(await (await api('POST', '/sessions/h-next/play', cookie, { out })).json()).toEqual({
      outcome: 'nobody-out'
    })

    // Back in, with the date poll for it still going: it can be played as planned.
    await env.DB.prepare("UPDATE attendance SET intent = 'in', excused = 0").run()
    await env.DB.prepare("UPDATE sessions SET state = 'JEOPARDY' WHERE id = 'h-next'").run()
    expect((await planNow()).can).toMatchObject({ playWithout: true, lock: true })
    await env.DB.prepare("UPDATE sessions SET state = 'CONFIRMED' WHERE id = 'h-next'").run()

    const rsvp = await api('PUT', '/sessions/h-next/rsvp', cookie, { intent: 'out' })
    expect(rsvp.status).toBe(200)
    expect((await planNow()).can).toMatchObject({ playWithout: true })
  })

  it('goes back on after it was called off, with its answers, until it was due', async () => {
    const cookie = await as('gm-1')
    await api('POST', '/sessions/h-next/cancel', cookie, {})
    const off = (await (await api('GET', '/sessions/h-next/plan', cookie)).json()) as SessionPlan
    expect(off.can).toMatchObject({ restore: true, cancel: false, playWithout: false })
    expect((await api('POST', '/sessions/h-next/restore', await as('p-1'), {})).status).toBe(404)
    const back = await api('POST', '/sessions/h-next/restore', cookie, {})
    expect(await back.json()).toEqual({ outcome: 'restored' })
    expect(await stateOf('h-next')).not.toBe('CANCELLED')
    const plan = (await (await api('GET', '/sessions/h-next/plan', cookie)).json()) as SessionPlan
    // Still out, and not excused: nobody holds up a table that is still forming.
    expect(plan.roster.find(r => r.userId === 'p-1')).toMatchObject({
      intent: 'out',
      excused: false
    })
    expect(await (await api('POST', '/sessions/h-next/restore', cookie, {})).json()).toEqual({
      outcome: 'already'
    })

    await api('POST', '/sessions/h-next/cancel', cookie, {})
    await db(env)
      .update(schema.sessions)
      .set({ startsAt: 1000, endsAt: 4600 })
      .where(eq(schema.sessions.id, 'h-next'))
    expect((await api('POST', '/sessions/h-next/restore', cookie, {})).status).toBe(409)
  })

  it("posts a test campaign's poll to Staging, never the real channel", async () => {
    await setSetting(env, SETTING_KEYS.schedulingChannelId, 'chan-real', FIRST_CIRCLE_ID)
    await setSetting(env, SETTING_KEYS.stagingChannelId, 'chan-staging', FIRST_CIRCLE_ID)
    await env.DB.prepare("UPDATE campaigns SET staging = 1 WHERE id = 'hollowmere'").run()
    const res = await api('POST', '/sessions/h-next/poll', await as('gm-1'), {
      dates: '2027-01-09 19:00\n2027-01-16 19:00'
    })
    expect(res.status).toBe(201)
    const { id } = (await res.json()) as { id: string }
    const poll = await db(env)
      .select()
      .from(schema.datePolls)
      .where(eq(schema.datePolls.id, id))
      .get()
    expect(poll?.discordChannelId).toBe('chan-staging')
  })

  it("posts a campaign's poll in its own channel, as the bot's modal does", async () => {
    await setSetting(env, SETTING_KEYS.schedulingChannelId, 'chan-real', FIRST_CIRCLE_ID)
    await env.DB.prepare(
      "UPDATE campaigns SET discord_channel_id = 'chan-table' WHERE id = 'hollowmere'"
    ).run()
    const res = await api('POST', '/sessions/h-next/poll', await as('gm-1'), {
      dates: '2027-01-09 19:00\n2027-01-16 19:00'
    })
    const { id } = (await res.json()) as { id: string }
    expect(
      (await db(env).select().from(schema.datePolls).where(eq(schema.datePolls.id, id)).get())
        ?.discordChannelId
    ).toBe('chan-table')
  })

  it("won't poll to move a session that has been played", async () => {
    await setSetting(env, SETTING_KEYS.schedulingChannelId, 'chan-1', FIRST_CIRCLE_ID)
    expect(
      (
        await api('POST', '/sessions/h-played/poll', await as('gm-1'), {
          dates: '2027-01-09 19:00'
        })
      ).status
    ).toBe(409)
  })

  it('opens a date poll on days picked with their own hours', async () => {
    await setSetting(env, SETTING_KEYS.schedulingChannelId, 'chan-1', FIRST_CIRCLE_ID)
    const cookie = await as('gm-1')
    const day = Math.floor(Date.now() / 1000) + 9 * 86_400
    const slots = [
      { startsAt: day, endsAt: day + 3 * 3600 },
      { startsAt: day + 86_400, endsAt: day + 86_400 + 5 * 3600 }
    ]
    const poll = (body: unknown) => api('POST', '/sessions/h-next/poll', cookie, body)
    expect((await poll({})).status).toBe(400)
    expect((await poll({ slots: [{ startsAt: day, endsAt: day }] })).status).toBe(400)
    expect((await poll({ slots: [{ startsAt: 1000, endsAt: 2000 }] })).status).toBe(400)
    expect((await poll({ slots })).status).toBe(201)
    const dates = await db(env).select().from(schema.pollDates).all()
    expect(dates.map(({ startsAt, endsAt }) => ({ startsAt, endsAt }))).toEqual(slots)
  })

  it("opens a date poll to move it, once, and refuses days it can't read", async () => {
    await setSetting(env, SETTING_KEYS.schedulingChannelId, 'chan-1', FIRST_CIRCLE_ID)
    const cookie = await as('gm-1')
    expect(
      (await api('POST', '/sessions/h-next/poll', cookie, { dates: 'not a day at all' })).status
    ).toBe(400)
    const res = await api('POST', '/sessions/h-next/poll', cookie, {
      dates: '2027-01-09 19:00\n2027-01-16 19:00'
    })
    expect(res.status).toBe(201)
    expect(
      (await api('POST', '/sessions/h-next/poll', cookie, { dates: '2027-01-23 19:00' })).status
    ).toBe(409)
    const plan = (await (await api('GET', '/sessions/h-next/plan', cookie)).json()) as SessionPlan
    expect(plan.openPollIds).toEqual([((await res.json()) as { id: string }).id])
    expect(plan.can.poll).toBe(false)
  })
})
