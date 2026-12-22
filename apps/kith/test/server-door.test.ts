import { env } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { createApp } from '../src/http/app.ts'
import { ASK_JOB, postAsk } from '../src/hub/server-door.ts'
import { isMemberOf } from '../src/hub/membership.ts'
import { transition } from '../src/campaigns/lifecycle.ts'
import { WATCH_JOB, checkLater, watchForJoin } from '../src/hub/server-door.ts'
import { CHECK_JOB, isWithoutPlace, placesOf } from '../src/campaigns/claims.ts'
import { lacksPlaceNow } from '../src/hub/place.ts'
import { joinForming } from '../src/campaigns/forming-signup.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import { ROLE_JOB, giveGameRole } from '../src/hub/game-role.ts'
import { InteractionResponseType, InteractionType, MessageFlags } from '../src/discord/types.ts'
import { fakeDiscord } from './discord.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { resetSettings } from './reset-settings.ts'
import { encodeCustomId } from '../src/discord/custom-id.ts'
import { makeGm } from './gm.ts'
import { as, caller, testEnv } from './helpers.ts'
import { addPerson } from './rows.ts'

/**
 * Signing up from the site without being in the Kith server: the signup is
 * written and held, an organiser is asked once, and their answer either makes
 * an invite or gives the places back. Plus In and Interested.
 */
const app = createApp()
const discord = await fakeDiscord()
const ORGANISER_ROLE = 'role-organiser'
const later = Math.floor(Date.now() / 1000) + 7 * 86_400

/** People Discord says are not in the guild. */
let outsiders = new Set<string>()
/** People Discord says are not in the second circle's server (g2), whatever the first says. */
let notInSecond = new Set<string>()
let posted: Array<{ channel: string; body: { content: string; components: unknown[] } }> = []
let invites: string[] = []
let inviteRefusal: number | null = null
let discordDown = false
let granted: string[] = []
let roleRefusal = false
/**
 * Kith can't make an invite while somebody is on the site (a missing Create
 * Invite, say), so the open door falls back to asking whoever runs the game.
 * Most of this file is about that ask.
 */
let shutDoor = false

const bindings = () => discord.env(testEnv())

async function call(method: string, path: string, cookie?: string, body?: unknown) {
  // Only a sign-up meets the shut door: an organiser answering at it is the way through.
  if (!shutDoor || !path.startsWith('/api/v1/') || path.startsWith('/api/v1/door/'))
    return send(method, path, cookie, body)
  const was = inviteRefusal
  inviteRefusal = 403
  try {
    return await send(method, path, cookie, body)
  } finally {
    inviteRefusal = was
  }
}

const send = caller({ env: bindings })

function signupOf(targetType: 'campaign_forming', targetId: string, userId: string) {
  return db(env)
    .select()
    .from(schema.signups)
    .where(
      and(
        eq(schema.signups.targetType, targetType),
        eq(schema.signups.targetId, targetId),
        eq(schema.signups.userId, userId)
      )
    )
    .get()
}

function requestOf(userId: string) {
  return db(env)
    .select()
    .from(schema.serverRequests)
    .where(eq(schema.serverRequests.userId, userId))
    .get()
}

beforeEach(async () => {
  outsiders = new Set(['2001'])
  notInSecond = new Set()
  posted = []
  invites = []
  inviteRefusal = null
  discordDown = false
  granted = []
  roleRefusal = false
  shutDoor = false
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const role = url.match(/\/members\/(\d+)\/roles\/([^/]+)$/)
    if (role && init?.method === 'PUT') {
      if (outsiders.has(role[1]!))
        return Response.json({ code: 10007, message: 'Unknown Member' }, { status: 404 })
      if (roleRefusal)
        return Response.json({ code: 50013, message: 'Missing Permissions' }, { status: 403 })
      granted.push(`${role[1]}:${role[2]}`)
      return new Response(null, { status: 204 })
    }
    const member = url.match(/\/guilds\/([^/]+)\/members\/(\d+)$/)
    if (member) {
      if (discordDown) return Response.json({ message: 'oops' }, { status: 500 })
      const [, guild, who] = member as unknown as [string, string, string]
      if (guild === 'g2' ? notInSecond.has(who) : outsiders.has(who)) {
        return Response.json({ code: 10007, message: 'Unknown Member' }, { status: 404 })
      }
      return Response.json({ roles: who === '1003' ? [ORGANISER_ROLE] : [] })
    }
    const invite = url.match(/\/channels\/([^/]+)\/invites$/)
    if (invite) {
      if (inviteRefusal)
        return Response.json(
          { code: 50013, message: 'Missing Permissions' },
          { status: inviteRefusal }
        )
      const code = `inv${invites.length + 1}`
      invites.push(invite[1]!)
      return Response.json({
        code,
        expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString()
      })
    }
    const message = url.match(/\/channels\/([^/]+)\/messages$/)
    if (message) {
      posted.push({ channel: message[1]!, body: JSON.parse(String(init?.body)) })
      return Response.json({ id: `msg-${posted.length}`, channel_id: message[1] })
    }
    return new Response('unexpected', { status: 500 })
  }) as typeof fetch

  for (const table of [
    'server_requests',
    'attendance',
    'signups',
    'campaign_members',
    'sessions',
    'game_days',
    'campaigns',
    'games',
    'audit_log',
    'jobs',
    'publications',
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
  await addPerson('2001', 'Newcomer')

  await db(env)
    .insert(schema.games)
    .values([
      { id: 'daggerheart', name: 'Daggerheart', maxPlayers: 5 },
      { id: 'arcs', name: 'Arcs', category: 'board', maxPlayers: 4 }
    ])
  await db(env).insert(schema.campaigns).values({
    id: 'colossus',
    name: 'Colossus of the Drylands',
    kind: 'run',
    gameId: 'daggerheart',
    capacity: 1,
    visibility: 'public'
  })
  // A second table signing up, for the asks that span two.
  await db(env).insert(schema.campaigns).values({
    id: 'ember',
    name: 'Ember Run',
    kind: 'run',
    gameId: 'daggerheart',
    visibility: 'public'
  })
})

describe('In and Interested', () => {
  it('takes a seat for In and none for Interested', async () => {
    const res = await call('PUT', '/api/v1/campaigns/colossus/signup', await as('1001'), {
      action: 'interested'
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      listing: { mine: string; taken: number; interested: number }
    }
    expect(body.listing).toMatchObject({ mine: 'interested', taken: 0, interested: 1 })
    expect((await signupOf('campaign_forming', 'colossus', '1001'))?.state).toBe('interested')
  })

  it('changes only by un-signing up and signing up again', async () => {
    const cookie = await as('1001')
    await call('PUT', '/api/v1/campaigns/ember/signup', cookie, { action: 'interested' })
    await call('PUT', '/api/v1/campaigns/ember/signup', cookie, { action: 'seat' })
    expect((await signupOf('campaign_forming', 'ember', '1001'))?.state).toBe('interested')

    await call('PUT', '/api/v1/campaigns/ember/signup', cookie, { action: 'out' })
    await call('PUT', '/api/v1/campaigns/ember/signup', cookie, { action: 'seat' })
    expect((await signupOf('campaign_forming', 'ember', '1001'))?.state).toBe('in')
  })

  it('asks nobody about somebody already in the server', async () => {
    await call('PUT', '/api/v1/campaigns/colossus/signup', await as('1001'), { action: 'seat' })
    expect(await requestOf('1001')).toBeUndefined()
  })

  it("refuses an action it doesn't know", async () => {
    const res = await call('PUT', '/api/v1/campaigns/colossus/signup', await as('1001'), {
      action: 'maybe'
    })
    expect(res.status).toBe(400)
  })
})

describe("somebody not in the server, when Kith can't make an invite at once", () => {
  beforeEach(() => {
    shutDoor = true
  })

  it('is signed up, held, and asked about once', async () => {
    const cookie = await as('2001')
    const res = await call('PUT', '/api/v1/campaigns/colossus/signup', cookie, { action: 'seat' })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { listing: { mine: string; held: boolean; taken: number } }
    expect(body.listing).toMatchObject({ mine: 'in', held: true, taken: 1 })

    await call('PUT', '/api/v1/campaigns/ember/signup', cookie, { action: 'interested' })
    expect((await requestOf('2001'))?.state).toBe('pending')
    const jobs = await db(env).select().from(schema.jobs).where(eq(schema.jobs.kind, ASK_JOB)).all()
    expect(jobs).toHaveLength(1)

    const me = (await (await call('GET', '/api/v1/session', cookie)).json()) as {
      server: string
      invite: string | null
    }
    expect(me).toMatchObject({ server: 'pending', invite: null })
    // A held place is a place, not membership of the table.
    expect(await isMemberOf(env, 'campaign', 'colossus', '2001')).toBe(false)
  })

  it('posts the ask in the Staging channel, with both buttons', async () => {
    await call('PUT', '/api/v1/campaigns/colossus/signup', await as('2001'), { action: 'seat' })
    await postAsk(env, '2001', FIRST_CIRCLE_ID)
    await postAsk(env, '2001', FIRST_CIRCLE_ID)
    expect(posted).toHaveLength(1)
    expect(posted[0]!.channel).toBe('staging-1')
    expect(posted[0]!.body.content).toContain('Newcomer')
    expect(posted[0]!.body.content).toContain('Colossus of the Drylands: In')
    expect(JSON.stringify(posted[0]!.body.components)).toContain('o1:door:in:2001')
    expect((await requestOf('2001'))?.discordMessageId).toBe('msg-1')
  })

  it('uses the approvals channel when one is set', async () => {
    await setSetting(env, SETTING_KEYS.approvalsChannelId, 'approvals-1', FIRST_CIRCLE_ID)
    await call('PUT', '/api/v1/campaigns/colossus/signup', await as('2001'), { action: 'seat' })
    await postAsk(env, '2001', FIRST_CIRCLE_ID)
    expect(posted[0]!.channel).toBe('approvals-1')
  })

  it('gets an invite once an organiser lets them in from the dashboard', async () => {
    const cookie = await as('2001')
    await call('PUT', '/api/v1/campaigns/colossus/signup', cookie, { action: 'seat' })

    const door = (await (
      await call('GET', `/api/v1/circles/${FIRST_CIRCLE_ID}/door`, await as('1003'))
    ).json()) as {
      rows: Array<{ person: { id: string }; state: string; signups: unknown[] }>
    }
    expect(door.rows).toHaveLength(1)
    expect(door.rows[0]).toMatchObject({ person: { id: '2001' }, state: 'pending' })

    const res = await call('PUT', '/api/v1/door/2001', await as('1003'), { answer: 'let-in' })
    expect(res.status).toBe(200)
    expect(invites).toEqual(['sched-1'])
    expect((await requestOf('2001'))?.state).toBe('approved')

    const me = (await (await call('GET', '/api/v1/session', cookie)).json()) as {
      server: string
      invite: string | null
    }
    expect(me).toEqual(
      expect.objectContaining({ server: 'approved', invite: 'https://discord.gg/inv1' })
    )
    const listing = (await (
      await call('GET', '/api/v1/listings/campaign/colossus', cookie)
    ).json()) as {
      listing: { held: boolean; mine: string }
    }
    expect(listing.listing).toMatchObject({ mine: 'in', held: false })

    // Once Discord sees them in the server, the invite goes away.
    outsiders.delete('2001')
    const after = (await (await call('GET', '/api/v1/session', cookie)).json()) as {
      server: string
      invite: string | null
    }
    expect(after).toEqual(expect.objectContaining({ server: 'member', invite: null }))
    expect((await requestOf('2001'))?.joinedAt).not.toBeNull()
  })

  it("stays waiting, and says why, when the bot can't make invites", async () => {
    await call('PUT', '/api/v1/campaigns/colossus/signup', await as('2001'), { action: 'seat' })
    inviteRefusal = 403
    const res = await call('PUT', '/api/v1/door/2001', await as('1003'), { answer: 'let-in' })
    expect(res.status).toBe(409)
    expect(((await res.json()) as { error: { message: string } }).error.message).toMatch(
      /Create Invite/
    )
    expect((await requestOf('2001'))?.state).toBe('pending')
  })

  it("gives every place back when turned away, and can't sign up again", async () => {
    const cookie = await as('2001')
    await call('PUT', '/api/v1/campaigns/colossus/signup', cookie, { action: 'seat' })
    await call('PUT', '/api/v1/campaigns/ember/signup', cookie, { action: 'seat' })

    const res = await call('PUT', '/api/v1/door/2001', await as('1003'), { answer: 'turn-away' })
    expect(res.status).toBe(200)
    expect((await signupOf('campaign_forming', 'colossus', '2001'))?.state).toBe('out')
    expect((await signupOf('campaign_forming', 'ember', '2001'))?.state).toBe('out')

    const again = await call('PUT', '/api/v1/campaigns/colossus/signup', cookie, { action: 'seat' })
    expect(again.status).toBe(403)
  })

  it('is a member, request closed, if they turn up in the server another way', async () => {
    const cookie = await as('2001')
    await call('PUT', '/api/v1/campaigns/colossus/signup', cookie, { action: 'interested' })
    outsiders.delete('2001')
    await call('PUT', '/api/v1/campaigns/ember/signup', cookie, { action: 'seat' })
    const request = await requestOf('2001')
    expect(request?.state).toBe('approved')
    expect(request?.joinedAt).not.toBeNull()
  })
})

describe('what the review caught', () => {
  it('leaves somebody still waiting off the roster when the campaign starts', async () => {
    shutDoor = true
    await db(env)
      .update(schema.campaigns)
      .set({ capacity: null })
      .where(eq(schema.campaigns.id, 'colossus'))
    await call('PUT', '/api/v1/campaigns/colossus/signup', await as('2001'), { action: 'seat' })
    await call('PUT', '/api/v1/campaigns/colossus/signup', await as('1001'), { action: 'seat' })
    await transition(env, 'colossus', 'RUNNING', '1003')
    const roster = await db(env)
      .select({ userId: schema.campaignMembers.userId })
      .from(schema.campaignMembers)
      .where(eq(schema.campaignMembers.campaignId, 'colossus'))
      .all()
    expect(roster.map(r => r.userId)).toEqual(['1001'])
  })

  it("signs a member up anyway when Discord can't answer, and checks again later", async () => {
    discordDown = true
    const res = await call('PUT', '/api/v1/campaigns/colossus/signup', await as('1001'), {
      action: 'seat'
    })
    expect(res.status).toBe(200)
    expect((await signupOf('campaign_forming', 'colossus', '1001'))?.state).toBe('in')
    const jobs = await db(env)
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.kind, CHECK_JOB))
      .all()
    expect(jobs).toHaveLength(1)
  })

  it('gives the seat back when the later check finds somebody turned away before', async () => {
    const decidedAt = Math.floor(Date.now() / 1000) - 3600
    await db(env)
      .insert(schema.serverRequests)
      .values({ userId: '2001', circleId: FIRST_CIRCLE_ID, state: 'declined', decidedAt })
    // Seated while Discord couldn't say whether they were in.
    await addPerson('2001')
    await joinForming(env, 'colossus', '2001')
    await checkLater(env, '2001', FIRST_CIRCLE_ID)
    expect(await placesOf(env, '2001')).toEqual([])
    await env.DB.prepare('UPDATE jobs SET run_at = 0').run()
    await drainJobs(env)
    expect((await signupOf('campaign_forming', 'colossus', '2001'))?.state).toBe('out')
  })

  it('counts a seat from before they were turned away once the check finds them in', async () => {
    const decidedAt = Math.floor(Date.now() / 1000)
    await addPerson('2001')
    await joinForming(env, 'colossus', '2001')
    await db(env)
      .update(schema.signups)
      .set({ updatedAt: decidedAt - 60 })
    await db(env)
      .insert(schema.serverRequests)
      .values({
        userId: '2001',
        circleId: FIRST_CIRCLE_ID,
        state: 'declined',
        decidedAt: decidedAt - 30
      })
    outsiders.delete('2001')
    expect(await placesOf(env, '2001')).toEqual([])
    await checkLater(env, '2001', FIRST_CIRCLE_ID)
    await env.DB.prepare('UPDATE jobs SET run_at = 0').run()
    await drainJobs(env)
    expect(await placesOf(env, '2001')).toHaveLength(1)
  })

  it('notices somebody waiting who joined the server another way', async () => {
    const cookie = await as('2001')
    await call('PUT', '/api/v1/campaigns/colossus/signup', cookie, { action: 'seat' })
    outsiders.delete('2001')
    const me = (await (await call('GET', '/api/v1/session', cookie)).json()) as { server: string }
    expect(me.server).toBe('member')
    expect(await isMemberOf(env, 'campaign', 'colossus', '2001')).toBe(true)
  })

  it('takes a press on its post from somebody waiting who is in by now', async () => {
    await call('PUT', '/api/v1/campaigns/colossus/signup', await as('2001'), { action: 'seat' })
    const colossus = { id: 'colossus', state: 'FORMING' }
    await db(env).update(schema.serverRequests).set({ state: 'pending' })
    outsiders.delete('2001')
    expect(await isWithoutPlace(env, colossus, '2001')).toBe(true)
    expect(await lacksPlaceNow(env, colossus, '2001')).toBe(false)
  })

  it('says which places a campaign that stopped moving kept', async () => {
    const cookie = await as('2001')
    await call('PUT', '/api/v1/campaigns/colossus/signup', cookie, { action: 'seat' })
    await call('PUT', '/api/v1/campaigns/ember/signup', cookie, { action: 'seat' })
    await db(env)
      .update(schema.campaigns)
      .set({ state: 'RUNNING' })
      .where(eq(schema.campaigns.id, 'ember'))

    const res = await call('PUT', '/api/v1/door/2001', await as('1003'), { answer: 'turn-away' })
    const body = (await res.json()) as { outcome: string; kept: string[] }
    expect(body).toEqual({ outcome: 'turned-away', inviteUrl: null, kept: ['Ember Run'] })
    expect((await signupOf('campaign_forming', 'colossus', '2001'))?.state).toBe('out')
  })
})

describe("the approvals post's buttons", () => {
  async function click(customId: string, roles: string[]) {
    return app.fetch(
      await discord.request({
        type: InteractionType.MESSAGE_COMPONENT,
        data: { custom_id: customId, component_type: 2 },
        member: { user: { id: '1003', username: 'rowan', global_name: 'Rowan' }, roles },
        guild_id: 'g1',
        message: { id: 'msg-1', channel_id: 'staging-1' }
      }),
      bindings()
    )
  }

  beforeEach(() => {
    shutDoor = true
  })

  it('lets them in for an organiser and rewrites the post without buttons', async () => {
    await call('PUT', '/api/v1/campaigns/colossus/signup', await as('2001'), { action: 'seat' })
    const res = await click('o1:door:in:2001', [ORGANISER_ROLE])
    const json = (await res.json()) as {
      type: number
      data: { content: string; components: unknown[] }
    }
    expect(json.type).toBe(InteractionResponseType.UPDATE_MESSAGE)
    expect(json.data.content).toContain('Let in by <@1003>')
    expect(json.data.content).toContain('https://discord.gg/inv1')
    expect(json.data.components).toEqual([])
    expect((await requestOf('2001'))?.decidedBy).toBe('1003')
  })

  it('refuses anybody else, ephemerally, and changes nothing', async () => {
    await call('PUT', '/api/v1/campaigns/colossus/signup', await as('2001'), { action: 'seat' })
    // Rowan clicks, but is nobody's GM here now.
    await makeGm(env, null)
    const res = await click('o1:door:no:2001', [])
    const json = (await res.json()) as { type: number; data: { flags: number } }
    expect(json.type).toBe(InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE)
    expect(json.data.flags & MessageFlags.EPHEMERAL).toBeTruthy()
    expect((await requestOf('2001'))?.state).toBe('pending')
  })

  it('degrades a malformed id to the retired-post response', async () => {
    const res = await click('o1:door:maybe:2001', [ORGANISER_ROLE])
    const json = (await res.json()) as { data: { content: string } }
    expect(json.data.content).toMatch(/retired/)
  })
})

describe('asking the GM by DM', () => {
  let closed = false
  beforeEach(async () => {
    closed = false
    shutDoor = true
    const inner = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/users/@me/channels')) {
        const { recipient_id } = JSON.parse(String(init?.body)) as { recipient_id: string }
        return Response.json({ id: `dm-${recipient_id}` })
      }
      if (closed && /\/channels\/dm-[^/]+\/messages$/.test(url)) {
        return Response.json(
          { code: 50007, message: 'Cannot send messages to this user' },
          { status: 403 }
        )
      }
      return inner(input, init)
    }) as typeof fetch
    // Rowan runs Colossus.
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'colossus', userId: '1003', role: 'gm', joinedAt: 1 })
  })

  it("DMs the game's GM instead of posting in a channel, once", async () => {
    await call('PUT', '/api/v1/campaigns/colossus/signup', await as('2001'), { action: 'seat' })
    await postAsk(env, '2001', FIRST_CIRCLE_ID)
    await postAsk(env, '2001', FIRST_CIRCLE_ID)

    expect(posted.map(p => p.channel)).toEqual(['dm-1003'])
    expect(JSON.stringify(posted[0]!.body.components)).toContain('o1:door:in:2001')
  })

  it('DMs the GM of the campaign they signed up for', async () => {
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'ember', userId: '1001', role: 'gm', joinedAt: 1 })
    await call('PUT', '/api/v1/campaigns/ember/signup', await as('2001'), { action: 'interested' })
    await postAsk(env, '2001', FIRST_CIRCLE_ID)

    expect(posted.map(p => p.channel)).toEqual(['dm-1001'])
  })

  it("DMs Kith's admin when nobody runs what they signed up for", async () => {
    await env.DB.prepare('DELETE FROM campaign_members').run()
    await setSetting(env, SETTING_KEYS.adminUserId, '1001', FIRST_CIRCLE_ID)
    await call('PUT', '/api/v1/campaigns/colossus/signup', await as('2001'), { action: 'seat' })
    await postAsk(env, '2001', FIRST_CIRCLE_ID)

    expect(posted.map(p => p.channel)).toEqual(['dm-1001'])
  })

  it("falls back to the approvals channel when the GM's DMs are closed", async () => {
    closed = true
    await call('PUT', '/api/v1/campaigns/colossus/signup', await as('2001'), { action: 'seat' })
    await postAsk(env, '2001', FIRST_CIRCLE_ID)

    expect(posted.map(p => p.channel)).toEqual(['staging-1'])
  })

  it("takes the GM's answer from the DM, where Discord sends no roles", async () => {
    await call('PUT', '/api/v1/campaigns/colossus/signup', await as('2001'), { action: 'seat' })
    const res = await app.fetch(
      await discord.request({
        type: InteractionType.MESSAGE_COMPONENT,
        data: { custom_id: 'o1:door:in:2001', component_type: 2 },
        user: { id: '1003', username: 'rowan', global_name: 'Rowan' },
        message: { id: 'msg-1', channel_id: 'dm-1003' }
      }),
      bindings()
    )
    const json = (await res.json()) as { type: number; data: { content: string } }
    expect(json.type).toBe(InteractionResponseType.UPDATE_MESSAGE)
    expect((await requestOf('2001'))?.decidedBy).toBe('1003')
  })

  it('refuses somebody who is neither the GM nor an organiser, in a DM', async () => {
    await call('PUT', '/api/v1/campaigns/colossus/signup', await as('2001'), { action: 'seat' })
    const res = await app.fetch(
      await discord.request({
        type: InteractionType.MESSAGE_COMPONENT,
        data: { custom_id: 'o1:door:in:2001', component_type: 2 },
        user: { id: '1001', username: 'ada', global_name: 'Ada' },
        message: { id: 'msg-1', channel_id: 'dm-1001' }
      }),
      bindings()
    )
    const json = (await res.json()) as { data: { flags: number } }
    expect(json.data.flags & MessageFlags.EPHEMERAL).toBeTruthy()
    expect((await requestOf('2001'))?.state).toBe('pending')
  })
})

it('shows a second decider what was already decided, rather than deciding again', async () => {
  shutDoor = true
  await call('PUT', '/api/v1/campaigns/colossus/signup', await as('2001'), { action: 'seat' })
  const tap = (arg: string, roles: string[]) =>
    discord
      .request({
        type: InteractionType.MESSAGE_COMPONENT,
        data: { custom_id: `o1:door:${arg}:2001`, component_type: 2 },
        member: { user: { id: '1003', username: 'rowan', global_name: 'Rowan' }, roles },
        guild_id: 'g1',
        message: { id: 'msg-1', channel_id: 'staging-1' }
      })
      .then(req => app.fetch(req, bindings()))
  await tap('no', [ORGANISER_ROLE])
  const res = await tap('in', [ORGANISER_ROLE])
  const json = (await res.json()) as { type: number; data: { content: string } }

  expect(json.type).toBe(InteractionResponseType.UPDATE_MESSAGE)
  expect(json.data.content).toContain('Not this time')
  expect((await requestOf('2001'))?.state).toBe('declined')
})

describe("the game's role and channel", () => {
  beforeEach(async () => {
    await db(env)
      .update(schema.campaigns)
      .set({ discordRoleId: 'role-colossus', discordChannelId: 'colossus-sched' })
      .where(eq(schema.campaigns.id, 'colossus'))
  })

  function jobsOf(kind: string) {
    return db(env).select().from(schema.jobs).where(eq(schema.jobs.kind, kind)).all()
  }

  it('gives somebody already in the server the role when they mark themselves Interested', async () => {
    const res = await call('PUT', '/api/v1/campaigns/colossus/signup', await as('1001'), {
      action: 'interested'
    })
    const body = (await res.json()) as { listing: { channelUrl: string | null } }
    expect(body.listing.channelUrl).toBe('https://discord.com/channels/g1/colossus-sched')

    const jobs = await jobsOf(ROLE_JOB)
    expect(jobs.map(j => j.payload)).toEqual([{ userId: '1001', campaignId: 'colossus' }])
    expect(await giveGameRole(env, '1001', 'colossus')).toBe('given')
    expect(granted).toEqual(['1001:role-colossus'])
  })

  it("doesn't give the role again on a repeat click, so a GM's call stands", async () => {
    const cookie = await as('1001')
    await call('PUT', '/api/v1/campaigns/colossus/signup', cookie, { action: 'interested' })
    await env.DB.prepare("UPDATE jobs SET state = 'done'").run()
    await call('PUT', '/api/v1/campaigns/colossus/signup', cookie, { action: 'interested' })
    expect((await jobsOf(ROLE_JOB)).map(j => j.state)).toEqual(['done'])
  })

  it('gives nothing to somebody who un-signed up before the role went out', async () => {
    const cookie = await as('1001')
    await call('PUT', '/api/v1/campaigns/colossus/signup', cookie, { action: 'interested' })
    await call('PUT', '/api/v1/campaigns/colossus/signup', cookie, { action: 'out' })
    expect(await giveGameRole(env, '1001', 'colossus')).toBe('not-signed-up')
    expect(granted).toEqual([])
  })

  it("says so, and stops, when the bot can't give roles", async () => {
    roleRefusal = true
    await call('PUT', '/api/v1/campaigns/colossus/signup', await as('1001'), { action: 'seat' })
    expect(await giveGameRole(env, '1001', 'colossus')).toBe('no-permission')
  })

  it("keeps a stranger off the role and the channel until they're let in and arrive", async () => {
    shutDoor = true
    const cookie = await as('2001')
    const res = await call('PUT', '/api/v1/campaigns/colossus/signup', cookie, {
      action: 'interested'
    })
    expect(
      ((await res.json()) as { listing: { channelUrl: string | null } }).listing.channelUrl
    ).toBeNull()
    expect(await jobsOf(ROLE_JOB)).toHaveLength(0)

    await call('PUT', '/api/v1/door/2001', await as('1003'), { answer: 'let-in' })
    expect((await jobsOf(WATCH_JOB)).map(j => j.id)).toEqual([`${WATCH_JOB}:2001:0`])

    // Not there yet: look again later.
    expect(await watchForJoin(env, '2001', FIRST_CIRCLE_ID, 0)).toBe('waiting')
    expect((await jobsOf(WATCH_JOB)).map(j => j.id)).toContain(`${WATCH_JOB}:2001:1`)
    expect(await jobsOf(ROLE_JOB)).toHaveLength(0)

    // They used the invite.
    outsiders.delete('2001')
    expect(await watchForJoin(env, '2001', FIRST_CIRCLE_ID, 1)).toBe('joined')
    expect((await jobsOf(ROLE_JOB)).map(j => j.payload)).toEqual([
      { userId: '2001', campaignId: 'colossus' }
    ])
    expect(await giveGameRole(env, '2001', 'colossus')).toBe('given')
    expect(granted).toEqual(['2001:role-colossus'])
    expect(await watchForJoin(env, '2001', FIRST_CIRCLE_ID, 2)).toBe('done')
  })

  it("DMs Kith's admin about somebody waiting, as well as the game's GM", async () => {
    let dms = 0
    const inner = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/users/@me/channels')) {
        const { recipient_id } = JSON.parse(String(init?.body)) as { recipient_id: string }
        dms++
        return Response.json({ id: `dm-${recipient_id}` })
      }
      return inner(input, init)
    }) as typeof fetch
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'colossus', userId: '1003', role: 'gm', joinedAt: 1 })
    await setSetting(env, SETTING_KEYS.adminUserId, '1001', FIRST_CIRCLE_ID)

    await call('PUT', '/api/v1/campaigns/colossus/signup', await as('2001'), {
      action: 'interested'
    })
    await postAsk(env, '2001', FIRST_CIRCLE_ID)

    expect(dms).toBe(2)
    expect(posted.map(p => p.channel).sort()).toEqual(['dm-1001', 'dm-1003'])
  })
})

describe('the open door', () => {
  beforeEach(async () => {
    await db(env)
      .update(schema.campaigns)
      .set({ discordRoleId: 'role-colossus', discordChannelId: 'colossus-sched' })
      .where(eq(schema.campaigns.id, 'colossus'))
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'colossus', userId: '1003', role: 'gm', joinedAt: 1 })
    const inner = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/users/@me/channels')) {
        const { recipient_id } = JSON.parse(String(init?.body)) as { recipient_id: string }
        return Response.json({ id: `dm-${recipient_id}` })
      }
      return inner(input, init)
    }) as typeof fetch
  })

  it('lets a stranger straight in as they sign up, with an invite on the page', async () => {
    const cookie = await as('2001')
    const res = await call('PUT', '/api/v1/campaigns/colossus/signup', cookie, {
      action: 'interested'
    })
    const body = (await res.json()) as { listing: { mine: string; held: boolean } }
    expect(body.listing).toMatchObject({ mine: 'interested', held: false })

    const request = await requestOf('2001')
    expect(request).toMatchObject({ state: 'approved', decidedBy: null, inviteCode: 'inv1' })
    const me = (await (await call('GET', '/api/v1/session', cookie)).json()) as {
      server: string
      invite: string | null
    }
    expect(me).toMatchObject({ server: 'approved', invite: 'https://discord.gg/inv1' })
    expect(
      (await db(env).select().from(schema.jobs).where(eq(schema.jobs.kind, WATCH_JOB)).all()).length
    ).toBe(1)
  })

  it("gives the game's role when they arrive", async () => {
    await call('PUT', '/api/v1/campaigns/colossus/signup', await as('2001'), {
      action: 'interested'
    })
    outsiders.delete('2001')
    expect(await watchForJoin(env, '2001', FIRST_CIRCLE_ID, 0)).toBe('joined')
    expect(await giveGameRole(env, '2001', 'colossus')).toBe('given')
    expect(granted).toEqual(['2001:role-colossus'])
  })

  it('tells the GM, who can still say Not this time', async () => {
    await call('PUT', '/api/v1/campaigns/colossus/signup', await as('2001'), { action: 'seat' })
    await postAsk(env, '2001', FIRST_CIRCLE_ID)
    expect(posted.map(p => p.channel)).toEqual(['dm-1003'])
    expect(posted[0]!.body.content).toContain('let them straight in')
    expect(JSON.stringify(posted[0]!.body.components)).toContain('o1:door:no:2001')
    expect(JSON.stringify(posted[0]!.body.components)).not.toContain('o1:door:in:2001')

    const res = await app.fetch(
      await discord.request({
        type: InteractionType.MESSAGE_COMPONENT,
        data: { custom_id: 'o1:door:no:2001', component_type: 2 },
        user: { id: '1003', username: 'rowan', global_name: 'Rowan' },
        message: { id: 'msg-1', channel_id: 'dm-1003' }
      }),
      bindings()
    )
    const json = (await res.json()) as { type: number; data: { content: string } }
    expect(json.type).toBe(InteractionResponseType.UPDATE_MESSAGE)
    expect(json.data.content).toContain('Not this time')
    expect((await requestOf('2001'))?.state).toBe('declined')
    expect((await signupOf('campaign_forming', 'colossus', '2001'))?.state).toBe('out')
  })

  it('lets in somebody who was waiting from before on their next signup click, not on a visit', async () => {
    shutDoor = true
    const cookie = await as('2001')
    await call('PUT', '/api/v1/campaigns/colossus/signup', cookie, { action: 'seat' })
    expect((await requestOf('2001'))?.state).toBe('pending')

    shutDoor = false
    const me = (await (await call('GET', '/api/v1/session', cookie)).json()) as { server: string }
    expect(me.server).toBe('pending')
    expect(invites).toEqual([])

    await call('PUT', '/api/v1/campaigns/colossus/signup', cookie, { action: 'seat' })
    expect((await requestOf('2001'))?.state).toBe('approved')
  })

  it("revokes the invite when the GM says Not this time, and a later join doesn't undo it", async () => {
    const revoked: string[] = []
    const inner = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const m = url.match(/\/invites\/([^/]+)$/)
      if (m && init?.method === 'DELETE') {
        revoked.push(m[1]!)
        return new Response(null, { status: 204 })
      }
      return inner(input, init)
    }) as typeof fetch
    const cookie = await as('2001')
    await call('PUT', '/api/v1/campaigns/colossus/signup', cookie, { action: 'seat' })
    await call('PUT', '/api/v1/door/2001', await as('1003'), { answer: 'turn-away' })
    expect(revoked).toEqual(['inv1'])

    outsiders.delete('2001')
    await call('PUT', '/api/v1/campaigns/ember/signup', cookie, { action: 'seat' })
    expect((await requestOf('2001'))?.state).toBe('declined')
  })

  it("tells a second game's GM when somebody Kith let in signs up for it too", async () => {
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'ember', userId: '1001', role: 'gm', joinedAt: 1 })
    const cookie = await as('2001')
    await call('PUT', '/api/v1/campaigns/colossus/signup', cookie, { action: 'seat' })
    await postAsk(env, '2001', FIRST_CIRCLE_ID)
    await env.DB.prepare("UPDATE jobs SET state = 'done' WHERE kind = ?").bind(ASK_JOB).run()
    await call('PUT', '/api/v1/campaigns/ember/signup', cookie, { action: 'seat' })
    const pending = await db(env)
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.kind, ASK_JOB))
      .all()
    expect(pending.map(j => j.state)).toEqual(['pending'])
    await postAsk(env, '2001', FIRST_CIRCLE_ID)
    expect(posted.map(p => p.channel).sort()).toEqual(['dm-1001', 'dm-1003'])
  })
})

describe('a door per circle', () => {
  beforeEach(async () => {
    // A second circle, on its own server, where the newcomer is in the first circle's server but not this one's.
    await db(env)
      .insert(schema.circles)
      .values({ id: 'second', name: 'Second', slug: 'second' })
      .onConflictDoNothing()
    await env.DB.prepare("UPDATE circles SET owner_user_id = '1001' WHERE id = 'second'").run()
    await setSetting(env, SETTING_KEYS.guildId, 'g2', 'second')
    await setSetting(env, SETTING_KEYS.schedulingChannelId, 'sched-2', 'second')
    await setSetting(env, SETTING_KEYS.approvalsChannelId, 'approvals-2', 'second')
    await db(env).insert(schema.campaigns).values({
      id: 'far',
      name: 'Far Shore',
      kind: 'run',
      visibility: 'public',
      circleId: 'second'
    })
    outsiders.delete('2001')
    notInSecond.add('2001')
  })

  afterEach(async () => {
    await env.DB.prepare("UPDATE circles SET guild_id = NULL WHERE id = 'second'").run()
  })

  it("opens on the campaign's own circle's server, and leaves the first circle's alone", async () => {
    const cookie = await as('2001')
    const res = await call('PUT', '/api/v1/campaigns/far/signup', cookie, { action: 'seat' })
    const body = (await res.json()) as { listing: { held: boolean; invite: string | null } }
    expect(invites).toEqual(['sched-2'])
    expect(body.listing).toMatchObject({ held: false, invite: 'https://discord.gg/inv1' })
    const rows = await db(env).select().from(schema.serverRequests).all()
    expect(rows.map(r => [r.userId, r.circleId, r.state])).toEqual([['2001', 'second', 'approved']])
    // In the first circle's server already: the site's own status says so.
    const me = (await (await call('GET', '/api/v1/session', cookie)).json()) as { server: string }
    expect(me.server).toBe('member')
  })

  it("asks that circle's people, on that circle's channel, with buttons that name it", async () => {
    shutDoor = true
    await call('PUT', '/api/v1/campaigns/far/signup', await as('2001'), { action: 'seat' })
    await postAsk(env, '2001', 'second')
    expect(posted.map(p => p.channel)).toEqual(['approvals-2'])
    expect(JSON.stringify(posted[0]!.body.components)).toContain('o1:door:in:2001.second')

    const first = (await (
      await call('GET', `/api/v1/circles/${FIRST_CIRCLE_ID}/door`, await as('1003'))
    ).json()) as { rows: unknown[] }
    expect(first.rows).toEqual([])
    const second = (await (
      await call('GET', '/api/v1/circles/second/door', await as('1001'))
    ).json()) as { rows: Array<{ person: { id: string } }> }
    expect(second.rows.map(r => r.person.id)).toEqual(['2001'])

    // The first circle's organiser doesn't run the second circle's door.
    expect(
      (
        await call('PUT', '/api/v1/door/2001', await as('1003'), {
          answer: 'let-in',
          circleId: 'second'
        })
      ).status
    ).toBe(404)
    const res = await call('PUT', '/api/v1/door/2001', await as('1001'), {
      answer: 'let-in',
      circleId: 'second'
    })
    expect(res.status).toBe(200)
    expect(invites).toEqual(['sched-2'])
    expect(await db(env).select().from(schema.serverRequests).get()).toMatchObject({
      circleId: 'second',
      state: 'approved',
      decidedBy: '1001'
    })
  })

  it("answers a button on the second circle's ask for that circle", async () => {
    shutDoor = true
    await call('PUT', '/api/v1/campaigns/far/signup', await as('2001'), { action: 'seat' })
    const res = await app.fetch(
      await discord.request({
        type: InteractionType.MESSAGE_COMPONENT,
        guild_id: 'g2',
        data: {
          custom_id: encodeCustomId({ action: 'door', arg: 'no', target: '2001.second' }),
          component_type: 2
        },
        member: { user: { id: '1001', username: 'ada', global_name: null }, roles: [] },
        message: { id: 'msg-1', channel_id: 'approvals-2' }
      }),
      discord.env(env)
    )
    expect(((await res.json()) as { type: number }).type).toBe(
      InteractionResponseType.UPDATE_MESSAGE
    )
    expect((await signupOf('campaign_forming', 'far', '2001'))?.state).toBe('out')
    // Turned away at the second circle's door is no answer at the first's.
    const home = await call('PUT', '/api/v1/campaigns/ember/signup', await as('2001'), {
      action: 'seat'
    })
    expect(home.status).toBe(200)
    expect((await signupOf('campaign_forming', 'ember', '2001'))?.state).toBe('in')
  })
})
