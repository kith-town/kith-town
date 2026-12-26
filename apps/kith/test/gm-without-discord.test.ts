import { env } from 'cloudflare:test'
import { eq, like } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Env } from '../src/env.ts'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import { materialiseHorizon } from '../src/campaigns/materialise.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { armNews } from '../src/notify/news-job.ts'
import { emailNews } from '../src/notify/table-news.ts'
import { APPLY_JOB } from '../src/polls/apply-job.ts'
import { moveSession } from '../src/polls/move.ts'
import { openPoll } from '../src/polls/open.ts'
import { switchOff } from '../src/privacy/switch-off.ts'
import { gmAnswered } from '../src/sessions/gm-answered.ts'
import { cancelSession } from '../src/sessions/lifecycle.ts'
import { NO_SITES, testEnv, visitor } from './helpers.ts'
import { emailInto, type SentEmail } from './outbox.ts'

/**
 * Running a table without Discord (Jrvs, 16 Dec: "GMs without Discord can run
 * tables"): somebody who signed up by email starts a circle of their own, makes
 * a table in it, starts it on a schedule, and the evenings come, with no
 * Discord server, no bot and no Discord call naming them.
 */
const app = createApp()
let discord: string[] = []
let emails: SentEmail[] = []

/** What Duality.town says of a campaign, for the one test that plays there. */
let duality: Env['DUALITY_TOWN']
const bindings = () =>
  testEnv({
    ...NO_SITES,
    ...(duality ? { DUALITY_TOWN: duality } : {}),
    CONSOLE_SESSION_SECRET: undefined,
    DISCORD_CLIENT_SECRET: undefined,
    EMAIL: emailInto(() => emails)
  })

const call = visitor(bindings)

/** Two turns of the clock: what is owed, then the emails that arms. */
async function tick(): Promise<void> {
  await drainJobs(bindings())
  await drainJobs(bindings())
}

async function signUp(name: string, email: string): Promise<{ cookie: string; person: string }> {
  const made = await call('/auth/sign-up/', {
    method: 'POST',
    body: { name, email, password: 'a long enough password' }
  })
  expect(made.status).toBe(200)
  const cookie = (made.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
  await env.DB.prepare('UPDATE sign_in_accounts SET email_verified_at = ? WHERE password_email = ?')
    .bind(Date.now(), email)
    .run()
  const session = (await (await call('/api/v1/session', { cookie })).json()) as {
    user: { id: string }
  }
  return { cookie, person: session.user.id }
}

beforeEach(async () => {
  discord = []
  emails = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    discord.push(`${init?.method ?? 'GET'} ${url} ${String(init?.body ?? '')}`)
    return Response.json({ id: `msg-${discord.length}` })
  }) as typeof fetch
  for (const table of [
    'circle_settings',
    'publications',
    'stop_signs',
    'poll_responses',
    'poll_dates',
    'date_polls',
    'attendance',
    'audit_log',
    'jobs',
    'campaign_invites',
    'signups',
    'sessions',
    'campaign_members',
    'campaigns',
    'sign_in_sessions',
    'sign_in_tokens',
    'sign_in_attempts',
    'sign_in_accounts'
  ])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await env.DB.prepare('DELETE FROM users WHERE discord_user_id IS NULL').run()
})

describe('a GM without Discord', () => {
  it('starts a circle, makes a campaign, seats a player and runs it on a schedule', async () => {
    const gm = await signUp('Gale', 'gale@example.com')

    const circle = await call('/api/v1/circles', {
      method: 'POST',
      cookie: gm.cookie,
      body: { name: 'Thursday Folk' }
    })
    expect(circle.status).toBe(201)
    const circleId = ((await circle.json()) as { id: string }).id

    const table = await call(`/api/v1/circles/${circleId}/campaigns`, {
      method: 'POST',
      cookie: gm.cookie,
      body: { name: 'Lanterns' }
    })
    expect(table.status).toBe(201)
    const tableId = ((await table.json()) as { id: string }).id

    const invite = await call(`/api/v1/campaigns/${tableId}/invite`, { cookie: gm.cookie })
    expect(invite.status).toBe(200)
    const { code } = (await invite.json()) as { code: string }
    const player = await signUp('Pip', 'pip@example.com')
    const joined = await call(`/api/v1/invites/${code}`, {
      method: 'POST',
      cookie: player.cookie,
      body: {}
    })
    expect(joined.status).toBe(200)

    const weekFromNow = Math.floor(Date.now() / 1000) + 7 * 86_400
    const scheduled = await call(`/api/v1/campaigns/${tableId}`, {
      method: 'PATCH',
      cookie: gm.cookie,
      body: { recurrenceAnchor: weekFromNow, intervalWeeks: 1 }
    })
    expect(scheduled.status).toBe(200)
    const started = await call(`/api/v1/campaigns/${tableId}/transition`, {
      method: 'POST',
      cookie: gm.cookie,
      body: { to: 'RUNNING' }
    })
    expect(started.status).toBe(200)
    // The hourly cron makes the evenings; its jobs follow.
    await materialiseHorizon(bindings(), new Date())
    await tick()

    const evenings = await db(env)
      .select({ id: schema.sessions.id })
      .from(schema.sessions)
      .where(eq(schema.sessions.campaignId, tableId))
      .all()
    expect(evenings.length).toBeGreaterThan(0)

    // The table is theirs to run, and on the player's calendar.
    const tables = await call('/api/v1/me/tables', { cookie: gm.cookie })
    expect(JSON.stringify(await tables.json())).toContain(tableId)
    const agenda = (await (await call('/api/v1/me/agenda', { cookie: player.cookie })).json()) as {
      rows: { campaignId: string | null; role: string | null }[]
    }
    expect(agenda.rows.filter(row => row.campaignId === tableId).length).toBe(evenings.length)
    // Discord never heard of either of them, or of the table.
    expect(discord).toEqual([])
  })

  it('decides an evening put on hold in their Inbox, and calls it off', async () => {
    const gm = await signUp('Gale', 'gale@example.com')
    const circleId = (
      (await (
        await call('/api/v1/circles', { method: 'POST', cookie: gm.cookie, body: { name: 'Folk' } })
      ).json()) as { id: string }
    ).id
    const tableId = (
      (await (
        await call(`/api/v1/circles/${circleId}/campaigns`, {
          method: 'POST',
          cookie: gm.cookie,
          body: { name: 'Embers' }
        })
      ).json()) as { id: string }
    ).id
    // Gale made it, so Gale is its GM, with nothing more to do.
    const { code } = (await (
      await call(`/api/v1/campaigns/${tableId}/invite`, { cookie: gm.cookie })
    ).json()) as { code: string }
    const player = await signUp('Pip', 'pip@example.com')
    await call(`/api/v1/invites/${code}`, { method: 'POST', cookie: player.cookie, body: {} })
    await call(`/api/v1/campaigns/${tableId}`, {
      method: 'PATCH',
      cookie: gm.cookie,
      body: { recurrenceAnchor: Math.floor(Date.now() / 1000) + 7 * 86_400, intervalWeeks: 1 }
    })
    await call(`/api/v1/campaigns/${tableId}/transition`, {
      method: 'POST',
      cookie: gm.cookie,
      body: { to: 'RUNNING' }
    })
    await materialiseHorizon(bindings(), new Date())
    await tick()
    const evening = await db(env)
      .select({ id: schema.sessions.id, startsAt: schema.sessions.startsAt })
      .from(schema.sessions)
      .where(eq(schema.sessions.campaignId, tableId))
      .orderBy(schema.sessions.startsAt)
      .get()
    if (!evening) throw new Error('no evening')

    // Pip can't make it: on a table with no quorum, that puts it on hold.
    const out = await call(`/api/v1/sessions/${evening.id}/rsvp`, {
      method: 'PUT',
      cookie: player.cookie,
      body: { intent: 'out' }
    })
    expect(out.status).toBe(200)
    await tick()

    const inbox = (await (await call('/api/v1/me/inbox', { cookie: gm.cookie })).json()) as {
      items: { kind: string; id: string }[]
    }
    expect(inbox.items.map(item => item.id)).toContain(`on-hold:${evening.id}`)

    const called = await call(`/api/v1/sessions/${evening.id}/gm-call`, {
      method: 'POST',
      cookie: gm.cookie,
      body: { choice: 'cancel', startsAt: evening.startsAt }
    })
    expect(called.status).toBe(200)
    expect(((await called.json()) as { outcome: string }).outcome).toBe('cancelled')
    await tick()
    expect(discord).toEqual([])
  })

  /** Gale's running campaign with Pip in it, both with email turned on. */
  async function runningCampaign(name = 'Embers') {
    const gm = await signUp('Gale', 'gale@example.com')
    const made = await call('/api/v1/circles', {
      method: 'POST',
      cookie: gm.cookie,
      body: { name: 'Folk' }
    })
    const circleId = ((await made.json()) as { id: string }).id
    const table = await call(`/api/v1/circles/${circleId}/campaigns`, {
      method: 'POST',
      cookie: gm.cookie,
      body: { name }
    })
    const id = ((await table.json()) as { id: string }).id
    const invite = await call(`/api/v1/campaigns/${id}/invite`, { cookie: gm.cookie })
    const { code } = (await invite.json()) as { code: string }
    const player = await signUp('Pip', 'pip@example.com')
    await call(`/api/v1/invites/${code}`, { method: 'POST', cookie: player.cookie, body: {} })
    for (const { cookie } of [gm, player])
      expect(
        (
          await call('/api/v1/me/email-reminders', {
            method: 'PUT',
            cookie,
            body: { emailReminders: true }
          })
        ).status
      ).toBe(200)
    return { gm, player, id }
  }

  async function start(id: string, cookie: string) {
    await call(`/api/v1/campaigns/${id}`, {
      method: 'PATCH',
      cookie,
      body: { recurrenceAnchor: Math.floor(Date.now() / 1000) + 7 * 86_400, intervalWeeks: 1 }
    })
    await call(`/api/v1/campaigns/${id}/transition`, {
      method: 'POST',
      cookie,
      body: { to: 'RUNNING' }
    })
    await materialiseHorizon(bindings(), new Date())
    await tick()
    const evening = await firstEvening(id)
    if (!evening) throw new Error('no evening')
    return evening
  }

  const firstEvening = (id: string) =>
    db(env)
      .select()
      .from(schema.sessions)
      .where(eq(schema.sessions.campaignId, id))
      .orderBy(schema.sessions.startsAt)
      .get()

  interface PollItem {
    kind: 'poll'
    pollId: string
    session: { id: string } | null
    answered: boolean
    asks: boolean
    settles: boolean
    closeOnly: boolean
    roster: number
    dates: { id: string; startsAt: number; yes: number; mine: boolean; proposed: boolean }[]
  }

  async function pollIn(cookie: string): Promise<PollItem | undefined> {
    const inbox = (await (await call('/api/v1/me/inbox', { cookie })).json()) as {
      items: { kind: string }[]
    }
    return inbox.items.find(item => item.kind === 'poll') as PollItem | undefined
  }

  const answer = (pollId: string, cookie: string, dates: string[]) =>
    call(`/api/v1/polls/${pollId}/response`, { method: 'PUT', cookie, body: { dates } })
  const settle = (pollId: string, cookie: string, dateId: string | null) =>
    call(`/api/v1/polls/${pollId}/settle`, { method: 'POST', cookie, body: { dateId } })
  const to = (subject: RegExp) => emails.filter(e => subject.test(e.subject)).map(e => e.to)

  it('finds another date: a poll everybody answers in their Inbox, and the GM settles', async () => {
    const { gm, player, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)

    await call(`/api/v1/sessions/${evening.id}/rsvp`, {
      method: 'PUT',
      cookie: player.cookie,
      body: { intent: 'out' }
    })
    await tick()
    expect(to(/is on hold/)).toEqual(['gale@example.com'])

    const asked = await call(`/api/v1/sessions/${evening.id}/gm-call`, {
      method: 'POST',
      cookie: gm.cookie,
      body: { choice: 'move', startsAt: evening.startsAt }
    })
    expect(((await asked.json()) as { message: string }).message).toContain('everyone’s inbox')
    await tick()
    await tick()
    expect(to(/When can you play Embers/).sort()).toEqual(['gale@example.com', 'pip@example.com'])

    const forPip = await pollIn(player.cookie)
    expect(forPip).toMatchObject({ session: { id: evening.id }, asks: true, settles: false })
    const [first, second] = forPip!.dates
    expect((await answer(forPip!.pollId, player.cookie, [first!.id, second!.id])).status).toBe(200)
    expect((await pollIn(player.cookie))!.dates.map(d => d.mine).slice(0, 3)).toEqual([
      true,
      true,
      false
    ])
    // Not everybody yet, so nothing leads and there is nothing to settle.
    expect(await pollIn(gm.cookie)).toMatchObject({ asks: true, settles: false })
    expect((await answer(forPip!.pollId, gm.cookie, [second!.id])).status).toBe(200)
    const forGale = await pollIn(gm.cookie)
    expect(forGale).toMatchObject({ settles: true, roster: 2 })
    expect(forGale!.dates.filter(d => d.proposed).map(d => d.id)).toEqual([second!.id])

    // A player can't settle it, though it was their "out" that opened it.
    expect((await settle(forPip!.pollId, player.cookie, second!.id)).status).toBe(404)
    expect((await settle(forPip!.pollId, gm.cookie, 'not-a-date')).status).toBe(400)
    const picked = await settle(forPip!.pollId, gm.cookie, second!.id)
    expect(picked.status).toBe(200)
    expect(await picked.json()).toEqual({ outcome: 'picked' })
    expect((await settle(forPip!.pollId, gm.cookie, first!.id)).status).toBe(409)
    await tick()

    const [moved] = await db(env)
      .select()
      .from(schema.sessions)
      .where(eq(schema.sessions.id, evening.id))
      .all()
    expect(moved).toMatchObject({ startsAt: second!.startsAt, state: 'SCHEDULED' })
    await tick()
    expect(to(/has moved/).sort()).toEqual(['gale@example.com', 'pip@example.com'])
    expect(await pollIn(gm.cookie)).toBeUndefined()
    expect(await pollIn(player.cookie)).toBeUndefined()
    expect(discord).toEqual([])
  })

  it('opens no second poll once one is settled, while the first’s notice is still trying', async () => {
    const { gm, player, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    const poll = await moving(gm.cookie, player.cookie, evening)
    const opener = eq(schema.jobs.id, `session.reschedule:${evening.id}`)
    await db(env).update(schema.jobs).set({ state: 'pending' }).where(opener)
    expect((await settle(poll.pollId, gm.cookie, null)).status).toBe(200)
    expect(await db(env).select().from(schema.jobs).where(opener).get()).toMatchObject({
      state: 'cancelled'
    })
    await tick()
    expect(await db(env).select().from(schema.datePolls).all()).toHaveLength(1)
  })

  it('leaves a session where it is when no date works, and asks its GM again', async () => {
    const { gm, player, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    await call(`/api/v1/sessions/${evening.id}/rsvp`, {
      method: 'PUT',
      cookie: player.cookie,
      body: { intent: 'out' }
    })
    await tick()
    await call(`/api/v1/sessions/${evening.id}/gm-call`, {
      method: 'POST',
      cookie: gm.cookie,
      body: { choice: 'move', startsAt: evening.startsAt }
    })
    await tick()
    const poll = await pollIn(gm.cookie)
    const kept = await settle(poll!.pollId, gm.cookie, null)
    expect(await kept.json()).toEqual({ outcome: 'kept' })
    const inbox = (await (await call('/api/v1/me/inbox', { cookie: gm.cookie })).json()) as {
      items: { id: string }[]
    }
    expect(inbox.items.map(item => item.id)).toEqual([`on-hold:${evening.id}`])

    await call(`/api/v1/sessions/${evening.id}/gm-call`, {
      method: 'POST',
      cookie: gm.cookie,
      body: { choice: 'cancel', startsAt: evening.startsAt }
    })
    await tick()
    expect(to(/is off$/).sort()).toEqual(['gale@example.com', 'pip@example.com'])
    expect(discord).toEqual([])
  })

  /** Pip can't make it and Gale looks for another date: the poll it opens, as Pip's Inbox has it. */
  async function moving(gm: string, player: string, evening: { id: string; startsAt: number }) {
    await call(`/api/v1/sessions/${evening.id}/rsvp`, {
      method: 'PUT',
      cookie: player,
      body: { intent: 'out' }
    })
    await tick()
    await call(`/api/v1/sessions/${evening.id}/gm-call`, {
      method: 'POST',
      cookie: gm,
      body: { choice: 'move', startsAt: evening.startsAt }
    })
    await tick()
    const poll = await pollIn(player)
    if (!poll) throw new Error('no poll')
    return poll
  }

  it('hears "none of these work" once, and moves nothing that has been played', async () => {
    const { gm, player, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    const poll = await moving(gm.cookie, player.cookie, evening)
    expect(poll).toMatchObject({ answered: false, closeOnly: false })
    expect((await answer(poll.pollId, player.cookie, [])).status).toBe(200)
    expect(await pollIn(player.cookie)).toMatchObject({ answered: true, asks: true })

    for (const state of ['LOCKED', 'PLAYED'] as const) {
      await db(env).update(schema.sessions).set({ state }).where(eq(schema.sessions.id, evening.id))
      expect((await settle(poll.pollId, gm.cookie, poll.dates[0]!.id)).status).toBe(409)
    }
    expect(await pollIn(player.cookie)).toBeUndefined()
    expect(await pollIn(gm.cookie)).toMatchObject({ settles: true, asks: false, closeOnly: true })
    expect((await settle(poll.pollId, gm.cookie, poll.dates[0]!.id)).status).toBe(409)
    expect((await settle(poll.pollId, gm.cookie, null)).status).toBe(200)
    expect((await firstEvening(id))?.startsAt).toBe(evening.startsAt)
  })

  it('gives no first day to a campaign that has started', async () => {
    const { gm, id } = await runningCampaign()
    const day = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10)
    await call(`/api/v1/campaigns/${id}/poll`, {
      method: 'POST',
      cookie: gm.cookie,
      body: { dates: `${day} 19:00` }
    })
    await start(id, gm.cookie)
    const poll = await pollIn(gm.cookie)
    expect(poll).toMatchObject({ settles: true, asks: false, closeOnly: true })
    expect((await settle(poll!.pollId, gm.cookie, poll!.dates[0]!.id)).status).toBe(409)
  })

  it('gives each reader their own clock, or the campaign’s', async () => {
    const { gm, player, id } = await runningCampaign()
    await db(env)
      .update(schema.campaigns)
      .set({ timezone: 'Asia/Tokyo' })
      .where(eq(schema.campaigns.id, id))
    await db(env)
      .update(schema.users)
      .set({ timezone: 'America/New_York' })
      .where(eq(schema.users.id, player.person as never))
    const evening = await start(id, gm.cookie)
    await moveSession(bindings(), evening.id, {
      startsAt: evening.startsAt + 86_400,
      endsAt: evening.endsAt + 86_400
    })
    await tick()
    const said = (who: string) =>
      emails.find(e => e.to === who && /has moved/.test(e.subject))?.text ?? ''
    expect(said('pip@example.com')).toMatch(/ E[SD]T\. It was /)
    expect(said('gale@example.com')).toMatch(/ GMT\+9\. It was /)
  })

  it('says each move of a session, back to a date it has been on too', async () => {
    const { gm, id } = await runningCampaign()
    const { id: evening, startsAt } = await start(id, gm.cookie)
    const later = startsAt + 2 * 86_400
    const go = (when: number) =>
      moveSession(bindings(), evening, { startsAt: when, endsAt: when + 3600 })
    for (const when of [later, startsAt, later]) {
      await go(when)
      await tick()
    }
    expect(to(/has moved/).filter(e => e === 'pip@example.com')).toHaveLength(3)
    // Two moves before anybody heard of the first: one email, from the date they know.
    await go(startsAt + 86_400)
    await go(startsAt)
    await tick()
    const last = emails.filter(e => /has moved/.test(e.subject) && e.to === 'pip@example.com')
    expect(last).toHaveLength(4)
    expect(last[3]!.text).toBe(last[1]!.text)

    // Some may have been told of a move before it went back: they hear that too.
    await go(later)
    await env.DB.prepare("UPDATE jobs SET attempts = 1 WHERE id LIKE '%:moved:%'").run()
    await go(startsAt)
    await tick()
    expect(emails.at(-1)!.text).toMatch(/Session 1 is on [^.]+\.$/m)
    // Moved and back before the clock looked: nobody heard, so nobody is written to.
    const before = emails.length
    await go(later)
    await go(startsAt)
    await tick()
    expect(emails).toHaveLength(before)
  })

  it('tries an email again when the database failed on it', async () => {
    const { gm, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    await cancelSession(bindings(), evening.id)
    await env.DB.prepare('ALTER TABLE publications RENAME TO publications_away').run()
    const news = { what: 'called-off', sessionId: evening.id, label: 'cancelled' } as const
    try {
      await expect(emailNews(bindings(), news)).rejects.toThrow(/2 not told/)
    } finally {
      await env.DB.prepare('ALTER TABLE publications_away RENAME TO publications').run()
    }
    const down = { send: () => Promise.reject(new Error('busy')) } as unknown as SendEmail
    await expect(emailNews({ ...bindings(), EMAIL: down }, news)).rejects.toThrow(/2 not told/)
    await emailNews(bindings(), news)
    await emailNews(bindings(), news)
    expect(to(/is off$/).sort()).toEqual(['gale@example.com', 'pip@example.com'])
  })

  it('gives up on an address that always refuses, and not on the others', async () => {
    const { gm, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    await cancelSession(bindings(), evening.id)
    const kept = emailInto(() => emails)
    const EMAIL = {
      send: (message: SentEmail) =>
        message.to === 'pip@example.com'
          ? Promise.reject(new Error('suppressed'))
          : kept.send(message as never)
    } as unknown as SendEmail
    const news = { what: 'called-off', sessionId: evening.id, label: 'cancelled' } as const
    for (const tried of [0, 1, 2])
      await expect(emailNews({ ...bindings(), EMAIL }, news, tried)).rejects.toThrow(/1 not told/)
    await emailNews({ ...bindings(), EMAIL }, news, 3)
    expect(to(/is off$/)).toEqual(['gale@example.com'])
  })

  it('finishes an email whose run died before it was sent', async () => {
    const { gm, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    await cancelSession(bindings(), evening.id)
    const news = { what: 'called-off', sessionId: evening.id, label: 'cancelled' } as const
    await emailNews(bindings(), news)
    const cut = (claimedAt: number) =>
      db(env)
        .update(schema.publications)
        .set({ state: 'claimed', remoteId: null, publishedAt: null, claimedAt })
        .where(like(schema.publications.id, 'email:%:cancelled:%'))
    emails = []
    // Another run may still be sending it, until that is plainly over.
    await cut(Math.floor(Date.now() / 1000))
    await expect(emailNews(bindings(), news)).rejects.toThrow(/2 not told/)
    expect(emails).toEqual([])
    await cut(1)
    await emailNews(bindings(), news)
    expect(to(/is off$/).sort()).toEqual(['gale@example.com', 'pip@example.com'])
  })

  it('counts an email’s tries on, however often its post is retried', async () => {
    const news = { what: 'called-off', sessionId: 's', label: 'cancelled' } as const
    await armNews(bindings(), news, true)
    await db(env).update(schema.jobs).set({ attempts: 3 })
    await armNews(bindings(), news, true)
    expect(await db(env).select().from(schema.jobs).all()).toMatchObject([{ attempts: 3 }])
    await armNews(bindings(), news)
    expect(await db(env).select().from(schema.jobs).all()).toMatchObject([{ attempts: 0 }])
    // Called off again since: new news, though its post failed the first time.
    await db(env).update(schema.jobs).set({ attempts: 3, state: 'done' })
    await armNews(bindings(), { ...news, label: 'cancelled:1' }, true)
    expect(await db(env).select().from(schema.jobs).all()).toMatchObject([
      { attempts: 0, state: 'pending' }
    ])
  })

  it('gives the admin no poll nobody asked them about', async () => {
    const { gm, id } = await runningCampaign()
    const day = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10)
    await call(`/api/v1/campaigns/${id}/poll`, {
      method: 'POST',
      cookie: gm.cookie,
      body: { dates: `${day} 19:00` }
    })
    const poll = await pollIn(gm.cookie)
    const { circleId } = (await db(env)
      .select({ circleId: schema.campaigns.circleId })
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, id))
      .get())!
    const admin = await signUp('Ash', 'ash@example.com')
    await setSetting(env, SETTING_KEYS.adminUserId, admin.person, circleId!)
    await db(env)
      .delete(schema.campaignMembers)
      .where(eq(schema.campaignMembers.userId, gm.person as never))
    expect(await pollIn(admin.cookie)).toBeUndefined()
    expect((await settle(poll!.pollId, admin.cookie, null)).status).toBe(404)
  })

  it('lets the admin who looked for another date pick it, where nobody is GM', async () => {
    const { gm, player, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    const { circleId } = (await db(env)
      .select({ circleId: schema.campaigns.circleId })
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, id))
      .get())!
    const admin = await signUp('Ash', 'ash@example.com')
    await setSetting(env, SETTING_KEYS.adminUserId, admin.person, circleId!)
    await db(env)
      .delete(schema.campaignMembers)
      .where(eq(schema.campaignMembers.userId, gm.person as never))
    const poll = await moving(admin.cookie, player.cookie, evening)
    await answer(poll.pollId, player.cookie, [poll.dates[1]!.id])
    // Moved by hand since: the poll is still the one they asked for.
    await moveSession(bindings(), evening.id, {
      startsAt: evening.startsAt + 3600,
      endsAt: evening.endsAt + 3600
    })
    expect(await pollIn(admin.cookie)).toMatchObject({ settles: true, asks: false, over: false })
    expect((await settle(poll.pollId, admin.cookie, poll.dates[1]!.id)).status).toBe(200)
    await tick()

    // The next poll for that session is somebody else's.
    const other = await openPoll(bindings(), {
      actor: { person: player.person as never },
      targetSessionId: evening.id,
      campaignId: id,
      channelId: undefined,
      dates: [
        { startsAt: evening.startsAt + 9 * 86_400, endsAt: evening.endsAt + 9 * 86_400, source: '' }
      ],
      now: new Date()
    })
    if (!other.ok) throw new Error(other.reason)
    expect((await settle(other.pollId, admin.cookie, null)).status).toBe(404)
  })

  it('is told again when an objection comes back, however long the campaign’s name', async () => {
    const { gm, player, id } = await runningCampaign('The Lanterns of the Long Night Road')
    const evening = await start(id, gm.cookie)
    for (const intent of ['out', 'in', 'out']) {
      await call(`/api/v1/sessions/${evening.id}/rsvp`, {
        method: 'PUT',
        cookie: player.cookie,
        body: { intent }
      })
      await tick()
    }
    expect(to(/is on hold/)).toEqual(['gale@example.com', 'gale@example.com'])
  })

  const act = (evening: string, what: string, cookie: string, body: object = {}) =>
    call(`/api/v1/sessions/${evening}/${what}`, { method: 'POST', cookie, body })

  it('plays without somebody, and everybody is told it is on', async () => {
    const { gm, player, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    await call(`/api/v1/sessions/${evening.id}/rsvp`, {
      method: 'PUT',
      cookie: player.cookie,
      body: { intent: 'out' }
    })
    await tick()
    const inbox = (await (await call('/api/v1/me/inbox', { cookie: gm.cookie })).json()) as {
      items: { kind: string; outKey?: string }[]
    }
    const out = inbox.items.find(item => item.kind === 'on-hold')?.outKey
    const played = await act(evening.id, 'gm-call', gm.cookie, {
      choice: 'play',
      startsAt: evening.startsAt,
      out
    })
    expect(((await played.json()) as { outcome: string }).outcome).toBe('playing')
    await tick()
    expect(to(/ is on$/).sort()).toEqual(['gale@example.com', 'pip@example.com'])
    expect(discord).toEqual([])
  })

  it('hears of a new place or closing time, and of an answer a change took with it', async () => {
    const { gm, player, id } = await runningCampaign()
    await db(env).update(schema.campaigns).set({ usualPlace: 'Gale’s kitchen' })
    const evening = await start(id, gm.cookie)
    expect(evening).toMatchObject({ location: 'Gale’s kitchen', locationType: null })
    const change = async (body: object) => {
      const { startsAt, endsAt } = (await firstEvening(id))!
      const seen = { startsAt, endsAt }
      expect((await act(evening.id, 'change', gm.cookie, { seen, ...seen, ...body })).status).toBe(
        200
      )
    }
    const { startsAt, endsAt } = evening
    const last = (subject: RegExp) => emails.filter(e => subject.test(e.subject)).at(-1)?.text
    await change({ place: { location: 'The Attic' } })
    await tick()
    expect(to(/has a new place$/).sort()).toEqual(['gale@example.com', 'pip@example.com'])
    expect(last(/has a new place$/)).toContain('It’s now at The Attic.')
    await change({ endsAt: endsAt + 3600 })
    await tick()
    expect(to(/has a new closing time$/)).toHaveLength(2)
    expect(last(/has a new closing time$/)).toContain('Can’t make it?')
    // Locked, it takes no more answers.
    const state = (now: 'LOCKED' | 'SCHEDULED') =>
      db(env).update(schema.sessions).set({ state: now }).where(eq(schema.sessions.id, evening.id))
    await state('LOCKED')
    await change({ place: { location: 'The Loft' } })
    await tick()
    expect(last(/has a new place$/)).not.toContain('Can’t make it?')
    await state('SCHEDULED')
    // A new day and place in one: the email has both.
    await change({
      startsAt: startsAt + 86_400,
      endsAt: endsAt + 86_400,
      place: { location: 'The Cellar' }
    })
    await tick()
    expect(last(/has moved$/)).toContain('It’s now at The Cellar.')
    // An hour shorter than it was.
    expect(last(/has moved$/)).toContain('It ends ')

    await call(`/api/v1/sessions/${evening.id}/rsvp`, {
      method: 'PUT',
      cookie: player.cookie,
      body: { intent: 'out' }
    })
    emails = []
    await change({ startsAt, endsAt })
    await change({ startsAt: startsAt + 86_400, endsAt: endsAt + 86_400 })
    await tick()
    expect(to(/ is still on$/).sort()).toEqual(['gale@example.com', 'pip@example.com'])
    expect(last(/ is still on$/)).toContain('If you were out, say so again')
    expect(discord).toEqual([])
  })

  it('hears of a new regular day in one email, however many sessions go with it', async () => {
    const { gm, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    const made = await db(env).select().from(schema.sessions).all()
    expect(made.length).toBeGreaterThan(1)
    const res = await call(`/api/v1/campaigns/${id}`, {
      method: 'PATCH',
      cookie: gm.cookie,
      body: {
        recurrenceAnchor: evening.startsAt + 86_400,
        intervalWeeks: 1,
        sessionsMade: 'move'
      }
    })
    expect(res.status).toBe(200)
    await tick()
    expect(to(/ has new days$/).sort()).toEqual(['gale@example.com', 'pip@example.com'])
    const { text } = emails.find(e => / has new days$/.test(e.subject))!
    expect(text.match(/ is now /g)).toHaveLength(made.length)
    expect(discord).toEqual([])
  })

  it('hears that its "out" is gone when a session leaves its regular day and is put back', async () => {
    const { gm, player, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    const { startsAt, endsAt } = evening
    await call(`/api/v1/sessions/${evening.id}/rsvp`, {
      method: 'PUT',
      cookie: player.cookie,
      body: { intent: 'out' }
    })
    const day = 86_400
    await call(`/api/v1/campaigns/${id}`, {
      method: 'PATCH',
      cookie: gm.cookie,
      body: { recurrenceAnchor: startsAt + day, intervalWeeks: 1, sessionsMade: 'move' }
    })
    const back = await act(evening.id, 'change', gm.cookie, {
      seen: { startsAt: startsAt + day, endsAt: endsAt + day },
      startsAt,
      endsAt
    })
    expect(back.status).toBe(200)
    await tick()
    expect(to(/ is still on$/).sort()).toEqual(['gale@example.com', 'pip@example.com'])
  })

  it('hears a new day that a session called off and put back on would have lost', async () => {
    const { gm, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    await call(`/api/v1/campaigns/${id}`, {
      method: 'PATCH',
      cookie: gm.cookie,
      body: {
        recurrenceAnchor: evening.startsAt + 86_400,
        intervalWeeks: 1,
        sessionsMade: 'move'
      }
    })
    await act(evening.id, 'cancel', gm.cookie)
    // Its email hasn't gone when it is back on.
    await db(env)
      .update(schema.jobs)
      .set({ state: 'cancelled' })
      .where(eq(schema.jobs.kind, 'campaign.regular-moved'))
    await act(evening.id, 'restore', gm.cookie)
    await tick()
    expect(to(/ has a new day$/).sort()).toEqual(['gale@example.com', 'pip@example.com'])
  })

  it('counts a new regular day from the one it last heard of, when an email never went', async () => {
    const { gm, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    const { NEWS_JOB, armNewDays, newsJobId } = await import('../src/notify/news-job.ts')
    const day = 86_400
    const { startsAt } = evening
    const move = (was: number, to: number) => [
      { sessionId: evening.id, was, startsAt: to, cleared: false }
    ]
    const waiting = async () => {
      const row = await db(env)
        .select()
        .from(schema.jobs)
        .where(eq(schema.jobs.id, newsJobId('new-days', id)))
        .get()
      expect(row?.kind).toBe(NEWS_JOB)
      return row?.payload
    }
    await armNewDays(testEnv(), id, 'one', move(startsAt, startsAt + day))
    await armNewDays(testEnv(), id, 'two', move(startsAt + day, startsAt + 2 * day))
    expect(await waiting()).toMatchObject({
      moves: move(startsAt, startsAt + 2 * day)
    })
    // Of one they've heard moved on its own, an email that never went is no guide.
    await armNewDays(testEnv(), id, 'three', move(startsAt + 5 * day, startsAt + 6 * day))
    expect(await waiting()).toMatchObject({
      moves: move(startsAt + 5 * day, startsAt + 6 * day)
    })
    await db(env).update(schema.jobs).set({ state: 'done' })
    await armNewDays(testEnv(), id, 'four', move(startsAt, startsAt + 2 * day))
    // And changed on its own since: its email counts from there too.
    await db(env)
      .update(schema.sessions)
      .set({ startsAt: startsAt + 2 * day, endsAt: evening.endsAt + 2 * day })
      .where(eq(schema.sessions.id, evening.id))
    await act(evening.id, 'change', gm.cookie, {
      seen: { startsAt: startsAt + 2 * day, endsAt: evening.endsAt + 2 * day },
      startsAt: startsAt + 3 * day,
      endsAt: evening.endsAt + 3 * day
    })
    const moved = await db(env)
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.id, newsJobId('moved', evening.id)))
      .get()
    expect(moved?.payload).toMatchObject({ from: startsAt })
  })

  it('hears the day it knew when the regular day moves twice, and one of them again', async () => {
    const { gm, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    const { armNewDays, newsJobId } = await import('../src/notify/news-job.ts')
    const { startsAt, endsAt } = evening
    const day = 86_400
    const regular = async (days: number) => {
      const body = {
        recurrenceAnchor: startsAt + days * day,
        intervalWeeks: 1,
        sessionsMade: 'move'
      }
      const to = `/api/v1/campaigns/${id}`
      expect((await call(to, { method: 'PATCH', cookie: gm.cookie, body })).status).toBe(200)
    }
    await regular(1)
    // Posted, with its email still to go.
    const { jobs } = schema
    const post = await db(env)
      .select()
      .from(jobs)
      .where(eq(jobs.kind, 'campaign.regular-moved'))
      .get()
    await armNewDays(testEnv(), id, post!.id, (post!.payload as { moves: [] }).moves)
    await db(env).update(jobs).set({ state: 'done' }).where(eq(jobs.id, post!.id))
    await regular(2)
    const changed = await act(evening.id, 'change', gm.cookie, {
      seen: { startsAt: startsAt + 2 * day, endsAt: endsAt + 2 * day },
      startsAt: startsAt + 3 * day,
      endsAt: endsAt + 3 * day
    })
    expect(changed.status).toBe(200)
    const moved = await db(env)
      .select()
      .from(jobs)
      .where(eq(jobs.id, newsJobId('moved', evening.id)))
      .get()
    expect(moved?.payload).toMatchObject({ from: startsAt })
  })

  it('hears the day it knew when a session is moved and called off at once', async () => {
    const { gm, player, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    await call(`/api/v1/sessions/${evening.id}/rsvp`, {
      method: 'PUT',
      cookie: player.cookie,
      body: { intent: 'out' }
    })
    const { startsAt, endsAt } = evening
    const changed = await act(evening.id, 'change', gm.cookie, {
      seen: { startsAt, endsAt },
      startsAt: startsAt + 86_400,
      endsAt: endsAt + 86_400
    })
    expect(changed.status).toBe(200)
    await act(evening.id, 'cancel', gm.cookie)
    await tick()
    expect(to(/ is off$/).sort()).toEqual(['gale@example.com', 'pip@example.com'])
    const off = emails.find(e => / is off$/.test(e.subject))!.text
    expect(off).toContain('and had just moved to')
    await env.DB.prepare('UPDATE publications SET claimed_at = claimed_at - 10').run()
    await act(evening.id, 'restore', gm.cookie)
    await tick()
    const on = emails.find(e => / is back on$/.test(e.subject) && e.to === 'pip@example.com')!.text
    expect(on).toContain('say so again if you still are')
    expect(on).not.toContain('still stands')
    // The move itself waited while it was off.
    await db(env)
      .update(schema.jobs)
      .set({ runAt: 0 })
      .where(eq(schema.jobs.id, `campaign.news-email:moved:${evening.id}`))
    await tick()
    expect(to(/ has moved$/).sort()).toEqual(['gale@example.com', 'pip@example.com'])
  })

  it('hears each time a session is off, and each time it is back on', async () => {
    const { gm, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    const later = async () => {
      // Its emails are ordered by the second they were claimed in.
      await env.DB.prepare('UPDATE publications SET claimed_at = claimed_at - 10').run()
    }
    const both = ['gale@example.com', 'pip@example.com']
    for (const round of [1, 2]) {
      expect((await act(evening.id, 'cancel', gm.cookie)).status).toBe(200)
      await tick()
      expect(to(/ is off$/).sort()).toEqual([...both, ...both].slice(0, round * 2).sort())
      await later()
      expect((await act(evening.id, 'restore', gm.cookie)).status).toBe(200)
      await tick()
      expect(to(/ is back on$/).sort()).toEqual([...both, ...both].slice(0, round * 2).sort())
      await later()
      // One decision is told from the next by the second it was made in.
      if (round === 1) await new Promise(done => setTimeout(done, 1100))
    }
    // Being told again by a run that takes over from one that died: whoever it hadn't told.
    const told = like(schema.publications.id, '%:back-on:%')
    await db(env)
      .update(schema.publications)
      .set({ state: 'claimed', remoteId: null, publishedAt: null, claimedAt: 0 })
      .where(told)
    const job = await db(env)
      .select()
      .from(schema.jobs)
      .where(like(schema.jobs.id, '%:back-on:%'))
      .get()
    const news = job?.payload as Parameters<typeof emailNews>[1] & { what: 'back-on' }
    emails = []
    await emailNews(bindings(), { ...news, startsAt: news.startsAt - 86_400 })
    expect(to(/ is back on$/).sort()).toEqual(both)
    // Moved since: their answers were about another day.
    expect(emails[0]!.text).not.toContain('still stands')
    emails = []
    await emailNews(bindings(), { ...news, what: 'goes-ahead', startsAt: news.startsAt - 86_400 })
    expect(emails).toEqual([])
    // Back on before anybody heard it was off: nothing to say.
    emails = []
    await act(evening.id, 'cancel', gm.cookie)
    await act(evening.id, 'restore', gm.cookie)
    await tick()
    expect(emails).toEqual([])
    expect(discord).toEqual([])
  })

  it('tells nobody who has left that a session is off', async () => {
    const { gm, player, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    await moving(gm.cookie, player.cookie, evening)
    await db(env)
      .delete(schema.campaignMembers)
      .where(eq(schema.campaignMembers.userId, player.person as never))
    await db(env)
      .delete(schema.signups)
      .where(eq(schema.signups.userId, player.person as never))
    await call(`/api/v1/sessions/${evening.id}/gm-call`, {
      method: 'POST',
      cookie: gm.cookie,
      body: { choice: 'cancel', startsAt: evening.startsAt }
    })
    await cancelSession(bindings(), evening.id)
    await emailNews(bindings(), { what: 'called-off', sessionId: evening.id, label: 'cancelled' })
    expect(to(/is off$/)).toEqual(['gale@example.com'])
  })

  it('emails a guest who is coming, and nobody taken off the roster', async () => {
    const { gm, player, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    const said = (cookie: string) =>
      call(`/api/v1/sessions/${evening.id}/rsvp`, { method: 'PUT', cookie, body: { intent: 'in' } })
    await said(player.cookie)
    // Off the roster with no removal on record, they are a guest; removed, they are gone.
    await db(env)
      .delete(schema.campaignMembers)
      .where(eq(schema.campaignMembers.userId, player.person as never))
    await db(env)
      .delete(schema.signups)
      .where(eq(schema.signups.userId, player.person as never))
    // As a poll's move leaves it: nobody's old answer stands.
    await db(env).update(schema.attendance).set({ intent: null })
    const moveTo = (days: number) =>
      moveSession(bindings(), evening.id, {
        startsAt: evening.startsAt + days * 86_400,
        endsAt: evening.endsAt + days * 86_400
      })
    await moveTo(1)
    await tick()
    expect(to(/has moved/).sort()).toEqual(['gale@example.com', 'pip@example.com'])
    await db(env)
      .insert(schema.auditLog)
      .values({
        id: 'gone',
        actorUserId: gm.person as never,
        action: 'member.remove',
        targetType: 'campaign',
        targetId: id,
        detail: { userId: player.person }
      })
    emails = []
    await moveTo(2)
    await tick()
    expect(to(/has moved/)).toEqual(['gale@example.com'])
    // A ghost isn't told either, though nobody took them off.
    await db(env).delete(schema.auditLog).where(eq(schema.auditLog.id, 'gone'))
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: id, userId: player.person as never, role: 'player', ghost: 1 })
    emails = []
    await moveTo(4)
    await tick()
    expect(to(/has moved/)).toEqual(['gale@example.com'])
    await db(env).delete(schema.campaignMembers).where(eq(schema.campaignMembers.ghost, 1))
    // Back as a guest since.
    await db(env)
      .update(schema.attendance)
      .set({ intent: 'in', updatedAt: Math.floor(Date.now() / 1000) + 60 })
    emails = []
    await moveTo(3)
    await tick()
    expect(to(/has moved/).sort()).toEqual(['gale@example.com', 'pip@example.com'])
  })

  it('tells its players an evening is off though its GM’s account went off next', async () => {
    const { gm, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    await cancelSession(bindings(), evening.id, null, { noticeLater: true })
    await switchOff(bindings(), gm.person as never, new Date())
    await tick()
    expect(to(/is off$/)).toContain('pip@example.com')
  })

  it('lifts the hold when the date is kept and nobody is out any more', async () => {
    const { gm, player, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    await moving(gm.cookie, player.cookie, evening)
    await call(`/api/v1/sessions/${evening.id}/rsvp`, {
      method: 'PUT',
      cookie: player.cookie,
      body: { intent: 'in' }
    })
    const poll = await pollIn(gm.cookie)
    expect((await settle(poll!.pollId, gm.cookie, null)).status).toBe(200)
    expect(await firstEvening(id)).toMatchObject({ state: 'SCHEDULED' })
  })

  it('isn’t asked again while the date they picked is still being moved to', async () => {
    const { gm, player, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    const poll = await moving(gm.cookie, player.cookie, evening)
    expect((await settle(poll.pollId, gm.cookie, poll.dates[0]!.id)).status).toBe(200)
    expect(await firstEvening(id)).toMatchObject({ state: 'JEOPARDY' })
    const inbox = (await (await call('/api/v1/me/inbox', { cookie: gm.cookie })).json()) as {
      items: { kind: string }[]
    }
    expect(inbox.items.map(item => item.kind)).not.toContain('on-hold')
    const again = await call(`/api/v1/sessions/${evening.id}/gm-call`, {
      method: 'POST',
      cookie: gm.cookie,
      body: { choice: 'move', startsAt: evening.startsAt }
    })
    expect(again.status).toBe(409)

    // Moved, with Discord still refusing the notice: the new date is asked about afresh.
    await tick()
    const apply = eq(schema.jobs.kind, APPLY_JOB)
    expect(await firstEvening(id)).toMatchObject({ startsAt: poll.dates[0]!.startsAt })
    await db(env).update(schema.jobs).set({ state: 'pending' }).where(apply)
    expect(await gmAnswered(env, evening.id)).toBeUndefined()
  })

  it('asks the players of a campaign listed for nobody else', async () => {
    const { gm, player, id } = await runningCampaign()
    await db(env)
      .update(schema.campaigns)
      .set({ visibility: 'organisers' })
      .where(eq(schema.campaigns.id, id))
    const evening = await start(id, gm.cookie)
    const poll = await moving(gm.cookie, player.cookie, evening)
    expect(poll).toMatchObject({ asks: true })
    expect((await answer(poll.pollId, player.cookie, [poll.dates[0]!.id])).status).toBe(200)
    await tick()
    expect(to(/When can you play/)).toContain('pip@example.com')
    // Not once it is switched off with its GM's account.
    await db(env).update(schema.campaigns).set({ offAt: 1 }).where(eq(schema.campaigns.id, id))
    expect((await answer(poll.pollId, player.cookie, [])).status).toBe(404)
  })

  it('asks nobody taken off the roster, though they once signed up', async () => {
    const { gm, player, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    const poll = await moving(gm.cookie, player.cookie, evening)
    expect((await answer(poll.pollId, player.cookie, [poll.dates[0]!.id])).status).toBe(200)
    await db(env)
      .insert(schema.signups)
      .values({
        targetType: 'campaign_forming',
        targetId: id,
        userId: player.person as never,
        state: 'in'
      })
      .onConflictDoNothing()
    const removed = await call(`/api/v1/campaigns/${id}/members/${player.person}`, {
      method: 'DELETE',
      cookie: gm.cookie,
      body: {}
    })
    expect(removed.status, await removed.text()).toBe(200)
    expect(await pollIn(player.cookie)).toBeUndefined()
    expect((await answer(poll.pollId, player.cookie, [poll.dates[0]!.id])).status).not.toBe(200)
    expect(await db(env).select().from(schema.pollResponses).all()).toEqual([])
  })

  it('asks on Kith.town alone when only its circle has a channel', async () => {
    const { gm, player, id } = await runningCampaign()
    const campaign = await db(env)
      .select()
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, id))
      .get()
    await setSetting(env, SETTING_KEYS.schedulingChannelId, 'everybody', campaign!.circleId!)
    const evening = await start(id, gm.cookie)
    const poll = await moving(gm.cookie, player.cookie, evening)
    const row = await db(env).select().from(schema.datePolls).get()
    expect(row).toMatchObject({ id: poll.pollId, discordChannelId: null })
  })

  it('offers and picks no date that has gone', async () => {
    const { gm, player, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    const poll = await moving(gm.cookie, player.cookie, evening)
    const [first, second] = poll.dates.map(date => date.id) as [string, string]
    await db(env)
      .update(schema.pollDates)
      .set({ startsAt: Math.floor(Date.now() / 1000) - 60 })
      .where(eq(schema.pollDates.id, first))
    expect((await pollIn(player.cookie))!.dates.map(date => date.id)).not.toContain(first)
    const record = async () =>
      (
        (await (await call(`/api/v1/campaigns/${id}/record`, { cookie: gm.cookie })).json()) as {
          polls: { closeOnly: boolean }[]
        }
      ).polls
    expect(await record()).toMatchObject([{ closeOnly: false }])
    await db(env).update(schema.sessions).set({ state: 'LOCKED' })
    expect(await record()).toMatchObject([{ closeOnly: true }])
    await db(env).update(schema.sessions).set({ state: 'JEOPARDY' })
    await answer(poll.pollId, player.cookie, [])
    expect(await pollIn(player.cookie)).toMatchObject({ answered: true })
    for (const { cookie } of [gm, player]) await answer(poll.pollId, cookie, [first])
    await tick()
    expect(await firstEvening(id)).toMatchObject({ startsAt: evening.startsAt })
    // A tick on the one that has gone is no answer about those left.
    expect(await pollIn(player.cookie)).toMatchObject({ answered: false })
    expect((await settle(poll.pollId, gm.cookie, first)).status).not.toBe(200)
    expect((await settle(poll.pollId, gm.cookie, second)).status).toBe(200)
    await tick()
    expect((await firstEvening(id))?.startsAt).not.toBe(evening.startsAt)
  })

  it('asks who runs the circle when the campaign has no GM', async () => {
    const { gm, player, id } = await runningCampaign()
    await db(env)
      .delete(schema.campaignMembers)
      .where(eq(schema.campaignMembers.userId, gm.person as never))
    const evening = await start(id, gm.cookie)
    await call(`/api/v1/sessions/${evening.id}/rsvp`, {
      method: 'PUT',
      cookie: player.cookie,
      body: { intent: 'out' }
    })
    await tick()
    expect(to(/is on hold/)).toEqual(['gale@example.com'])
    expect(await pollIn(player.cookie)).toBeUndefined()
    const inbox = (await (await call('/api/v1/me/inbox', { cookie: gm.cookie })).json()) as {
      items: { kind: string }[]
    }
    expect(inbox.items.map(item => item.kind)).toContain('on-hold')
  })

  it('says nothing is on hold once the objection is taken back', async () => {
    const { gm, player, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    await call(`/api/v1/sessions/${evening.id}/rsvp`, {
      method: 'PUT',
      cookie: player.cookie,
      body: { intent: 'out' }
    })
    await drainJobs(bindings())
    await db(env).update(schema.attendance).set({ intent: 'in' })
    await drainJobs(bindings())
    expect(to(/is on hold/)).toEqual([])
  })

  it('finds a forming campaign its first day', async () => {
    const { gm, player, id } = await runningCampaign()
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
    const opened = await call(`/api/v1/campaigns/${id}/poll`, {
      method: 'POST',
      cookie: gm.cookie,
      body: { dates: `${day(5)} 19:00\n${day(6)} 19:00` }
    })
    expect(opened.status).toBe(201)
    await tick()
    const poll = await pollIn(player.cookie)
    expect(poll).toMatchObject({ session: null, asks: true })
    expect(to(/When can you play Embers/).sort()).toEqual(['gale@example.com', 'pip@example.com'])
    await answer(poll!.pollId, player.cookie, [poll!.dates[1]!.id])
    await answer(poll!.pollId, gm.cookie, [poll!.dates[1]!.id])
    expect(await pollIn(gm.cookie)).toMatchObject({ settles: true, roster: 2 })
    expect((await settle(poll!.pollId, gm.cookie, poll!.dates[1]!.id)).status).toBe(200)
    // It says nothing of how often it plays, so the date is its Session 0, not its regular time.
    const campaign = await db(env)
      .select({ anchor: schema.campaigns.recurrenceAnchor, state: schema.campaigns.state })
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, id))
      .get()
    expect(campaign).toEqual({ anchor: null, state: 'FORMING' })
    const [first, ...others] = await db(env).select().from(schema.sessions).all()
    expect(others).toEqual([])
    expect(first).toMatchObject({
      campaignId: id,
      title: 'Session 0',
      number: null,
      startsAt: poll!.dates[1]!.startsAt
    })
    const coming = await db(env).select().from(schema.attendance).all()
    expect(coming.map(row => [row.userId, row.intent]).sort()).toEqual(
      [
        [gm.person, 'in'],
        [player.person, 'in']
      ].sort()
    )
    expect(discord).toEqual([])
  })

  it('looks for one first date at a time, and never picks one that has gone', async () => {
    const { gm, id } = await runningCampaign()
    const startsAt = Math.floor(Date.now() / 1000) + 5 * 86_400
    const ask = (at: number) =>
      call(`/api/v1/campaigns/${id}/poll`, {
        method: 'POST',
        cookie: gm.cookie,
        body: { slots: [{ startsAt: at, endsAt: at + 3 * 3600 }] }
      })
    expect((await ask(startsAt + 400 * 86_400)).status).toBe(400)
    const both = await Promise.all([ask(startsAt), ask(startsAt)])
    expect(both.map(res => res.status).sort()).toEqual([201, 409])
    const [poll] = await db(env).select().from(schema.datePolls).all()
    const [date] = await db(env).select().from(schema.pollDates).all()
    await db(env)
      .update(schema.pollDates)
      .set({ startsAt: startsAt - 6 * 86_400 })
    expect((await settle(poll!.id, gm.cookie, date!.id)).status).toBe(409)
    expect(await db(env).select().from(schema.sessions).all()).toEqual([])
    // Closed with none picked, another can be opened.
    expect((await settle(poll!.id, gm.cookie, null)).status).toBe(200)
    expect((await ask(startsAt)).status).toBe(201)
  })

  it('tells its GM once that a group is waiting for a date', async () => {
    const { gm, player, id } = await runningCampaign()
    const nudge = async (cookie: string) =>
      (
        (await (await call('/api/v1/me/inbox', { cookie })).json()) as {
          items: { kind: string; players?: number }[]
        }
      ).items.filter(item => item.kind === 'find-date')
    const decline = (cookie: string) =>
      call(`/api/v1/campaigns/${id}/no-date`, { method: 'POST', cookie, body: {} })
    // One player is not a group yet, unless there is only the one seat.
    expect(await nudge(gm.cookie)).toEqual([])
    await db(env).update(schema.campaigns).set({ capacity: 1 }).where(eq(schema.campaigns.id, id))
    expect(await nudge(gm.cookie)).toMatchObject([{ players: 1 }])
    await db(env)
      .update(schema.campaigns)
      .set({ capacity: null })
      .where(eq(schema.campaigns.id, id))
    const second = await signUp('Quill', 'quill@example.com')
    await db(env)
      .insert(schema.signups)
      .values({
        targetType: 'campaign_forming',
        targetId: id,
        userId: second.person as never,
        state: 'in'
      })
    expect(await nudge(gm.cookie)).toMatchObject([{ players: 2, table: { id } }])
    expect(await nudge(player.cookie)).toEqual([])
    expect((await decline(player.cookie)).status).toBe(404)

    const day = Math.floor(Date.now() / 1000) + 5 * 86_400
    await call(`/api/v1/campaigns/${id}/poll`, {
      method: 'POST',
      cookie: gm.cookie,
      body: { slots: [{ startsAt: day, endsAt: day + 3600 }] }
    })
    expect(await nudge(gm.cookie)).toEqual([])
    await db(env).delete(schema.datePolls)
    expect(await nudge(gm.cookie)).toHaveLength(1)
    expect((await decline(gm.cookie)).status).toBe(200)
    expect(await nudge(gm.cookie)).toEqual([])
    expect((await decline(gm.cookie)).status).toBe(404)
  })

  it('leaves no job failing for want of a server', async () => {
    const { gm, id } = await runningCampaign()
    await start(id, gm.cookie)
    const stuck = await db(env).select().from(schema.jobs).all()
    expect(stuck.filter(job => job.lastError !== null)).toEqual([])
  })

  it('hears of a Stop Sign by email', async () => {
    const { gm, player, id } = await runningCampaign()
    await start(id, gm.cookie)
    const stop = await call(`/api/v1/homes/${id}/stop`, {
      method: 'POST',
      cookie: player.cookie,
      body: {}
    })
    expect(await stop.json()).toMatchObject({ channel: false, emailed: true, gmReached: true })
    expect(to(/^Stop Sign pressed/)).toEqual(['gale@example.com'])
    expect(discord).toEqual([])
  })

  it('hears it called the X-Card where the campaign is played on Duality.town', async () => {
    const { gm, player, id } = await runningCampaign()
    await start(id, gm.cookie)
    await env.DB.prepare(
      `INSERT INTO site_links (id, campaign_id, site, site_campaign_id, gm_user_id, number)
       SELECT 'd', campaign_id, 'duality-town', 'd1', user_id, 1 FROM campaign_members
       WHERE campaign_id = ? AND role = 'gm'`
    )
      .bind(id)
      .run()
    duality = {
      stopped: async () => ({ ok: true, lifted: [] })
    } as unknown as Env['DUALITY_TOWN']
    try {
      await call(`/api/v1/homes/${id}/stop`, { method: 'POST', cookie: player.cookie, body: {} })
    } finally {
      duality = undefined
    }
    expect(to(/^X-Card pressed/)).toEqual(['gale@example.com'])
    expect(emails.at(-1)?.text).toMatch(/pressed the X-Card for .* Don’t ask why/)
  })

  // Last: with a server set, its queue work can still be calling Discord as the next test starts.
  it('hears that a session moved even when Discord refuses to say so', async () => {
    const { gm, player, id } = await runningCampaign()
    const evening = await start(id, gm.cookie)
    const poll = await moving(gm.cookie, player.cookie, evening)
    await db(env)
      .update(schema.campaigns)
      .set({ discordChannelId: 'chan' })
      .where(eq(schema.campaigns.id, id))
    const { circleId } = (await db(env)
      .select({ circleId: schema.campaigns.circleId })
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, id))
      .get())!
    await setSetting(env, SETTING_KEYS.guildId, 'g1', circleId!)
    globalThis.fetch = (async () =>
      Response.json({ message: 'no' }, { status: 403 })) as typeof fetch
    await settle(poll.pollId, gm.cookie, poll.dates[1]!.id)
    await drainJobs(testEnv({ ...bindings(), DISCORD_BOT_TOKEN: 'bot' }))
    const job = await db(env)
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.kind, APPLY_JOB))
      .get()
    expect(job?.lastError).toBeTruthy()
    await drainJobs(testEnv({ ...bindings(), DISCORD_BOT_TOKEN: 'bot' }))
    expect(to(/has moved/).sort()).toEqual(['gale@example.com', 'pip@example.com'])
  })
})
