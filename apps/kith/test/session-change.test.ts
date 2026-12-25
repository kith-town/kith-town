import { env } from 'cloudflare:test'
import { and, eq, like } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { updateCampaign } from '../src/campaigns/write.ts'
import { SESSION_MOVED } from '../src/db/audit.ts'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import { moveSession } from '../src/polls/move.ts'
import { mintId } from '../src/db/ids.ts'
import type { PersonId } from '../src/people.ts'
import { changeSession } from '../src/sessions/change.ts'
import { ownChannel } from '../src/sessions/changed-news.ts'
import { loadScheduleStats } from '../src/stats/schedule.ts'
import { api, as, testEnv } from './helpers.ts'
import { resetSettings } from './reset-settings.ts'
import { addAnswer, addCampaign, addMember } from './rows.ts'

/** "Change time or place" on a session, and the usual place its campaign gives the others. */
const DAY = 86_400
const HOUR = 3600
const AT = Math.floor(Date.now() / 1000) + 7 * DAY
const ID = 'umbra-s4'

let posts: string[] = []

const session = async (id = ID) =>
  (await db(env).select().from(schema.sessions).where(eq(schema.sessions.id, id)).get())!
const add = (over: Partial<typeof schema.sessions.$inferInsert> = {}) =>
  db(env)
    .insert(schema.sessions)
    .values({
      id: ID,
      kind: 'campaign_session',
      campaignId: 'umbra',
      number: 4,
      startsAt: AT,
      endsAt: AT + 4 * HOUR,
      location: 'To be confirmed',
      ...over
    })
const change = async (body: object, who = 'gm-1') => {
  const { startsAt, endsAt } = await session()
  return api('POST', `/sessions/${ID}/change`, await as(who), {
    seen: { startsAt, endsAt },
    ...body
  })
}
const outcome = async (body: object) => {
  const res = await change(body)
  return [res.status, await res.json()]
}
const answer = async () =>
  (await db(env).select().from(schema.attendance).where(eq(schema.attendance.userId, 'p-1')).get())
    ?.intent
const told = async () => {
  await drainJobs(testEnv())
  return posts.filter(p => /Moved\.|New closing time|New place/.test(p))
}

beforeEach(async () => {
  posts = []
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    posts.push(String(init?.body ?? ''))
    return Response.json({ id: `msg-${posts.length}`, channel_id: 'chan-1', roles: [] })
  }) as typeof fetch
  for (const table of [
    'audit_log',
    'publications',
    'poll_responses',
    'poll_dates',
    'date_polls',
    'attendance',
    'jobs',
    'sessions',
    'campaign_members',
    'campaigns',
    'sign_in_sessions',
    'sign_in_accounts',
    'users'
  ])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await resetSettings()
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await addCampaign('umbra', { discordChannelId: 'chan-1', discordRoleId: 'role-1' })
  await addMember('umbra', 'gm-1', { role: 'gm' })
  await addMember('umbra', 'p-1')
  await add()
})

describe('changing a session', () => {
  it('gives it another day, asks whoever was out again, and tells the table once', async () => {
    await addAnswer(ID, 'p-1', 'out')
    await db(env).update(schema.sessions).set({ state: 'JEOPARDY' })
    await db(env).insert(schema.datePolls).values({
      id: mintId(),
      targetSessionId: ID,
      campaignId: 'umbra',
      discordChannelId: 'chan-1',
      openedBy: 'gm-1',
      winRule: 'organiser_picks'
    })
    const to = AT + DAY
    expect(await outcome({ startsAt: to, endsAt: to + 3 * HOUR })).toEqual([
      200,
      { outcome: 'changed' }
    ])
    expect(await session()).toMatchObject({
      startsAt: to,
      endsAt: to + 3 * HOUR,
      state: 'SCHEDULED',
      location: 'To be confirmed'
    })
    expect(await answer()).toBeNull()
    const polls = await db(env).select().from(schema.datePolls).all()
    expect(polls.map(p => p.status)).not.toContain('open')
    const audit = await db(env)
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, SESSION_MOVED))
      .all()
    expect(audit.map(a => a.actorUserId)).toEqual(['gm-1'])
    // Owed by email too, for whoever has no Discord to hear it in.
    const email = await db(env)
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.id, `campaign.news-email:moved:${ID}`))
      .get()
    expect(email?.payload).toMatchObject({ what: 'moved', from: AT })

    // Again before the table has heard: one message, from where it last stood.
    expect(
      (await change({ startsAt: to + DAY, endsAt: to + DAY + HOUR, place: { location: 'Mine' } }))
        .status
    ).toBe(200)
    const heard = await told()
    expect(heard).toHaveLength(1)
    expect(heard[0]).toContain(`~~<t:${AT}:F>~~ → <t:${to + DAY}:F>`)
    expect(heard[0]).toContain('Now at Mine')
    // Once told, the next change is news of its own.
    expect((await change({ startsAt: to + DAY, endsAt: to + DAY + 2 * HOUR })).status).toBe(200)
    expect((await told()).at(-1)).toContain('New closing time.')
    expect(await told()).toHaveLength(2)
  })

  it('keeps the answers when only its closing time or place changes, locked or not', async () => {
    await addAnswer(ID, 'p-1', 'out')
    await db(env).update(schema.sessions).set({ state: 'LOCKED' })
    const place = { location: ' https://vtt.example/my_table ' }
    expect((await change({ startsAt: AT, endsAt: AT + 5 * HOUR, place })).status).toBe(200)
    expect(await session()).toMatchObject({
      location: 'https://vtt.example/my_table',
      locationType: 'external',
      endsAt: AT + 5 * HOUR,
      state: 'LOCKED'
    })
    expect(await answer()).toBe('out')
    expect((await told())[0]).toMatch(
      /New closing time and place\..*Now at https:\/\/vtt\.example\/my_table/
    )
    // Locked in, its day stays.
    expect((await change({ startsAt: AT + DAY, endsAt: AT + DAY + HOUR })).status).toBe(409)
    // An empty place is the usual one again.
    expect((await change({ startsAt: AT, endsAt: AT + 5 * HOUR, place: {} })).status).toBe(200)
    expect(await session()).toMatchObject({ location: 'To be confirmed', locationType: null })
  })

  it('says nothing when it is put back before anybody heard', async () => {
    await change({ startsAt: AT + DAY, endsAt: AT + DAY + 4 * HOUR })
    await change({ startsAt: AT, endsAt: AT + 4 * HOUR })
    expect(await told()).toEqual([])
    expect(await outcome({ startsAt: AT, endsAt: AT + 4 * HOUR })).toEqual([
      200,
      { outcome: 'same' }
    ])
  })

  it('refuses a time gone by, too far off, too long, or already taken', async () => {
    const now = Math.floor(Date.now() / 1000)
    await add({ id: 'umbra-s5', number: 5, startsAt: AT + 7 * DAY, endsAt: AT + 7 * DAY + HOUR })
    for (const [startsAt, minutes, status] of [
      [now - HOUR, 60, 400],
      [now + 400 * DAY, 60, 400],
      [AT + DAY, 5, 400],
      [AT + DAY, 25 * 60, 400],
      [AT + 7 * DAY, 60, 409]
    ] as const)
      expect((await change({ startsAt, endsAt: startsAt + minutes * 60 })).status).toBe(status)
    // Nothing of the refused ones stayed.
    expect(await session()).toMatchObject({ startsAt: AT, endsAt: AT + 4 * HOUR })
    expect(
      await db(env)
        .select()
        .from(schema.jobs)
        .where(like(schema.jobs.id, 'session.changed-notice%'))
        .all()
    ).toEqual([])
    // One called off is in nobody's way.
    await db(env)
      .update(schema.sessions)
      .set({ state: 'CANCELLED' })
      .where(eq(schema.sessions.id, 'umbra-s5'))
    expect((await change({ startsAt: AT + 7 * DAY, endsAt: AT + 7 * DAY + HOUR })).status).toBe(200)
  })

  it('is refused when it has moved since they looked', async () => {
    const seen = { startsAt: AT - DAY, endsAt: AT - DAY + HOUR }
    expect((await change({ seen, startsAt: AT - DAY, endsAt: AT })).status).toBe(409)
    expect(await session()).toMatchObject({ startsAt: AT })
  })

  it('keeps one far off changeable but for its day', async () => {
    const far = AT + 500 * DAY
    await db(env)
      .update(schema.sessions)
      .set({ startsAt: far, endsAt: far + HOUR })
    const place = { location: 'Mine' }
    expect((await change({ startsAt: far, endsAt: far + HOUR, place })).status).toBe(200)
    expect((await change({ startsAt: far + DAY, endsAt: far + DAY + HOUR })).status).toBe(400)
  })

  it('is over once it has begun, was played or called off', async () => {
    const to = { startsAt: AT + DAY, endsAt: AT + DAY + HOUR }
    for (const over of [
      { state: 'CANCELLED' },
      { state: 'PLAYED' },
      { state: 'SCHEDULED', startsAt: Math.floor(Date.now() / 1000) - 60 }
    ] as const) {
      await db(env).update(schema.sessions).set(over)
      expect((await change(to)).status).toBe(409)
    }
  })

  it('leaves the GM still to be asked when it is refused', async () => {
    await add({ id: 'umbra-s5', number: 5, startsAt: AT + DAY, endsAt: AT + DAY + HOUR })
    await db(env)
      .insert(schema.jobs)
      .values({
        id: `session.gm-ask:${ID}`,
        kind: 'session.gm-ask',
        idempotencyKey: `session.gm-ask:${ID}`,
        payload: { sessionId: ID },
        runAt: AT
      })
    expect((await change({ startsAt: AT + DAY, endsAt: AT + DAY + HOUR })).status).toBe(409)
    const states = async () =>
      (await db(env).select().from(schema.jobs).where(eq(schema.jobs.kind, 'session.gm-ask')))[0]
        ?.state
    expect(await states()).toBe('pending')
    expect((await change({ startsAt: AT + 2 * DAY, endsAt: AT + 2 * DAY + HOUR })).status).toBe(200)
    expect(await states()).toBe('cancelled')
  })

  it('keeps an odd length a calendar gave it, and waits while its campaign is on a break', async () => {
    const endsAt = AT + 48 * HOUR
    await db(env).update(schema.sessions).set({ endsAt })
    expect((await change({ startsAt: AT, endsAt, place: { location: 'Mine' } })).status).toBe(200)
    expect((await change({ startsAt: AT + DAY, endsAt: endsAt + DAY })).status).toBe(200)
    expect((await change({ startsAt: AT + DAY, endsAt: endsAt + DAY + HOUR })).status).toBe(400)
    await db(env).update(schema.campaigns).set({ state: 'HIATUS' })
    expect((await change({ startsAt: AT + DAY, endsAt: AT + DAY + HOUR })).status).toBe(409)
  })

  it('says how it stands when it is back where it was, and somebody’s answer isn’t', async () => {
    await addAnswer(ID, 'p-1', 'out')
    await change({ startsAt: AT + DAY, endsAt: AT + DAY + 4 * HOUR })
    await change({ startsAt: AT, endsAt: AT + 4 * HOUR })
    await drainJobs(testEnv())
    const said = posts.filter(p => p.includes('When it is now.'))
    expect(said).toHaveLength(1)
    expect(said[0]).toContain('If you still can’t make it, say so again.')
  })

  it('says how it stands when the last notice may or may not have gone out', async () => {
    await change({ startsAt: AT + DAY, endsAt: AT + DAY + HOUR })
    await db(env)
      .update(schema.jobs)
      .set({ state: 'claimed', claimedUntil: AT })
      .where(eq(schema.jobs.kind, 'session.changed-notice'))
    await change({ startsAt: AT + 2 * DAY, endsAt: AT + 2 * DAY + HOUR })
    await drainJobs(testEnv())
    const said = posts.filter(p => p.includes('When it is now.'))
    expect(said).toHaveLength(1)
    expect(said[0]).toContain(`<t:${AT + 2 * DAY}:F>`)
    expect(said[0]).not.toContain('~~')
  })

  it('says how it stands after one that failed on the way, keeping whose answer was cleared', async () => {
    await change({ startsAt: AT, endsAt: AT + 4 * HOUR, place: { location: 'Mine' } })
    await db(env)
      .update(schema.jobs)
      .set({ attempts: 1, lastError: 'timed out' })
      .where(eq(schema.jobs.kind, 'session.changed-notice'))
    await change({ startsAt: AT, endsAt: AT + 4 * HOUR, place: {} })
    await drainJobs(testEnv())
    expect(posts.filter(p => p.includes('When it is now.'))).toHaveLength(1)
  })

  it('stands against a date poll that moved it and has still to say so', async () => {
    const pollId = mintId()
    await db(env).insert(schema.datePolls).values({
      id: pollId,
      targetSessionId: ID,
      campaignId: 'umbra',
      discordChannelId: 'chan-1',
      openedBy: 'gm-1',
      winRule: 'organiser_picks',
      status: 'closed'
    })
    const id = `poll.apply:${pollId}`
    await db(env)
      .insert(schema.jobs)
      .values({
        id,
        kind: 'poll.apply',
        idempotencyKey: id,
        payload: { pollId, sessionId: ID, wasStartsAt: AT - DAY },
        runAt: AT,
        state: 'claimed'
      })
    const to = { startsAt: AT, endsAt: AT + 3 * HOUR }
    expect((await change(to)).status).toBe(409)
    await db(env).update(schema.jobs).set({ state: 'pending' })
    expect((await change(to)).status).toBe(200)
    const apply = await db(env).select().from(schema.jobs).where(eq(schema.jobs.id, id)).get()
    expect(apply?.state).toBe('cancelled')
    // That was to move its reminder too.
    const dayOf = await db(env)
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.id, `session.day-of:${ID}`))
      .get()
    expect(dayOf?.state).toBe('pending')
    await drainJobs(testEnv())
    expect(posts.filter(p => p.includes('When it is now.'))).toHaveLength(1)
  })

  it('is not held up by a poll that kept its start, once its new closing time is written', async () => {
    const pollId = mintId()
    await db(env).insert(schema.datePolls).values({
      id: pollId,
      targetSessionId: ID,
      campaignId: 'umbra',
      openedBy: 'gm-1',
      winRule: 'organiser_picks',
      status: 'closed'
    })
    const id = `poll.apply:${pollId}`
    await db(env)
      .insert(schema.jobs)
      .values({
        id,
        kind: 'poll.apply',
        idempotencyKey: id,
        payload: { pollId, sessionId: ID, wasStartsAt: AT, wasEndsAt: AT + 3 * HOUR },
        runAt: AT
      })
    const times = { startsAt: AT, endsAt: AT + 4 * HOUR }
    // Not the closing time that won: the move is still owed.
    const won = { id: mintId(), pollId, startsAt: AT, endsAt: AT + 5 * HOUR }
    await db(env)
      .insert(schema.pollDates)
      .values({ ...won, outcome: 'won' })
    expect((await change({ ...times, place: { location: 'Mine' } })).status).toBe(409)
    await db(env).update(schema.pollDates).set({ endsAt: times.endsAt })
    expect((await change({ ...times, place: { location: 'Mine' } })).status).toBe(200)
    // A new closing time ends its move, but whoever ticked the day it kept is still put back in.
    await addAnswer(ID, 'p-1', 'out')
    await db(env).update(schema.attendance).set({ updatedAt: 1 })
    await db(env).update(schema.sessions).set({ state: 'JEOPARDY' })
    await db(env)
      .insert(schema.pollResponses)
      .values({ pollDateId: won.id, userId: 'p-1' as never })
    expect((await change({ startsAt: AT, endsAt: AT + 2 * HOUR })).status).toBe(200)
    await drainJobs(testEnv())
    expect(await answer()).toBe('in')
    expect(await session()).toMatchObject({ endsAt: AT + 2 * HOUR })
    expect((await session()).state).not.toBe('JEOPARDY')
  })

  it('says the day the table knew when a calendar moves it before the change was told', async () => {
    await change({ startsAt: AT + DAY, endsAt: AT + DAY + HOUR })
    await moveSession(env, ID, { startsAt: AT + 2 * DAY, endsAt: AT + 2 * DAY + HOUR })
    expect(posts.join()).toContain(`~~<t:${AT}:F>~~ → <t:${AT + 2 * DAY}:F>`)
  })

  it('says it is back where it was to a table told of the move while it was being put back', async () => {
    const there = { startsAt: AT + DAY, endsAt: AT + DAY + HOUR }
    expect((await change(there)).status).toBe(200)
    // The first notice goes out between the read and the write.
    let posted = false
    const DB = new Proxy(env.DB, {
      get(target, key) {
        if (key === 'batch')
          return async (statements: D1PreparedStatement[]) => {
            if (!posted) {
              posted = true
              await drainJobs(testEnv())
            }
            return target.batch(statements)
          }
        const value = Reflect.get(target, key)
        return typeof value === 'function' ? value.bind(target) : value
      }
    })
    const back = { startsAt: AT, endsAt: AT + 4 * HOUR }
    expect(
      await changeSession({ ...testEnv(), DB }, ID, { seen: there, ...back }, 'gm-1' as PersonId)
    ).toBe('changed')
    const heard = await told()
    expect(heard).toHaveLength(2)
    expect(heard[1]).toContain(`~~<t:${AT + DAY}:F>~~ → <t:${AT}:F>`)
  })

  it('goes back to the usual place when its own is cleared on a calendar', async () => {
    await db(env).update(schema.campaigns).set({ usualPlace: 'The Attic' })
    await db(env)
      .update(schema.sessions)
      .set({ location: 'Cafe', locationType: 'external', discordVoiceChannelId: '900' })
    const times = { startsAt: AT, endsAt: AT + 4 * HOUR }
    expect(await moveSession(env, ID, { ...times, location: null })).toBe(true)
    expect(await session()).toMatchObject({
      location: 'The Attic',
      locationType: null,
      discordVoiceChannelId: null
    })
    // Read again before the calendar has it, that is no move.
    expect(await moveSession(env, ID, { ...times, location: null })).toBe(false)
  })

  it('says when it is itself when a calendar moved it on and could not say so', async () => {
    await change({ startsAt: AT + DAY, endsAt: AT + DAY + HOUR })
    const say = globalThis.fetch
    globalThis.fetch = (async () => new Response('{}', { status: 500 })) as typeof fetch
    await moveSession(env, ID, { startsAt: AT + 2 * DAY, endsAt: AT + 2 * DAY + HOUR }).catch(
      () => false
    )
    globalThis.fetch = say
    posts = []
    await db(env).update(schema.sessions).set({ updatedAt: 1 })
    await drainJobs(testEnv())
    expect(posts.filter(p => p.includes('When it is now.')).join()).toContain(
      `<t:${AT + 2 * DAY}:F>`
    )
  })

  it('counts going back to the voice channel it was typed out of as a new place', async () => {
    await db(env)
      .update(schema.sessions)
      .set({ location: 'Table 2', locationType: 'voice', discordVoiceChannelId: '901' })
    await moveSession(env, ID, { startsAt: AT, endsAt: AT + 4 * HOUR, location: 'The Attic' })
    const email = await db(env)
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.id, `campaign.news-email:moved:${ID}`))
      .get()
    expect(email?.payload).toMatchObject({ was: { location: 'Table 2', channel: '901' } })
    const [row] = await db(env).select().from(schema.sessions).all()
    expect(row).toMatchObject({ locationType: 'external', discordVoiceChannelId: '901' })
    expect(ownChannel(row!)).toBeNull()
  })

  it('leaves a calendar free to say again what it said before the change', async () => {
    const there = { startsAt: AT + DAY, endsAt: AT + DAY + 4 * HOUR }
    await moveSession(env, ID, there)
    expect((await change({ startsAt: AT, endsAt: AT + 4 * HOUR })).status).toBe(200)
    await told()
    await moveSession(env, ID, there)
    expect(await told()).toHaveLength(3)
  })

  it('says it is back on when it moves before the table heard that', async () => {
    const id = `session.restored-notice:${ID}:1`
    await db(env)
      .insert(schema.jobs)
      .values({
        id,
        kind: 'session.restored-notice',
        idempotencyKey: id,
        payload: { sessionId: ID, startsAt: AT },
        runAt: AT
      })
    await change({ startsAt: AT + DAY, endsAt: AT + DAY + HOUR })
    await drainJobs(testEnv())
    expect(posts.filter(p => p.includes('back on'))).toHaveLength(1)
    expect(posts.filter(p => p.includes(`<t:${AT + DAY}:F>`)).join()).toContain('It’s back on.')
  })

  it('keeps "back on" for the GM to settle when somebody is out of the new day', async () => {
    const id = `session.restored-notice:${ID}:1`
    await db(env)
      .insert(schema.jobs)
      .values({
        id,
        kind: 'session.restored-notice',
        idempotencyKey: id,
        payload: { sessionId: ID, startsAt: AT },
        runAt: AT
      })
    await change({ startsAt: AT + DAY, endsAt: AT + DAY + HOUR })
    await db(env).update(schema.sessions).set({ state: 'JEOPARDY' })
    await drainJobs(testEnv())
    expect(posts.join()).not.toContain('back on')
    await db(env).update(schema.sessions).set({ state: 'SCHEDULED' })
    await db(env)
      .update(schema.jobs)
      .set({ runAt: 0 })
      .where(eq(schema.jobs.kind, 'session.changed-notice'))
    await drainJobs(testEnv())
    expect(posts.filter(p => p.includes('back on'))).toHaveLength(1)
  })

  it('says nothing of a new place while it is on hold', async () => {
    await db(env).update(schema.sessions).set({ state: 'JEOPARDY' })
    const times = { startsAt: AT, endsAt: AT + 4 * HOUR }
    expect((await change({ ...times, place: { location: 'Mine' } })).status).toBe(200)
    expect(await told()).toEqual([])
    await db(env).update(schema.sessions).set({ state: 'SCHEDULED' })
    await db(env)
      .update(schema.jobs)
      .set({ runAt: 0 })
      .where(eq(schema.jobs.kind, 'session.changed-notice'))
    expect(await told()).toHaveLength(1)
  })

  it('tells the new day even when somebody is out of it already', async () => {
    await change({ startsAt: AT + DAY, endsAt: AT + DAY + HOUR })
    await db(env).update(schema.sessions).set({ state: 'JEOPARDY' })
    const [heard] = await told()
    expect(heard).toContain('Moved.')
    expect(heard).not.toContain('doesn’t count anymore')
  })

  it('names the usual place when a voice campaign’s session loses its own on a calendar', async () => {
    await db(env)
      .update(schema.campaigns)
      .set({ locationType: 'voice', discordVoiceChannelId: '900' })
    await db(env).update(schema.sessions).set({ location: 'Cafe', locationType: 'external' })
    await moveSession(env, ID, { startsAt: AT, endsAt: AT + 4 * HOUR, location: null })
    expect((await session()).location).toBeNull()
    expect(posts.join()).toContain('at its usual place')
    // In a channel of its own, that is still where it meets.
    await db(env)
      .update(schema.sessions)
      .set({ location: 'Table 2', locationType: 'voice', discordVoiceChannelId: '901' })
    await db(env).delete(schema.publications)
    await moveSession(env, ID, { startsAt: AT, endsAt: AT + 4 * HOUR, location: null })
    expect(posts.join()).toContain('at <#901>')
  })

  it('says when it was to a table told it is off, and the change once it is back on', async () => {
    await addAnswer(ID, 'p-1', 'out')
    await change({ startsAt: AT + DAY, endsAt: AT + DAY + HOUR })
    const gm = await as('gm-1')
    expect((await api('POST', `/sessions/${ID}/cancel`, gm, {})).status).toBe(200)
    await drainJobs(testEnv())
    const off = posts.filter(p => p.includes('It’s off.'))
    expect(off).toHaveLength(1)
    expect(off[0]).toContain(`It was <t:${AT}:F>, and had just moved to <t:${AT + DAY}:F>`)
    expect(await told()).toEqual([])
    expect((await api('POST', `/sessions/${ID}/restore`, gm, {})).status).toBe(200)
    await db(env)
      .update(schema.jobs)
      .set({ runAt: 0 })
      .where(eq(schema.jobs.kind, 'session.changed-notice'))
    expect(await told()).toHaveLength(1)
    expect(posts.join()).not.toContain('still stands')
  })

  it('waits out a break in its campaign', async () => {
    await change({ startsAt: AT + DAY, endsAt: AT + DAY + HOUR })
    await db(env).update(schema.campaigns).set({ state: 'HIATUS' })
    expect(await told()).toEqual([])
    await db(env).update(schema.campaigns).set({ state: 'RUNNING' })
    await db(env)
      .update(schema.jobs)
      .set({ runAt: 0 })
      .where(eq(schema.jobs.kind, 'session.changed-notice'))
    expect(await told()).toHaveLength(1)
  })

  it('says nothing for a notice tried again once a newer change has its own', async () => {
    await change({ startsAt: AT, endsAt: AT + 4 * HOUR, place: { location: 'Mine' } })
    const jobs = schema.jobs
    const changed = eq(jobs.kind, 'session.changed-notice')
    await db(env).update(jobs).set({ state: 'claimed', claimedUntil: AT }).where(changed)
    await change({ startsAt: AT, endsAt: AT + 3 * HOUR })
    await db(env).update(jobs).set({ state: 'pending', claimedUntil: null }).where(changed)
    await drainJobs(testEnv())
    expect(posts.filter(p => p.includes('Mine'))).toHaveLength(1)
  })

  it('still says where when a calendar moves it first', async () => {
    await change({ startsAt: AT, endsAt: AT + 4 * HOUR, place: { location: 'Mine' } })
    await db(env)
      .update(schema.sessions)
      .set({ startsAt: AT + HOUR })
    await drainJobs(testEnv())
    expect(posts.filter(p => p.includes('At Mine'))).toHaveLength(1)
  })

  it('counts as a reschedule only when its start changed', async () => {
    await change({ startsAt: AT, endsAt: AT + HOUR, place: { location: 'Mine' } })
    expect((await loadScheduleStats(env, 'umbra')).mostRescheduled).toBeNull()
    await change({ startsAt: AT + DAY, endsAt: AT + DAY + HOUR })
    expect((await loadScheduleStats(env, 'umbra')).mostRescheduled).toMatchObject({ moves: 1 })
  })

  it("is nobody else's, and takes no voice channel its campaign isn't offered", async () => {
    const to = { startsAt: AT + DAY, endsAt: AT + DAY + HOUR }
    expect((await change(to, 'p-1')).status).toBe(404)
    expect((await change({ ...to, place: { voiceChannelId: '1234567890123456789' } })).status).toBe(
      400
    )
    const plan = (await (await api('GET', `/sessions/${ID}/plan`, await as('gm-1'))).json()) as {
      can: { change: boolean }
      placeSaid: boolean
    }
    expect(plan).toMatchObject({ can: { change: true }, placeSaid: false })
  })
})

describe("a campaign's usual place", () => {
  it('is where the sessions to come meet, but for those with a place of their own', async () => {
    await add({ id: 'own', startsAt: AT + DAY, endsAt: AT + DAY + HOUR, location: 'Mine' })
    await add({
      id: 'played',
      startsAt: AT - 30 * DAY,
      endsAt: AT - 30 * DAY + HOUR,
      state: 'PLAYED'
    })
    const at = async () =>
      Promise.all([ID, 'own', 'played'].map(async id => (await session(id)).location))
    await updateCampaign(env, 'umbra', { usualPlace: ' The Attic ' }, 'gm-1')
    expect(await at()).toEqual(['The Attic', 'Mine', 'To be confirmed'])
    const projected = await db(env)
      .select()
      .from(schema.jobs)
      .where(
        and(eq(schema.jobs.kind, 'session.project'), eq(schema.jobs.id, `session.project:${ID}`))
      )
      .all()
    expect(projected).toHaveLength(1)
    await updateCampaign(env, 'umbra', { usualPlace: 'The Cellar' }, 'gm-1')
    expect(await at()).toEqual(['The Cellar', 'Mine', 'To be confirmed'])
    await updateCampaign(env, 'umbra', { usualPlace: '' }, 'gm-1')
    expect(await at()).toEqual(['To be confirmed', 'Mine', 'To be confirmed'])
    // Cleared on a calendar, it still follows.
    await db(env).update(schema.sessions).set({ location: null }).where(eq(schema.sessions.id, ID))
    await updateCampaign(env, 'umbra', { usualPlace: 'The Attic' }, 'gm-1')
    expect(await at()).toEqual(['The Attic', 'Mine', 'To be confirmed'])
  })
})
