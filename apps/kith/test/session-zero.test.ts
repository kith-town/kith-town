import { env } from 'cloudflare:test'
import { asc, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Env, OutboxMessage } from '../src/env.ts'
import { answerSession, signUp } from '../src/api/v1/writes.ts'
import { viewerIn } from '../src/api/v1/viewer.ts'
import { assumeAttendance } from '../src/attendance/assume.ts'
import { HELL_YEAH, renderDayOfPost } from '../src/attendance/render.ts'
import type { DiscordId } from '../src/people.ts'
import { attendanceRows } from '../src/attendance/rows.ts'
import { dmPlayers } from '../src/attendance/player-dm.ts'
import { joinForming, leaveForming } from '../src/campaigns/forming-signup.ts'
import { putMember, removeMember } from '../src/campaigns/roster-write.ts'
import { transition } from '../src/campaigns/lifecycle.ts'
import { materialiseHorizon } from '../src/campaigns/materialise.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { standingOf, upcomingFor } from '../src/commands/upcoming.ts'
import { whosIn } from '../src/commands/whos-in.ts'
import { campaignPolls } from '../src/console/campaign-polls.ts'
import { loadProjectionTarget } from '../src/projection/target.ts'
import { agendaBetween } from '../src/console/agenda.ts'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { reconcileDiscordEvents } from '../src/discord/reconcile.ts'
import { agendaFor } from '../src/hub/agenda.ts'
import { feedFor } from '../src/ics/feed.ts'
import type { Interaction } from '../src/discord/types.ts'
import { applyFollowUp, applyOutcomes, mayCanonise } from '../src/polls/canonise.ts'
import { switchOff, switchOn } from '../src/privacy/switch-off.ts'
import { openPoll } from '../src/polls/open.ts'
import { answerPoll } from '../src/polls/respond.ts'
import { dmPoll } from '../src/polls/post.ts'
import { pollView } from '../src/polls/rows.ts'
import { lockSession } from '../src/sessions/lifecycle.ts'
import { addSession } from '../src/sessions/add.ts'
import { GM_ASK_JOB } from '../src/sessions/gm-call.ts'
import { outboxInto } from './outbox.ts'
import { resetSettings } from './reset-settings.ts'
import { addCampaign, addMember, addPerson } from './rows.ts'

/**
 * A Session 0 before its table starts: it goes on the calendar, and it is for
 * the GM and everybody with a place, who aren't on the roster yet.
 */
const DAY = 24 * 3600
const now = () => Math.floor(Date.now() / 1000)
const NOT_AT_TABLE = ['waits', 'stranger']

const campaign = async () =>
  (await db(env).select().from(schema.campaigns).where(eq(schema.campaigns.id, 'umbra')).get())!
const sessions = () =>
  db(env).select().from(schema.sessions).orderBy(asc(schema.sessions.startsAt)).all()

async function sessionZero(startsAt = now() + 2 * DAY): Promise<string> {
  const added = await addSession(env, await campaign(), { startsAt, title: 'Session 0' }, 'gm')
  if (!added.ok) throw new Error(added.why)
  return added.sessionId
}

/** Who the bot opens a DM with, from here on. */
function dmsInto(): string[] {
  const told: string[] = []
  globalThis.fetch = (async (_: RequestInfo | URL, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {}
    if (body.recipient_id) told.push(body.recipient_id)
    return Response.json({ id: 'dm-1' })
  }) as typeof fetch
  return told
}

beforeEach(async () => {
  for (const name of [
    'publications',
    'poll_responses',
    'poll_dates',
    'date_polls',
    'jobs',
    'attendance',
    'sessions',
    'audit_log',
    'signups',
    'server_requests',
    'campaign_members',
    'campaigns',
    'users'
  ])
    await env.DB.prepare(`DELETE FROM ${name}`).run()
  await resetSettings()
  await setSetting(env, SETTING_KEYS.guildId, 'g-zero', FIRST_CIRCLE_ID)
  await addCampaign('umbra', {
    name: 'Umbra',
    state: 'FORMING',
    circleId: FIRST_CIRCLE_ID,
    playerDms: 1,
    recurrenceAnchor: now() + 10 * DAY,
    intervalWeeks: 1
  })
  await addMember('umbra', 'gm', { role: 'gm' })
  for (const [userId, state] of [
    ['ada', 'in'],
    ['waits', 'waitlisted']
  ] as const) {
    await addPerson(userId)
    await db(env)
      .insert(schema.signups)
      .values({ targetType: 'campaign_forming', targetId: 'umbra', userId, state })
  }
  await addPerson('stranger')
})

describe('a Session 0 before the table starts', () => {
  it('has to be named, since the count starts with the table', async () => {
    const unnamed = { startsAt: now() + DAY }
    expect(await addSession(env, await campaign(), unnamed, 'gm')).toEqual({
      ok: false,
      why: 'needs-name'
    })
  })

  it('stays the only session until the table starts, and stays when it does', async () => {
    const id = await sessionZero()
    expect(await materialiseHorizon(env, new Date())).toEqual([])
    expect((await sessions()).map(row => row.id)).toEqual([id])
    const reminder = await db(env)
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.id, `session.day-of:${id}`))
      .get()
    expect(reminder?.state).toBe('pending')

    await transition(env, 'umbra', 'RUNNING', 'gm')
    await materialiseHorizon(env, new Date())
    const rows = await sessions()
    expect(rows[0]).toMatchObject({ id, title: 'Session 0', number: null })
    expect(rows[1]?.number).toBe(1)
  })

  it('is on the Discord event list, and the hourly check leaves it there', async () => {
    const id = await sessionZero()
    const sent: OutboxMessage[] = []
    globalThis.fetch = (async () => Response.json([])) as typeof fetch
    await reconcileDiscordEvents({ ...env, OUTBOX: outboxInto(() => sent) } as Env, new Date())
    expect(sent.map(m => [m.kind, m.sessionId])).toEqual([['discord.event.upsert', id]])
  })

  it('is for its GM and everybody with a place, and nobody else', async () => {
    const id = await sessionZero()
    expect((await attendanceRows(env, id)).map(row => [row.userId, row.onRoster])).toEqual([
      ['gm', true],
      ['ada', true]
    ])
    const from = now()
    const { rows } = await agendaBetween(env, from, from + 7 * DAY, new Date())
    expect(rows.map(row => [row.sessionId, row.rosterSize])).toEqual([[id, 2]])

    for (const userId of ['gm', 'ada', ...NOT_AT_TABLE]) {
      const at = !NOT_AT_TABLE.includes(userId)
      const viewer = await viewerIn(env, userId, FIRST_CIRCLE_ID)
      const mine = await agendaFor(env, viewer, 'mine', new Date())
      expect([userId, mine.rows.map(row => row.canAnswer)]).toEqual([userId, at ? [true] : []])
      expect((await upcomingFor(env, userId, new Date())).length).toBe(at ? 1 : 0)
      const seen = await whosIn(env, userId, id, new Date())
      expect(typeof seen === 'string' ? seen : seen.rows.length).toBe(at ? 2 : 'not-yours')
      expect((await feedFor(env, `t-${userId}`))?.events.length).toBe(at ? 1 : 0)
    }
  })

  it('takes answers from somebody with a place, and only from them', async () => {
    const id = await sessionZero()
    expect(await answerSession(env, id, { person: 'ada' }, 'in')).toEqual({ ok: true })
    for (const person of NOT_AT_TABLE) {
      expect(await answerSession(env, id, { person }, 'in')).toMatchObject({ refused: 'not-yours' })
    }
    const answers = await db(env).select().from(schema.attendance).all()
    expect(answers.map(row => [row.userId, row.intent])).toEqual([['ada', 'in']])
  })

  it('reaches them by DM, where a poll for the slot still does not', async () => {
    const id = await sessionZero()
    const told = dmsInto()
    const about = { campaignId: 'umbra', targetId: id, content: 'Today' }
    expect(await dmPlayers(env, { ...about, label: 'poll-dm' })).toEqual([])
    expect(await dmPlayers(env, { ...about, label: 'day-of-dm', signedUp: true })).toEqual(['ada'])
    expect(told).toEqual(['ada'])
    await switchOff(env, 'ada', new Date())
    expect(await dmPlayers(env, { ...about, label: 'after', signedUp: true })).toEqual([])
  })

  it('leaves the calendar while its GM is switched off, and comes back with them', async () => {
    const id = await sessionZero()
    await db(env).update(schema.users).set({ feedToken: 't-ada' }).where(eq(schema.users.id, 'ada'))
    await switchOff(env, 'gm', new Date())
    expect(await loadProjectionTarget(env, id)).toBeUndefined()
    expect((await feedFor(env, 't-ada'))?.events).toEqual([])
    await switchOn(env, 'gm')
    expect((await feedFor(env, 't-ada'))?.events).toHaveLength(1)
  })

  it('leaves number one to the first evening after it, held then or already played', async () => {
    const anchor = (await campaign()).recurrenceAnchor!
    await sessionZero(anchor)
    await transition(env, 'umbra', 'RUNNING', 'gm')
    // A day after that evening: the Session 0 is behind the table.
    await materialiseHorizon(env, new Date((anchor + DAY) * 1000))
    const rows = await sessions()
    expect(rows.slice(0, 2).map(row => [row.title, row.number])).toEqual([
      ['Session 0', null],
      [null, 1]
    ])
    expect(rows[1]!.startsAt).toBeGreaterThan(anchor + 6 * DAY)
  })

  it('has the count start with the table, whichever evening it was held on', async () => {
    const anchor = now() - 16 * DAY
    await db(env)
      .update(schema.campaigns)
      .set({ recurrenceAnchor: anchor, createdAt: anchor - DAY })
    const zero = { kind: 'campaign_session', campaignId: 'umbra', title: 'Session 0' } as const
    const startsAt = anchor + 7 * DAY
    await db(env)
      .insert(schema.sessions)
      .values({ ...zero, id: 'zero', state: 'PLAYED', startsAt, endsAt: startsAt + 3600 })
    await transition(env, 'umbra', 'RUNNING', 'gm')
    await materialiseHorizon(env, new Date())
    const rows = await sessions()
    expect(rows[1]?.number).toBe(1)
    expect(rows[1]!.startsAt).toBeGreaterThan(now())
  })

  it('keeps the count of a game already under way elsewhere', async () => {
    const anchor = now() - 20 * DAY
    await db(env).update(schema.campaigns).set({ recurrenceAnchor: anchor })
    await sessionZero(now() + 3600 * 12)
    await transition(env, 'umbra', 'RUNNING', 'gm')
    expect((await campaign()).recurrenceAnchor).toBe(anchor)
  })

  it('gives the first evening back when it is called off before the table starts', async () => {
    const anchor = (await campaign()).recurrenceAnchor!
    await sessionZero(anchor)
    await db(env).update(schema.sessions).set({ state: 'CANCELLED' })
    await transition(env, 'umbra', 'RUNNING', 'gm')
    await materialiseHorizon(env, new Date())
    const first = (await sessions()).find(row => row.number === 1)
    expect(first?.startsAt).toBe(anchor)
  })

  it('keeps its yes button on the day, since more people may sign up', async () => {
    const id = await sessionZero()
    for (const person of ['ada', 'gm']) await answerSession(env, id, { person }, 'in')
    const view = async () =>
      JSON.stringify(
        renderDayOfPost({
          target: (await loadProjectionTarget(env, id))!,
          rows: await attendanceRows(env, id),
          asOf: new Date()
        }).components
      )
    expect(await view()).toContain(HELL_YEAH)
    await transition(env, 'umbra', 'RUNNING', 'gm')
    expect(await view()).not.toContain(HELL_YEAH)
  })

  it('is not locked by the start while a poll is moving it', async () => {
    const id = await sessionZero()
    await db(env)
      .update(schema.sessions)
      .set({ startsAt: now() - 60, endsAt: now() + 3600 })
    const startsAt = now() + 4 * DAY
    await openPoll(env, {
      actor: { person: 'gm' },
      targetSessionId: id,
      channelId: 'c-1',
      dates: [{ startsAt, endsAt: startsAt + 3600, source: '' }],
      now: new Date()
    })
    await transition(env, 'umbra', 'RUNNING', 'gm')
    expect((await sessions())[0]?.state).toBe('SCHEDULED')
  })

  it('is locked by the start when the poll to move it has lapsed', async () => {
    const id = await sessionZero()
    await db(env)
      .update(schema.sessions)
      .set({ startsAt: now() - 60, endsAt: now() + 3600 })
    const startsAt = now() + 4 * DAY
    await openPoll(env, {
      actor: { person: 'gm' },
      targetSessionId: id,
      channelId: 'c-1',
      dates: [{ startsAt, endsAt: startsAt + 3600, source: '' }],
      now: new Date()
    })
    await db(env).update(schema.datePolls).set({ closesAt: 1 })
    await transition(env, 'umbra', 'RUNNING', 'gm')
    expect((await sessions())[0]?.state).toBe('LOCKED')
  })

  it('is not put on hold by the start when a poll has just moved it', async () => {
    const id = await sessionZero()
    await answerSession(env, id, { person: 'ada' }, 'out')
    const startsAt = now() + 4 * DAY
    const poll = await openPoll(env, {
      actor: { person: 'gm' },
      targetSessionId: id,
      channelId: 'c-1',
      dates: [{ startsAt, endsAt: startsAt + 3600, source: '' }],
      now: new Date()
    })
    if (!poll.ok) throw new Error(poll.reason)
    const [date] = await db(env).select().from(schema.pollDates).all()
    await applyOutcomes(env, poll.pollId, [date!.id])
    await transition(env, 'umbra', 'RUNNING', 'gm')
    expect((await sessions())[0]?.state).toBe('SCHEDULED')
  })

  it('goes on hold when the poll open over the start closes with no winner', async () => {
    const id = await sessionZero()
    await answerSession(env, id, { person: 'ada' }, 'out')
    const startsAt = now() + 4 * DAY
    const poll = await openPoll(env, {
      actor: { person: 'gm' },
      targetSessionId: id,
      channelId: 'c-1',
      dates: [{ startsAt, endsAt: startsAt + 3600, source: '' }],
      now: new Date()
    })
    if (!poll.ok) throw new Error(poll.reason)
    await transition(env, 'umbra', 'RUNNING', 'gm')
    expect((await sessions())[0]?.state).toBe('SCHEDULED')
    await applyOutcomes(env, poll.pollId, [])
    expect((await sessions())[0]?.state).toBe('JEOPARDY')
  })

  it('starts the count at one, even with a poll open to move it', async () => {
    const anchor = (await campaign()).recurrenceAnchor!
    const id = await sessionZero(anchor)
    const startsAt = anchor + 2 * DAY
    const poll = await openPoll(env, {
      actor: { person: 'gm' },
      targetSessionId: id,
      channelId: 'c-1',
      dates: [{ startsAt, endsAt: startsAt + 3600, source: '' }],
      now: new Date()
    })
    if (!poll.ok) throw new Error(poll.reason)
    await transition(env, 'umbra', 'RUNNING', 'gm')
    await materialiseHorizon(env, new Date())
    await applyOutcomes(env, poll.pollId, [])
    const first = (await sessions()).find(row => row.number !== null)
    expect(first?.number).toBe(1)
    expect(first!.startsAt).toBeGreaterThan(anchor + 6 * DAY)
  })

  it('drops the answer of somebody who has lost their place, when the table starts', async () => {
    const id = await sessionZero()
    await answerSession(env, id, { person: 'ada' }, 'in')
    const startsAt = now() + 4 * DAY
    const poll = await openPoll(env, {
      actor: { person: 'gm' },
      targetSessionId: id,
      channelId: 'c-1',
      dates: [{ startsAt, endsAt: startsAt + 3600, source: '' }],
      now: new Date()
    })
    if (!poll.ok) throw new Error(poll.reason)
    const [date] = await db(env).select().from(schema.pollDates).all()
    await db(env).insert(schema.pollResponses).values({ pollDateId: date!.id, userId: 'ada' })
    await db(env)
      .update(schema.signups)
      .set({ state: 'interested' })
      .where(eq(schema.signups.userId, 'ada'))
    await db(env)
      .update(schema.users)
      .set({ discordId: '900' as DiscordId })
      .where(eq(schema.users.id, 'ada'))
    await db(env).update(schema.datePolls).set({ openedBy: 'ada' })
    await transition(env, 'umbra', 'RUNNING', 'gm')
    const answers = await db(env).select().from(schema.attendance).all()
    expect(answers.map(row => row.userId)).not.toContain('ada')
    expect(await db(env).select().from(schema.pollResponses).all()).toEqual([])
    expect((await db(env).select().from(schema.datePolls).get())?.openedBy).toBeNull()
  })

  it.each([
    ['goes on hold when a poll keeps its date', null, 'JEOPARDY'],
    ['goes on hold when whoever ticked the date a poll keeps is out since', -60, 'JEOPARDY'],
    ['stays on when whoever was out has ticked the date a poll keeps since', 60, 'SCHEDULED']
  ])('%s', async (_, ticked, state) => {
    const id = await sessionZero()
    await answerSession(env, id, { person: 'ada' }, 'out')
    const { startsAt, endsAt } = (await sessions())[0]!
    const poll = await openPoll(env, {
      actor: { person: 'gm' },
      targetSessionId: id,
      channelId: 'c-1',
      dates: [{ startsAt, endsAt, source: '' }],
      now: new Date()
    })
    if (!poll.ok) throw new Error(poll.reason)
    await transition(env, 'umbra', 'RUNNING', 'gm')
    const [date] = await db(env).select().from(schema.pollDates).all()
    if (ticked !== null)
      await db(env)
        .insert(schema.pollResponses)
        .values({ pollDateId: date!.id, userId: 'ada', respondedAt: now() + ticked })
    await applyOutcomes(env, poll.pollId, [date!.id])
    expect(await applyFollowUp(env, poll.pollId, id, startsAt)).toBe(false)
    expect((await sessions())[0]?.state).toBe(state)
  })

  it('comes off hold when a poll keeps its date and whoever was out ticked it', async () => {
    const id = await sessionZero()
    await transition(env, 'umbra', 'RUNNING', 'gm')
    await answerSession(env, id, { person: 'ada' }, 'out')
    const { startsAt, endsAt, state } = (await sessions()).find(row => row.id === id)!
    expect(state).toBe('JEOPARDY')
    const poll = await openPoll(env, {
      actor: { person: 'gm' },
      targetSessionId: id,
      channelId: 'c-1',
      dates: [{ startsAt, endsAt, source: '' }],
      now: new Date()
    })
    if (!poll.ok) throw new Error(poll.reason)
    const [date] = await db(env).select().from(schema.pollDates).all()
    await db(env)
      .insert(schema.pollResponses)
      .values({ pollDateId: date!.id, userId: 'ada', respondedAt: now() + 60 })
    await applyOutcomes(env, poll.pollId, [date!.id])
    await applyFollowUp(env, poll.pollId, id, startsAt)
    expect((await sessions()).find(row => row.id === id)?.state).not.toBe('JEOPARDY')
  })

  it('comes off hold when a poll changes only its closing time, and a retry finishes the job', async () => {
    const id = await sessionZero()
    await transition(env, 'umbra', 'RUNNING', 'gm')
    await answerSession(env, id, { person: 'ada' }, 'out')
    const { startsAt, endsAt } = (await sessions()).find(row => row.id === id)!
    const sooner = endsAt - 1800
    const poll = await openPoll(env, {
      actor: { person: 'gm' },
      targetSessionId: id,
      channelId: 'c-1',
      dates: [{ startsAt, endsAt: sooner, source: '' }],
      now: new Date()
    })
    if (!poll.ok) throw new Error(poll.reason)
    const [date] = await db(env).select().from(schema.pollDates).all()
    await db(env)
      .insert(schema.pollResponses)
      .values({ pollDateId: date!.id, userId: 'ada', respondedAt: now() + 60 })
    await applyOutcomes(env, poll.pollId, [date!.id])
    // A first try wrote the session and got no further.
    await db(env).update(schema.sessions).set({ endsAt: sooner }).where(eq(schema.sessions.id, id))
    expect(await applyFollowUp(env, poll.pollId, id, startsAt, endsAt)).toBe(true)
    const assume = await db(env)
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.id, `attendance.assume:${id}`))
      .get()
    expect(assume?.runAt).toBe(sooner)
    expect((await sessions()).find(row => row.id === id)?.state).not.toBe('JEOPARDY')
  })

  it('is locked when its poll closes with no winner while it is played', async () => {
    const id = await sessionZero()
    await answerSession(env, id, { person: 'ada' }, 'out')
    const startsAt = now() + 4 * DAY
    const endsAt = startsAt + 3600
    const poll = await openPoll(env, {
      actor: { person: 'gm' },
      targetSessionId: id,
      channelId: 'c-1',
      dates: [{ startsAt, endsAt, source: '' }],
      now: new Date()
    })
    if (!poll.ok) throw new Error(poll.reason)
    await db(env)
      .update(schema.sessions)
      .set({ startsAt: now() - 60, endsAt: now() + 3600 })
    await transition(env, 'umbra', 'RUNNING', 'gm')
    await applyOutcomes(env, poll.pollId, [])
    expect((await sessions())[0]?.state).toBe('LOCKED')
  })

  it('drops the answers of somebody its GM takes off the roster with no signup', async () => {
    const id = await sessionZero()
    await addPerson('bob')
    await addMember('umbra', 'bob')
    await answerSession(env, id, { person: 'bob' }, 'in')
    await answerSession(env, id, { person: 'ada' }, 'in')
    await removeMember(env, 'umbra', 'bob', 'gm')
    const answers = await db(env).select().from(schema.attendance).all()
    expect(answers.map(row => row.userId)).toEqual(['ada'])
  })

  it('stays on once locked, whoever is out, when the table starts', async () => {
    const id = await sessionZero()
    await answerSession(env, id, { person: 'ada' }, 'out')
    await lockSession(env, id, 'gm')
    await transition(env, 'umbra', 'RUNNING', 'gm')
    const [listed] = await upcomingFor(env, 'gm', new Date())
    expect(standingOf(listed!)).toBe('on — 1 person of 2 out')
    const came = await assumeAttendance(env, (await loadProjectionTarget(env, id))!)
    expect(came.map(row => [row.userId, row.attended])).toEqual([
      ['ada', false],
      ['gm', true]
    ])
  })

  it('marks as there whoever said yes, when the table starts during it', async () => {
    const id = await sessionZero()
    await answerSession(env, id, { person: 'ada' }, 'in')
    await answerSession(env, id, { person: 'gm' }, 'out')
    await db(env)
      .update(schema.sessions)
      .set({ startsAt: now() - 3600, endsAt: now() + 3600 })
    await transition(env, 'umbra', 'RUNNING', 'gm')
    expect(await answerSession(env, id, { person: 'gm' }, 'in')).toMatchObject({
      refused: 'closed'
    })
    const came = await assumeAttendance(env, (await loadProjectionTarget(env, id))!)
    expect(came.map(row => [row.userId, row.attended])).toEqual([
      ['ada', true],
      ['gm', false]
    ])
  })

  it('is back on after a break in which whoever could not make it left', async () => {
    const id = await sessionZero()
    await answerSession(env, id, { person: 'ada' }, 'out')
    await transition(env, 'umbra', 'RUNNING', 'gm')
    await transition(env, 'umbra', 'HIATUS', 'gm')
    await removeMember(env, 'umbra', 'ada', 'gm')
    expect((await sessions())[0]?.state).toBe('JEOPARDY')
    await transition(env, 'umbra', 'RUNNING', 'gm')
    expect((await sessions())[0]?.state).toBe('SCHEDULED')
  })

  it('goes on hold when the table starts, if somebody has said they cannot make it', async () => {
    const id = await sessionZero()
    await answerSession(env, id, { person: 'ada' }, 'out')
    expect((await sessions())[0]?.state).toBe('SCHEDULED')
    await transition(env, 'umbra', 'RUNNING', 'gm')
    expect((await sessions())[0]?.state).toBe('JEOPARDY')
    const ask = await db(env)
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.id, `${GM_ASK_JOB}:${id}`))
      .get()
    expect(ask?.state).toBe('pending')
  })

  it('is not put on hold by a campaign concluded before it starts, whoever is out', async () => {
    const id = await sessionZero()
    await answerSession(env, id, { person: 'ada' }, 'out')
    expect((await sessions())[0]?.state).toBe('SCHEDULED')
    await transition(env, 'umbra', 'CONCLUDED', 'gm')
    expect((await sessions())[0]?.state).toBe('SCHEDULED')
    const ask = await db(env)
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.id, `${GM_ASK_JOB}:${id}`))
      .get()
    expect(ask).toBeUndefined()
    const party = await db(env).select().from(schema.campaignMembers).all()
    expect(party.map(row => row.userId)).toContain('ada')
  })

  it('takes their answer back with the place of somebody who leaves', async () => {
    const id = await sessionZero()
    await joinForming(env, 'umbra', 'gm')
    for (const person of ['ada', 'gm']) {
      await answerSession(env, id, { person }, 'in')
      await leaveForming(env, 'umbra', person)
    }
    expect((await attendanceRows(env, id)).map(row => [row.userId, row.intent])).toEqual([
      ['gm', 'in']
    ])
  })

  it('takes no signup from its own GM, who would use up a seat', async () => {
    const viewer = { userId: 'gm', organiser: true }
    expect(await signUp(env, 'umbra', { person: 'gm' }, 'seat', viewer)).toMatchObject({
      refused: 'closed',
      message: 'You’re already on this campaign’s roster, so there’s nothing to sign up for.'
    })
  })

  it('leaves out a ghost who signed up, and still shows its GM a test table', async () => {
    const id = await sessionZero()
    await addMember('umbra', 'ada', { ghost: 1 })
    expect((await attendanceRows(env, id)).map(row => row.userId)).toEqual(['gm'])
    await joinForming(env, 'umbra', 'gm')
    await db(env).update(schema.campaigns).set({ staging: 1 })
    expect((await feedFor(env, 't-gm', 'umbra'))?.events.length).toBe(1)
  })

  it('DMs whoever signed up about a first day with no channel to ask in, until they are a ghost', async () => {
    const startsAt = now() + 4 * DAY
    const poll = await openPoll(env, {
      actor: { person: 'gm' },
      campaignId: 'umbra',
      channelId: undefined,
      dates: [{ startsAt, endsAt: startsAt + 3600, source: '' }],
      now: new Date()
    })
    if (!poll.ok) throw new Error(poll.reason)
    const told = dmsInto()
    const inner = globalThis.fetch
    const words: string[] = []
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/messages')) words.push(String(init?.body))
      return inner(input, init)
    }) as typeof fetch
    await dmPoll(env, poll.pollId, undefined)
    expect(told).toEqual(['ada'])
    expect(words.join()).toContain('is looking for its first day')

    const [date] = await db(env).select().from(schema.pollDates).all()
    await putMember(env, 'umbra', { userId: 'ada', role: 'player' }, 'gm')
    expect(await answerPoll(env, poll.pollId, { person: 'ada' }, [date!.id])).toMatchObject({
      ok: true
    })
    await putMember(env, 'umbra', { userId: 'ada', characterName: 'Vex' }, 'gm')
    expect(await db(env).select().from(schema.pollResponses).all()).toHaveLength(1)
    await putMember(env, 'umbra', { userId: 'ada', ghost: true }, 'gm')
    expect(await db(env).select().from(schema.pollResponses).all()).toEqual([])

    // Added to the roster as one from the start, too.
    await db(env).delete(schema.campaignMembers).where(eq(schema.campaignMembers.userId, 'ada'))
    await db(env).insert(schema.pollResponses).values({ pollDateId: date!.id, userId: 'ada' })
    await putMember(env, 'umbra', { userId: 'ada', ghost: true }, 'gm')
    expect(await db(env).select().from(schema.pollResponses).all()).toEqual([])
  })

  it('stops counting the days of somebody who leaves before the first one is found', async () => {
    const startsAt = now() + 4 * DAY
    const poll = await openPoll(env, {
      actor: { person: 'gm' },
      campaignId: 'umbra',
      channelId: undefined,
      dates: [{ startsAt, endsAt: startsAt + 3600, source: '' }],
      now: new Date()
    })
    if (!poll.ok) throw new Error(poll.reason)
    const [date] = await db(env).select().from(schema.pollDates).all()
    expect(await answerPoll(env, poll.pollId, { person: 'ada' }, [date!.id])).toMatchObject({
      ok: true
    })
    await leaveForming(env, 'umbra', 'ada')
    expect(await db(env).select().from(schema.pollResponses).all()).toEqual([])
  })

  it('counts everybody it is for in a poll to move it, and DMs them', async () => {
    const id = await sessionZero()
    const startsAt = now() + 4 * DAY
    const poll = await openPoll(env, {
      actor: { person: 'gm' },
      targetSessionId: id,
      channelId: 'c-1',
      dates: [{ startsAt, endsAt: startsAt + 3600, source: '' }],
      now: new Date()
    })
    if (!poll.ok) throw new Error(poll.reason)
    expect((await pollView(env, poll.pollId, new Date()))?.rosterSize).toBe(2)
    expect((await campaignPolls(env, 'umbra')).polls[0]?.rosterSize).toBe(2)
    const [date] = await db(env).select().from(schema.pollDates).all()
    await db(env).insert(schema.pollResponses).values({ pollDateId: date!.id, userId: 'ada' })
    const vote = await answerPoll(env, poll.pollId, { person: 'waits' }, [date!.id])
    expect(vote).toEqual({ ok: false, reason: 'not-at-table' })
    const from = {} as Interaction
    const opened = {
      openedBy: 'ada',
      circleId: FIRST_CIRCLE_ID,
      campaignId: 'umbra',
      targetSessionId: id
    }
    expect(await mayCanonise(env, opened, from, 'ada')).toBe(false)
    expect(await mayCanonise(env, opened, from, 'gm')).toBe(true)
    const told = dmsInto()
    await dmPoll(env, poll.pollId, 'm-1')
    expect(told).toEqual(['ada'])
    await leaveForming(env, 'umbra', 'ada')
    expect(await db(env).select().from(schema.pollResponses).all()).toEqual([])
  })
})
