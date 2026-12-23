import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { createApp } from '../src/http/app.ts'
import { gatewayFetch, VIEWER_HEADER } from '../src/gateway/index.ts'
import { STOP_SIGN_JOB, retryStopSign } from '../src/hub/safety.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import { fakeDiscord } from './discord.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { resetSettings } from './reset-settings.ts'
import { makeGm } from './gm.ts'
import { as, caller, testEnv } from './helpers.ts'
import type { DiscordId } from '../src/people.ts'
import { addCampaign, addMember, addPerson } from './rows.ts'
import { emailInto } from './outbox.ts'

/**
 * The stop sign and the suggestion box on a game's home base: the stop sign
 * posts an alert in the game's channel, when it has one, and tells only its
 * campaign's GM who pressed it; the suggestion box keeps words for the console and, when asked,
 * no name at all.
 */
const app = createApp()
const discord = await fakeDiscord()
const ORGANISER_ROLE = 'role-organiser'

let posted: Array<{ channel: string; body: { content: string; allowed_mentions: unknown } }> = []
let emails: Array<{ to: unknown; subject: string; text: string }> = []
/** What Discord answers a post with, when it isn't a success. */
let discordAnswer: number | null = null
let withEmail = true

const bindings = () =>
  discord.env(testEnv(withEmail ? { EMAIL: emailInto(() => emails) } : { EMAIL: undefined }))

const call = caller({ env: bindings })

const signs = () => db(env).select().from(schema.stopSigns).all()
const suggestions = () => db(env).select().from(schema.suggestions).all()

beforeEach(async () => {
  posted = []
  emails = []
  discordAnswer = null
  withEmail = true
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const member = url.match(/\/members\/(\d+)$/)
    if (member) return Response.json({ roles: member[1] === '1003' ? [ORGANISER_ROLE] : [] })
    // Nobody takes the bot's DMs, unless a test below says so.
    if (url.endsWith('/users/@me/channels'))
      return Response.json({ code: 50007, message: 'closed' }, { status: 403 })
    const message = url.match(/\/channels\/([^/]+)\/messages$/)
    if (message) {
      if (discordAnswer)
        return Response.json({ code: 50001, message: 'nope' }, { status: discordAnswer })
      posted.push({ channel: message[1]!, body: JSON.parse(String(init?.body)) })
      return Response.json({ id: `msg-${posted.length}`, channel_id: message[1] })
    }
    return new Response('unexpected', { status: 500 })
  }) as typeof fetch

  for (const table of [
    'campaign_members',
    'publications',
    'stop_signs',
    'suggestions',
    'audit_log',
    'jobs',
    'campaigns',
    'games',
    'sign_in_sessions',
    'sign_in_accounts',
    'users',
    'settings',
    'circle_settings'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
  await makeGm(env, '1003')
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await setSetting(env, SETTING_KEYS.schedulingChannelId, 'sched-1', FIRST_CIRCLE_ID)
  await setSetting(env, SETTING_KEYS.stagingChannelId, 'staging-1', FIRST_CIRCLE_ID)

  await addPerson('1001', 'Ada')
  await addPerson('1003', 'Rowan')
  await env.DB.prepare(
    `INSERT INTO sign_in_accounts
       (account_id, name, linked_discord_id, password_email, email_verified_at, created_at, updated_at)
     VALUES ('rowan-mail', 'Rowan', '1003', 'rowan@example.com', 1, 1, 1)`
  ).run()

  await db(env)
    .insert(schema.games)
    .values([
      { id: 'daggerheart', name: 'Daggerheart' },
      { id: 'arcs', name: 'Arcs', category: 'board' }
    ])
  await db(env)
    .insert(schema.campaigns)
    .values([
      {
        id: 'umbra',
        name: 'The Age of Umbra',
        kind: 'run',
        state: 'RUNNING',
        visibility: 'public',
        discordChannelId: 'umbra-chan'
      },
      { id: 'hidden', name: 'Hidden', kind: 'run', visibility: 'organisers' },
      { id: 'test-game', name: 'Test game', kind: 'run', visibility: 'public', staging: 1 }
    ])
  for (const campaign of ['umbra', 'test-game'])
    for (const person of ['1001', '1002']) await addMember(campaign, person)
})

describe('the stop sign', () => {
  it('takes a press from somebody who isn’t on the roster, and says so to them', async () => {
    await addPerson('1009', 'Zed')
    expect((await call('GET', '/api/v1/homes/umbra', await as('1009'))).status).toBe(200)
    const now = async (who: string) =>
      (await call('GET', '/api/v1/homes/umbra/stop', await as(who))).json()
    const down = { name: 'The Age of Umbra', tellsGm: false, stop: null }
    expect(await now('1001')).toEqual({ ...down, visitor: false })
    expect(await now('1009')).toEqual({ ...down, visitor: true })
    // Passing by, they aren't told that somebody else's game is paused.
    expect((await call('POST', '/api/v1/homes/umbra/stop', await as('1001'), {})).status).toBe(200)
    expect(await now('1009')).toEqual({ ...down, visitor: true })
    expect((await call('POST', '/api/v1/homes/umbra/stop', await as('1009'), {})).status).toBe(200)
    // Nor by their own: it is all they are shown, and theirs to take down.
    const [own] = (await signs()).filter(sign => sign.visitor)
    expect(await now('1009')).toMatchObject({
      visitor: true,
      stop: { mine: true, mayLift: true, presses: [own!.id] }
    })
    const lift = async () =>
      (await call('POST', '/api/v1/homes/umbra/stop/lift', await as('1009'), {})).status
    expect(await lift()).toBe(200)
    expect(await now('1009')).toEqual({ ...down, visitor: true })
    // With none of theirs up, the answer is the same whether or not it is paused.
    expect(await lift()).toBe(200)
    expect(await now('1001')).toMatchObject({ stop: { mine: true } })
  })

  it('never refuses a visitor, and tells the GM and Discord only so often', async () => {
    await addMember('umbra', '1003', { role: 'gm' })
    await addPerson('1009', 'Zed')
    const zed = await as('1009')
    const press = async () =>
      (
        await call('POST', '/api/v1/homes/umbra/stop', zed, { id: crypto.randomUUID() })
      ).json() as Promise<{ id: string; posted: boolean; gmReached: boolean; toldGm: boolean }>
    // One up at a time, whatever id each is sent with.
    const burst = await Promise.all([press(), press(), press(), press()])
    expect(new Set(burst.map(({ id }) => id)).size).toBe(1)
    expect(await signs()).toHaveLength(1)
    const lift = async (ids?: string[]) =>
      (await call('POST', '/api/v1/homes/umbra/stop/lift', zed, ids ? { ids } : {})).status
    let last = burst[0]!
    for (let more = 0; more < 5; more += 1) {
      expect(await lift([last.id])).toBe(200)
      last = await press()
      // A page that shows an older one takes nothing newer down.
      expect(await lift([burst[0]!.id])).toBe(200)
      const stop = await (await call('GET', '/api/v1/homes/umbra/stop', zed)).json()
      expect(stop).toMatchObject({ stop: { presses: [last.id] } })
    }
    // Past three they are quiet, and say so however often they are pressed.
    expect(last).toMatchObject({ posted: false, gmReached: false, toldGm: false })
    expect(await press()).toEqual(last)
    expect((await signs()).filter(sign => !sign.quiet)).toHaveLength(3)
    // Those that are over don't pile up, and the GM isn't told who.
    expect((await signs()).filter(sign => sign.quiet)).toHaveLength(1)
    const gms = await (await call('GET', '/api/v1/homes/umbra/stop', await as('1003'))).json()
    expect(gms).toMatchObject({ stop: { mine: false } })
    expect(gms).not.toMatchObject({ stop: { by: expect.anything() } })
    const inbox = (await (await call('GET', '/api/v1/me/inbox', await as('1003'))).json()) as {
      items: { kind: string }[]
    }
    expect(inbox.items.filter(({ kind }) => kind === 'stop-sign')).toHaveLength(3)
    expect(emails).toHaveLength(3)
  })

  it('counts a visitor’s alerts over every campaign, pressed at once or not', async () => {
    await addPerson('1009', 'Zed')
    const at = ['umbra', 'veil', 'mire', 'fen', 'tor']
    for (const id of at.slice(1)) await addCampaign(id, { visibility: 'public' })
    const zed = await as('1009')
    const pressed = await Promise.all(
      at.map(id => call('POST', `/api/v1/homes/${id}/stop`, zed, {}))
    )
    expect(pressed.map(({ status }) => status)).toEqual(at.map(() => 200))
    expect((await signs()).filter(sign => !sign.quiet)).toHaveLength(3)
    expect((await signs()).filter(sign => sign.liftedAt === null)).toHaveLength(5)
  })

  it('keeps a visitor’s alerted press as it is, pressed again with none left', async () => {
    await addMember('umbra', '1003', { role: 'gm' })
    await addPerson('1009', 'Zed')
    const zed = await as('1009')
    const press = async (id: string) =>
      (await call('POST', `/api/v1/homes/${id}/stop`, zed, {})).json()
    for (const id of ['veil', 'mire']) {
      await addCampaign(id, { visibility: 'public' })
      await press(id)
    }
    await press('umbra')
    await db(env)
      .update(schema.stopSigns)
      .set({ createdAt: Math.floor(Date.now() / 1000) - 600 })
    expect(await press('umbra')).toMatchObject({ posted: true, toldGm: true })
    const gms = await (await call('GET', '/api/v1/homes/umbra/stop', await as('1003'))).json()
    expect(gms).toMatchObject({ stop: { by: 'Zed (not on the roster)' } })
  })

  it('never answers a quiet press with an old one’s alert', async () => {
    await addPerson('1009', 'Zed')
    const zed = await as('1009')
    const press = async (id: string) =>
      (await call('POST', `/api/v1/homes/${id}/stop`, zed, {})).json()
    expect(await press('umbra')).toMatchObject({ posted: true })
    await db(env)
      .update(schema.stopSigns)
      .set({ createdAt: Math.floor(Date.now() / 1000) - 7 * 86_400 })
    for (const id of ['veil', 'mire', 'fen']) {
      await addCampaign(id, { visibility: 'public' })
      await press(id)
    }
    expect(await press('umbra')).toMatchObject({ posted: false, gmReached: false })
  })

  it('is a new press at the visitor’s next session, though nobody took the last one down', async () => {
    await addMember('umbra', '1003', { role: 'gm' })
    await addPerson('1009', 'Zed')
    const press = async () =>
      (await call('POST', '/api/v1/homes/umbra/stop', await as('1009'), {})).json()
    await press()
    await db(env)
      .update(schema.stopSigns)
      .set({ createdAt: Math.floor(Date.now() / 1000) - 7 * 86_400 })
    await press()
    expect(emails).toHaveLength(2)
    expect((await signs()).filter(sign => sign.liftedAt === null)).toHaveLength(1)
  })

  it('tells the GM, and nobody else, that whoever pressed isn’t on the roster', async () => {
    await addMember('umbra', '1003', { role: 'gm' })
    await addPerson('1009', 'Zed')
    await call('POST', '/api/v1/homes/umbra/stop', await as('1009'), {})
    expect(emails.map(mail => mail.text).join()).toContain(
      'Zed (@zed), who isn’t on the roster, pressed'
    )
    expect(posted.map(post => post.body.content).join()).not.toContain('roster')
    const seen = async (who: string) =>
      (
        (await (await call('GET', '/api/v1/homes/umbra/stop', await as(who))).json()) as {
          stop: { by?: string }
        }
      ).stop.by
    expect(await seen('1003')).toBe('Zed (not on the roster)')
    expect(await seen('1001')).toBeUndefined()
    const inbox = await (await call('GET', '/api/v1/me/inbox', await as('1003'))).json()
    expect(inbox).toMatchObject({
      items: expect.arrayContaining([expect.objectContaining({ kind: 'stop-sign', visitor: true })])
    })
    // Said of the press as it was made: joining later doesn't change it.
    await addMember('umbra', '1009')
    expect(await seen('1003')).toBe('Zed (not on the roster)')
  })

  it("posts an alert in the game's channel and emails who runs the circle, neither saying who, where it has no GM", async () => {
    const res = await call('POST', '/api/v1/homes/umbra/stop', await as('1001'), {})
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ posted: true, emailed: true, unconfirmed: false })

    expect(posted).toHaveLength(1)
    expect(posted[0]!.channel).toBe('umbra-chan')
    expect(posted[0]!.body.content).toContain('Someone at The Age of Umbra pressed the stop sign.')
    expect(posted[0]!.body.content).not.toContain('Ada')
    expect(posted[0]!.body.allowed_mentions).toEqual({ parse: [], roles: [] })

    expect(emails).toHaveLength(1)
    expect(emails[0]!.to).toBe('rowan@example.com')
    // No time zone set: the default every other clock uses, London's.
    expect(emails[0]!.text).toMatch(/pressed the stop sign for The Age of Umbra at .* GMT/)
    expect(emails[0]!.subject).toBe('Stop sign pressed: The Age of Umbra')
    expect(emails[0]!.text).toContain('Someone pressed the stop sign for The Age of Umbra')
    expect(JSON.stringify(emails[0])).not.toMatch(/ada\b|1001/i)

    const [row] = await signs()
    expect(row).toMatchObject({
      gameKind: 'campaign',
      gameId: 'umbra',
      userId: '1001',
      discordMessageId: 'msg-1',
      lastError: null
    })
    expect(row!.emailedAt).not.toBeNull()
  })

  it('takes a press sent with no body, as a game site on an older client sends it', async () => {
    const ctx = createExecutionContext()
    const press = new Request('https://kith/v1/homes/umbra/stop', {
      method: 'POST',
      headers: { [VIEWER_HEADER]: '100000000000001001' }
    })
    await db(env)
      .update(schema.users)
      .set({ discordId: '100000000000001001' as DiscordId })
      .where(eq(schema.users.id, '1001'))
    const res = await gatewayFetch(press, bindings(), ctx, { site: 'duality-town' })
    await waitOnExecutionContext(ctx)
    expect(res.status).toBe(200)
    expect(await signs()).toMatchObject([{ gameId: 'umbra', userId: '1001' }])
    expect(posted).toHaveLength(1)

    const lift = new Request('https://kith/v1/homes/umbra/stop/lift', {
      method: 'POST',
      headers: { [VIEWER_HEADER]: '100000000000001001' }
    })
    const refused = await gatewayFetch(lift, bindings(), ctx, { site: 'duality-town' })
    expect(refused.status).toBe(415)
  })

  it('treats a second press straight after as the same press', async () => {
    const cookie = await as('1001')
    await call('POST', '/api/v1/homes/umbra/stop', cookie, {})
    await call('POST', '/api/v1/homes/umbra/stop', cookie, {})
    expect(posted).toHaveLength(1)
    expect(emails).toHaveLength(1)
    expect(await signs()).toHaveLength(1)
  })

  it("sends a test game's alert to the Staging channel", async () => {
    // A test game is organisers-only on the site, so it's an organiser pressing.
    const res = await call('POST', '/api/v1/homes/test-game/stop', await as('1003'), {})
    expect(res.status).toBe(200)
    expect(posted.map(p => p.channel)).toEqual(['staging-1'])
  })

  it("sends a board game's alert to the scheduling channel", async () => {
    await call('POST', '/api/v1/homes/arcs/stop', await as('1001'), {})
    expect(posted.map(p => p.channel)).toEqual(['sched-1'])
    expect(posted[0]!.body.content).toContain('Someone at Arcs')
  })

  it('needs somebody signed in, on a game they can see, sending JSON', async () => {
    expect((await call('POST', '/api/v1/homes/umbra/stop', undefined, {})).status).toBe(401)
    expect((await call('POST', '/api/v1/homes/hidden/stop', await as('1001'), {})).status).toBe(404)
    expect((await call('POST', '/api/v1/homes/test-game/stop', await as('1001'), {})).status).toBe(
      404
    )
    expect((await call('POST', '/api/v1/homes/umbra/stop', await as('1001'))).status).toBe(415)
    expect(posted).toHaveLength(0)
    expect(await signs()).toHaveLength(0)
  })

  it("still posts in Discord when email isn't set up, and the job keeps trying the email", async () => {
    withEmail = false
    const res = await call('POST', '/api/v1/homes/umbra/stop', await as('1001'), {})
    expect(await res.json()).toMatchObject({ posted: true, emailed: false })
    const [row] = await signs()
    expect(row!.lastError).toContain('email isn’t set up')

    const job = await db(env)
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.id, `${STOP_SIGN_JOB}:${row!.id}`))
      .get()
    expect(job?.kind).toBe(STOP_SIGN_JOB)
    await expect(retryStopSign(bindings(), row!.id)).rejects.toThrow(/email/)
    expect(posted).toHaveLength(1)

    withEmail = true
    await retryStopSign(bindings(), row!.id)
    expect(emails).toHaveLength(1)
    expect(posted).toHaveLength(1)
  })

  it('sends again after Discord refuses, but never twice after Discord goes quiet', async () => {
    discordAnswer = 403
    let res = await call('POST', '/api/v1/homes/umbra/stop', await as('1001'), {})
    expect(await res.json()).toMatchObject({ posted: false, unconfirmed: false, emailed: true })
    expect(emails[0]!.text).toContain('couldn’t post the alert in the game’s Discord channel yet')
    discordAnswer = null
    const [refused] = await signs()
    await retryStopSign(bindings(), refused!.id)
    expect(posted).toHaveLength(1)

    // A 5xx may have posted. It is left alone rather than sent twice.
    await env.DB.prepare('UPDATE stop_signs SET lifted_at = 1').run()
    discordAnswer = 500
    res = await call('POST', '/api/v1/homes/umbra/stop', await as('1003'), {})
    expect(await res.json()).toMatchObject({ posted: false, unconfirmed: true })
    discordAnswer = null
    const quiet = (await signs()).find(s => s.userId === '1003')!
    await retryStopSign(bindings(), quiet.id)
    expect(posted).toHaveLength(1)
  })

  it('tells the GM alone when the game has no Discord, and calls that no failure', async () => {
    await setSetting(env, SETTING_KEYS.guildId, null, FIRST_CIRCLE_ID)
    const res = await call('POST', '/api/v1/homes/umbra/stop', await as('1001'), {})
    expect(await res.json()).toMatchObject({
      channel: false,
      posted: false,
      unconfirmed: false,
      emailed: true,
      gmReached: true
    })
    expect(posted).toHaveLength(0)
    expect(emails.map(e => e.to)).toEqual(['rowan@example.com'])
    expect(emails[0]!.text).toContain(
      'It has no Discord channel, so the alert is on the site alone.'
    )
    const [row] = await signs()
    expect(row!.lastError).toBeNull()
    await expect(retryStopSign(bindings(), row!.id)).resolves.toBeUndefined()
    expect(emails).toHaveLength(1)

    const inbox = (await (await call('GET', '/api/v1/me/inbox', await as('1003'))).json()) as {
      items: { kind: string; delivery?: unknown }[]
    }
    expect(inbox.items.find(i => i.kind === 'stop-sign')?.delivery).toEqual({
      channel: false,
      posted: false,
      unconfirmed: false,
      emailed: true,
      lastError: null
    })
  })

  it('says the GM was not told when neither an email nor a DM reached them', async () => {
    await env.DB.prepare("DELETE FROM sign_in_accounts WHERE account_id = 'rowan-mail'").run()
    await setSetting(env, SETTING_KEYS.guildId, null, FIRST_CIRCLE_ID)
    const res = await call('POST', '/api/v1/homes/umbra/stop', await as('1001'), {})
    expect(await res.json()).toMatchObject({ emailed: false, gmReached: false, toldGm: false })
    const [row] = await signs()
    // Their Inbox has it; there is no email to keep trying.
    await expect(retryStopSign(bindings(), row!.id)).resolves.toBeUndefined()
  })

  it('sends the GM’s email again when the run that was sending it died, and not while it may be at it', async () => {
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'umbra', userId: '1003', role: 'gm', joinedAt: 1 })
    await setSetting(env, SETTING_KEYS.guildId, null, FIRST_CIRCLE_ID)
    await call('POST', '/api/v1/homes/umbra/stop', await as('1001'), {})
    const id = (await signs())[0]!.id
    const died = async (secondsAgo: number) => {
      await db(env).update(schema.stopSigns).set({ emailedAt: null })
      await env.DB.prepare(
        "UPDATE publications SET state = 'claimed', remote_id = NULL, claimed_at = unixepoch() - ? WHERE target_id = ?"
      )
        .bind(secondsAgo, `stop-sign:${id}`)
        .run()
    }
    emails = []
    await died(0)
    await expect(retryStopSign(bindings(), id)).rejects.toThrow(/Email/)
    expect((await signs())[0]!.emailedAt).toBeNull()
    await died(60)
    await retryStopSign(bindings(), id)
    expect(emails.map(e => e.to)).toEqual(['rowan@example.com'])
    expect((await signs())[0]!.emailedAt).not.toBeNull()
  })

  it('emails who runs the circle when nothing reaches the GM', async () => {
    await addPerson('1004', 'Sam')
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'umbra', userId: '1004', role: 'gm', joinedAt: 1 })
    const res = await call('POST', '/api/v1/homes/umbra/stop', await as('1001'), {})
    // Not the GM: whoever pressed it is asked to tell them.
    expect(await res.json()).toMatchObject({ emailed: false, gmReached: false })
    expect(emails.map(e => e.to)).toEqual(['rowan@example.com'])
    expect(emails[0]!.text).toContain('able to reach its GM')
    // Who pressed it was promised to the GM alone.
    expect(emails[0]!.text).not.toContain('Ada')
  })

  it('emails nobody about the GM’s own press', async () => {
    const res = await call('POST', '/api/v1/homes/umbra/stop', await as('1003'), {})
    expect(await res.json()).toMatchObject({ posted: true, emailed: false, toldGm: false })
    expect(emails).toHaveLength(0)
  })

  it('stops trying to post once the evening has moved on, and stops emailing after a day', async () => {
    discordAnswer = 403
    withEmail = false
    await call('POST', '/api/v1/homes/umbra/stop', await as('1001'), {})
    const [row] = await signs()
    discordAnswer = null

    // Forty minutes on: too late for the channel, still worth an email.
    await env.DB.prepare('UPDATE stop_signs SET created_at = created_at - 2400').run()
    await expect(retryStopSign(bindings(), row!.id)).rejects.toThrow(/email/)
    expect(posted).toHaveLength(0)

    // A day and more: Kith gives up on both, and the job is done.
    await env.DB.prepare('UPDATE stop_signs SET created_at = created_at - 90000').run()
    await expect(retryStopSign(bindings(), row!.id)).resolves.toBeUndefined()
    const [after] = await signs()
    expect(after!.lastError).toContain('too late')
  })
})

describe('the suggestion box', () => {
  it('keeps no name and only the day for an anonymous suggestion', async () => {
    const res = await call('POST', '/api/v1/homes/umbra/suggestions', await as('1001'), {
      body: '  More snack breaks, please.  ',
      anonymous: true
    })
    expect(res.status).toBe(200)
    const [row] = await suggestions()
    expect(row).toMatchObject({
      gameKind: 'campaign',
      gameId: 'umbra',
      authorUserId: null,
      body: 'More snack breaks, please.'
    })
    expect(row!.createdAt % 86_400).toBe(0)
    // Nothing anywhere else that could name them.
    expect(JSON.stringify(row)).not.toContain('1001')
    expect(await db(env).select().from(schema.auditLog).all()).toHaveLength(0)
    expect(posted).toHaveLength(0)
  })

  it("keeps the name when it's left with one", async () => {
    await call('POST', '/api/v1/homes/arcs/suggestions', await as('1001'), {
      body: 'Teach the rules first.',
      anonymous: false
    })
    const [row] = await suggestions()
    expect(row).toMatchObject({ gameKind: 'board', gameId: 'arcs', authorUserId: '1001' })
    expect(posted).toHaveLength(0)
  })

  it("refuses an empty one, a very long one, and one for a game you can't see", async () => {
    const cookie = await as('1001')
    expect(
      (await call('POST', '/api/v1/homes/umbra/suggestions', cookie, { body: '   ' })).status
    ).toBe(400)
    expect(
      (await call('POST', '/api/v1/homes/umbra/suggestions', cookie, { body: 'x'.repeat(2001) }))
        .status
    ).toBe(400)
    expect(
      (await call('POST', '/api/v1/homes/hidden/suggestions', cookie, { body: 'hi' })).status
    ).toBe(404)
    expect(await suggestions()).toHaveLength(0)
  })
})

describe('the GM hears it by DM', () => {
  let dms: string[] = []
  beforeEach(async () => {
    dms = []
    await env.DB.prepare('DELETE FROM publications').run()
    await env.DB.prepare('DELETE FROM campaign_members').run()
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'umbra', userId: '1003', role: 'gm', joinedAt: 1 })
    await addMember('umbra', '1001')
    const inner = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/users/@me/channels')) {
        const { recipient_id } = JSON.parse(String(init?.body)) as { recipient_id: string }
        dms.push(recipient_id)
        return Response.json({ id: `dm-${recipient_id}` })
      }
      return inner(input, init)
    }) as typeof fetch
  })

  it("gets the stop sign in a DM as well as the channel's alert, once", async () => {
    await call('POST', '/api/v1/homes/umbra/stop', await as('1001'), {})
    await call('POST', '/api/v1/homes/umbra/stop', await as('1001'), {})

    expect(dms).toEqual(['1003'])
    const dm = posted.filter(p => p.channel === 'dm-1003')
    expect(dm).toHaveLength(1)
    expect(dm[0]!.body.content).toContain('Stop sign, The Age of Umbra')
    expect(dm[0]!.body.content).toContain('Ada (@ada) pressed it.')
    // And by email, the only one it goes to.
    expect(emails.map(e => e.to)).toEqual(['rowan@example.com'])
    expect(emails[0]!.text).toContain('Ada (@ada) pressed the stop sign')
    // The table's alert is where it always was.
    expect(posted.some(p => p.channel === 'umbra-chan')).toBe(true)
  })

  it('keeps trying a DM Discord failed, for a GM with no email to fall back on', async () => {
    await env.DB.prepare("DELETE FROM sign_in_accounts WHERE account_id = 'rowan-mail'").run()
    const working = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith('/users/@me/channels')
        ? Response.json({ message: 'down' }, { status: 500 })
        : working(input, init)) as typeof fetch
    const res = await call('POST', '/api/v1/homes/umbra/stop', await as('1001'), {})
    const outcome = (await res.json()) as { id: string }
    expect(outcome).toMatchObject({ posted: true, gmReached: false })
    expect(outcome).not.toHaveProperty('gmOwed')
    await expect(retryStopSign(bindings(), outcome.id)).rejects.toThrow(/DM/)
    globalThis.fetch = working
    await retryStopSign(bindings(), outcome.id)
    expect(dms).toEqual(['1003'])
  })

  it('emails who runs the circle once half an hour of DMs has failed', async () => {
    await addPerson('1004', 'Sam')
    await db(env)
      .update(schema.campaignMembers)
      .set({ userId: '1004' })
      .where(eq(schema.campaignMembers.role, 'gm'))
    const working = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith('/users/@me/channels')
        ? Response.json({ message: 'down' }, { status: 500 })
        : working(input, init)) as typeof fetch
    const res = await call('POST', '/api/v1/homes/umbra/stop', await as('1001'), {})
    const { id } = (await res.json()) as { id: string }
    expect(emails).toEqual([])
    await db(env)
      .update(schema.stopSigns)
      .set({ createdAt: Math.floor(Date.now() / 1000) - 3600 })
    // The GM is still tried, and nobody is emailed twice meanwhile.
    for (let i = 0; i < 2; i++) await expect(retryStopSign(bindings(), id)).rejects.toThrow(/DM/)
    expect(emails.map(e => e.to)).toEqual(['rowan@example.com'])
    globalThis.fetch = working
    await retryStopSign(bindings(), id)
    expect(dms).toEqual(['1004'])
    expect(emails).toHaveLength(1)
  })

  it('sends the DM again when the run that was sending it died, and not while it may be at it', async () => {
    await env.DB.prepare("DELETE FROM sign_in_accounts WHERE account_id = 'rowan-mail'").run()
    await call('POST', '/api/v1/homes/umbra/stop', await as('1001'), {})
    const id = (await signs())[0]!.id
    const died = (secondsAgo: number) =>
      env.DB.prepare(
        "UPDATE publications SET state = 'claimed', remote_id = NULL, claimed_at = unixepoch() - ? WHERE target_id = ?"
      )
        .bind(secondsAgo, `stop-sign:${id}`)
        .run()
    dms = []
    await died(0)
    await expect(retryStopSign(bindings(), id)).rejects.toThrow(/DM/)
    expect(dms).toEqual([])
    await died(60)
    await retryStopSign(bindings(), id)
    expect(dms).toEqual(['1003'])
  })

  it('tells whoever made the circle when its admin presses it and there is no GM', async () => {
    await addPerson('1004', 'Sam')
    await env.DB.prepare("UPDATE campaign_members SET role = 'player'").run()
    await setSetting(env, SETTING_KEYS.adminUserId, '1003', FIRST_CIRCLE_ID)
    await env.DB.prepare("UPDATE circles SET owner_user_id = '1004' WHERE id = ?")
      .bind(FIRST_CIRCLE_ID)
      .run()
    await call('POST', '/api/v1/homes/umbra/stop', await as('1003'), {})
    expect(dms).toEqual(['1004'])
    expect(posted.find(p => p.channel === 'dm-1004')!.body.content).toContain('Someone pressed it.')
  })

  it('says whether there was a GM to tell, and tells another GM when the GM pressed it', async () => {
    // The circle's admin hears nothing of the only GM's press: that alone would say who it was.
    await addPerson('1004', 'Sam')
    await setSetting(env, SETTING_KEYS.adminUserId, '1004', FIRST_CIRCLE_ID)
    const byPlayer = await call('POST', '/api/v1/homes/umbra/stop', await as('1001'), {})
    expect(await byPlayer.json()).toMatchObject({ toldGm: true })
    const byGm = await call('POST', '/api/v1/homes/umbra/stop', await as('1003'), {})
    expect(await byGm.json()).toMatchObject({ toldGm: false })
    expect(dms).toEqual(['1003'])

    await env.DB.prepare('DELETE FROM stop_signs').run()
    await env.DB.prepare(
      "UPDATE campaign_members SET role = 'gm', joined_at = 2 WHERE user_id = '1001'"
    ).run()
    const withTwo = await call('POST', '/api/v1/homes/umbra/stop', await as('1003'), {})
    expect(await withTwo.json()).toMatchObject({ toldGm: true })
    expect(dms).toEqual(['1003', '1001'])
  })

  it('gives an earlier press the GM it was promised', async () => {
    await call('POST', '/api/v1/homes/umbra/stop', await as('1001'), {})
    await call('POST', '/api/v1/homes/umbra/stop', await as('1003'), {})
    await env.DB.prepare('UPDATE stop_signs SET gm_user_id = NULL').run()
    const backfill = env.TEST_MIGRATIONS.find(m => m.name.startsWith('0065_'))!.queries[1]!
    await env.DB.prepare(backfill).run()
    expect((await signs()).map(s => [s.userId, s.gmUserId]).sort()).toEqual([
      ['1001', '1003'],
      ['1003', null]
    ])
  })

  it("tells the circle's admin without the name, where nobody runs the game", async () => {
    await setSetting(env, SETTING_KEYS.adminUserId, '1003', FIRST_CIRCLE_ID)
    await env.DB.prepare("DELETE FROM campaign_members WHERE role = 'gm'").run()
    await call('POST', '/api/v1/homes/umbra/stop', await as('1001'), {})
    await call('POST', '/api/v1/homes/arcs/stop', await as('1001'), {})

    const dm = posted.filter(p => p.channel === 'dm-1003')
    expect(dm).toHaveLength(2)
    for (const { body } of dm) {
      expect(body.content).toContain('Someone pressed it.')
      expect(body.content).not.toMatch(/ada\b|1001/i)
    }
  })

  it('gets a suggestion by DM on the next drain, keeping an anonymous one anonymous', async () => {
    await call('POST', '/api/v1/homes/umbra/suggestions', await as('1001'), {
      body: 'More downtime scenes',
      anonymous: true
    })
    await drainJobs(bindings())

    const dm = posted.filter(p => p.channel === 'dm-1003')
    expect(dm).toHaveLength(1)
    expect(dm[0]!.body.content).toContain('More downtime scenes')
    expect(dm[0]!.body.content).toContain('anonymously')
    expect(dm[0]!.body.content).not.toContain('Ada')
  })

  it("sends a board game's suggestion to Kith's admin", async () => {
    await setSetting(env, SETTING_KEYS.adminUserId, '1003', FIRST_CIRCLE_ID)
    await call('POST', '/api/v1/homes/arcs/suggestions', await as('1001'), {
      body: 'Try the campaign mode',
      anonymous: false
    })
    await drainJobs(bindings())

    expect(dms).toEqual(['1003'])
    expect(posted.find(p => p.channel === 'dm-1003')?.body.content).toContain('Ada left this')
  })
})

describe('the stop sign and the suggestion box under /api/v1', () => {
  it('posts the alert, keeps the words, and refuses as the hub does', async () => {
    const ada = await as('1001')
    const stop = await call('POST', '/api/v1/homes/umbra/stop', ada, {})
    expect(stop.status).toBe(200)
    expect(await stop.json()).toMatchObject({ posted: true, emailed: true })
    expect(posted).toHaveLength(1)
    expect((await call('POST', '/api/v1/homes/umbra/stop', undefined, {})).status).toBe(401)
    expect((await call('POST', '/api/v1/homes/hidden/stop', ada, {})).status).toBe(404)
    expect((await call('POST', '/api/v1/homes/test-game/stop', ada, {})).status).toBe(404)
    expect((await call('POST', '/api/v1/homes/umbra/stop', ada)).status).toBe(415)

    expect(
      (
        await call('POST', '/api/v1/homes/umbra/suggestions', ada, {
          body: 'Shorter sessions?',
          anonymous: true
        })
      ).status
    ).toBe(200)
    expect(await suggestions()).toMatchObject([{ body: 'Shorter sessions?', authorUserId: null }])
    expect(
      (await call('POST', '/api/v1/homes/umbra/suggestions', ada, { body: '   ' })).status
    ).toBe(400)
    expect(
      (await call('POST', '/api/v1/homes/umbra/suggestions', ada, { body: 'x'.repeat(2001) }))
        .status
    ).toBe(400)
    expect(
      (await call('POST', '/api/v1/homes/hidden/suggestions', ada, { body: 'hi' })).status
    ).toBe(404)
    expect(await suggestions()).toHaveLength(1)
  })
})
