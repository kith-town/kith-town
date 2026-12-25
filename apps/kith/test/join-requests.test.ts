import { quoted } from '../src/discord/markdown.ts'
import { env } from 'cloudflare:test'
import { openSession } from '@kithtown/worker/auth'
import { d1Sql } from '@kithtown/worker/d1'
import { beforeEach, describe, expect, it } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { answerAsk } from '../src/campaigns/join-requests.ts'
import { joinAsPlayer, takeSeat } from '../src/campaigns/invites.ts'
import { joinForming } from '../src/campaigns/forming-signup.ts'
import { transition } from '../src/campaigns/lifecycle.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { SESSION_COOKIE } from '../src/console/cookies.ts'
import { SIGN_IN_TABLES } from '../src/console/session.ts'
import { encodeCustomId } from '../src/discord/custom-id.ts'
import { createApp } from '../src/http/app.ts'
import { gamesFor } from '../src/hub/home-base.ts'
import { isMemberOf } from '../src/hub/membership.ts'
import {
  WATCH_JOB,
  inviteEverybody,
  inviteEverywhere,
  watchForJoin
} from '../src/hub/server-invite.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import { fakeDiscord } from './discord.ts'
import { NO_SITES, as as asDiscord, caller, testEnv } from './helpers.ts'
import { resetSettings } from './reset-settings.ts'
import { addCampaign, addMember, addPerson } from './rows.ts'

/**
 * How people come into a campaign (Jrvs, 2026-12-22): they ask to join and whoever
 * runs it answers, or they follow an invite, which needs no answer. Either way a place
 * is what invites them to its Discord server, then or once they have a Discord.
 */
const app = createApp()
const discord = await fakeDiscord()
const bindings = () => discord.env(testEnv(NO_SITES))
const api = caller({ env: bindings, base: '/api/v1' })

const GM = '1003'
const ADA = '1001'
const NEW = '2001'
/** Signed up by email, with no Discord. */
const BEA = '0b6c8f0e-6f1e-4c39-9d0a-5a4f1c2b3d4e'

const as = async (who: string) =>
  who === BEA
    ? `${SESSION_COOKIE}=${await openSession(d1Sql(env.DB), BEA, Date.now(), SIGN_IN_TABLES)}`
    : asDiscord(who)

/** Jobs arm jobs: what a place settles, then the invite, then the role. */
const settle = async () => {
  for (let turn = 0; turn < 3; turn++) await drainJobs(bindings())
}

/** Who Discord says is not in a server: by person, or `guild:person`. */
let outside = new Set<string>()
let granted: string[] = []
let made: string[] = []
let revoked: string[] = []
let sent: { to: string; body: { content: string; components: unknown[] } }[] = []
let inviteRefusal = false
let channelGone = false

beforeEach(async () => {
  outside = new Set([NEW, '3001'])
  granted = []
  made = []
  revoked = []
  sent = []
  inviteRefusal = false
  channelGone = false
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    const body = () => JSON.parse(String(init?.body))
    const role = url.match(/\/members\/(\d+)\/roles\/([^/]+)$/)
    if (role && init?.method === 'PUT') {
      if (outside.has(role[1]!))
        return Response.json({ code: 10007, message: 'Unknown Member' }, { status: 404 })
      granted.push(`${role[1]}:${role[2]}`)
      return new Response(null, { status: 204 })
    }
    const member = url.match(/\/guilds\/([^/]+)\/members\/(\d+)$/)
    if (member)
      return outside.has(member[2]!) || outside.has(`${member[1]}:${member[2]}`)
        ? Response.json({ code: 10007, message: 'Unknown Member' }, { status: 404 })
        : Response.json({ user: { id: member[2] }, roles: [] })
    const invite = url.match(/\/channels\/([^/]+)\/invites$/)
    if (invite) {
      if (channelGone)
        return Response.json({ code: 10003, message: 'Unknown Channel' }, { status: 404 })
      if (inviteRefusal)
        return Response.json({ code: 50013, message: 'Missing Permissions' }, { status: 403 })
      made.push(invite[1]!)
      return Response.json({
        code: `inv${made.length}`,
        expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString()
      })
    }
    const gone = url.match(/\/invites\/([^/]+)$/)
    if (gone && init?.method === 'DELETE') {
      revoked.push(gone[1]!)
      return Response.json({})
    }
    if (url.endsWith('/users/@me/channels'))
      return Response.json({ id: `dm-${body().recipient_id}` })
    const message = url.match(/\/channels\/([^/]+)\/messages$/)
    if (message) {
      sent.push({ to: message[1]!, body: body() })
      return Response.json({ id: `msg-${sent.length}`, channel_id: message[1] })
    }
    // Asked whether somebody is a bot.
    const user = url.match(/\/users\/(\d+)$/)
    if (user) return Response.json({ id: user[1], username: user[1] })
    return new Response('unexpected', { status: 500 })
  }) as typeof fetch

  for (const table of [
    'join_requests',
    'server_requests',
    'publications',
    'attendance',
    'signups',
    'campaign_members',
    'sessions',
    'campaign_invites',
    'campaigns',
    'audit_log',
    'jobs',
    'sign_in_sessions',
    'sign_in_accounts',
    'users',
    'settings',
    'circle_settings'
  ])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await resetSettings()
  await addPerson(GM, 'Rowan')
  await addPerson(ADA, 'Ada')
  await addPerson(NEW, 'Newcomer')
  await addPerson(BEA, { username: null, globalName: 'Bea' })
  await env.DB.prepare(
    "INSERT INTO sign_in_accounts (account_id, name, password_email, email_verified_at, password_hash, created_at, updated_at) VALUES (?, 'Bea', 'bea@example.com', 1, 'hash', 1, 1)"
  )
    .bind(BEA)
    .run()
  await addCampaign('colossus', {
    name: 'Colossus',
    state: 'FORMING',
    circleId: FIRST_CIRCLE_ID,
    visibility: 'public',
    discordRoleId: 'role-colossus'
  })
  await addMember('colossus', GM, { role: 'gm' })
})

const connect = async () => {
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await setSetting(env, SETTING_KEYS.schedulingChannelId, 'sched-1', FIRST_CIRCLE_ID)
}

const set = (over: Partial<typeof schema.campaigns.$inferInsert>) =>
  db(env).update(schema.campaigns).set(over).where(eq(schema.campaigns.id, 'colossus'))

const press = async (who: string, action: 'seat' | 'out', message?: string) =>
  api('PUT', '/campaigns/colossus/signup', await as(who), {
    action,
    ...(message ? { message } : {})
  })

/** Interested, from before it became a message on the ask: nothing writes one now, and those left still read. */
const interested = (who: string) =>
  db(env).insert(schema.signups).values({
    targetType: 'campaign_forming',
    targetId: 'colossus',
    userId: who,
    state: 'interested'
  })

interface Standing {
  mine: string | null
  open: boolean
  taken: number
  waitlist: number
  invite: string | null
}
const listing = async (who?: string) =>
  (
    (await (
      await api('GET', '/listings/campaign/colossus', who ? await as(who) : undefined)
    ).json()) as { listing: Standing }
  ).listing

type Item = { id: string; kind: string; askId: string; url?: string; [key: string]: unknown }
const inbox = async (who: string) =>
  ((await (await api('GET', '/me/inbox', await as(who))).json()) as { items: Item[] }).items

const askOf = async (who: string) =>
  (await db(env)
    .select()
    .from(schema.joinRequests)
    .where(and(eq(schema.joinRequests.campaignId, 'colossus'), eq(schema.joinRequests.userId, who)))
    .get())!

const answer = async (who: string, askId: string, value: 'let-in' | 'decline') =>
  api('PUT', `/asks/${askId}`, await as(who), { answer: value })

/** Asks, and is let in by the GM. */
const letIn = async (who: string) => {
  await press(who, 'seat')
  const res = await answer(GM, (await askOf(who)).id, 'let-in')
  expect(res.status).toBe(200)
  await settle()
}

const party = async (who: string) => {
  const res = await api('GET', '/campaigns/colossus/members', await as(who))
  return (await res.json()) as {
    joining: { id: string; person: { id: string }; message: string | null }[]
    signups: { person: { id: string }; state: string }[]
    members: { person: { id: string } }[]
    full: boolean
    acceptingSignups: boolean
  }
}

const follow = async (who: string) => {
  const link = (await (await api('GET', '/campaigns/colossus/invite', await as(GM))).json()) as {
    code: string
  }
  return api('POST', `/invites/${link.code}`, await as(who), {})
}

describe('asking to join', () => {
  it('carries a few words to the GM, wherever they read the ask', async () => {
    await press(NEW, 'seat', '  Only curious for now.\n@everyone  ')
    const said = 'Only curious for now.\n@everyone'
    expect(await inbox(GM)).toMatchObject([{ kind: 'ask', message: said }])
    expect((await party(GM)).joining).toMatchObject([{ message: said }])
    expect(await inbox(NEW)).toEqual([])

    // Taken back and asked again, the old words are gone.
    await press(NEW, 'out')
    await press(NEW, 'seat')
    expect(await inbox(GM)).toMatchObject([{ kind: 'ask', message: null }])
  })

  it('takes no more than 500 characters', async () => {
    expect((await press(NEW, 'seat', 'x'.repeat(501))).status).toBe(400)
    expect((await press(NEW, 'seat', 'x'.repeat(500))).status).toBe(200)
  })

  it('waits on the GM, in the Inbox and on Party, and gives nothing until they answer', async () => {
    const res = await press(NEW, 'seat')
    expect(await res.json()).toMatchObject({ outcome: 'asked', listing: { mine: 'asked' } })
    expect(await db(env).select().from(schema.signups).all()).toEqual([])
    expect(await isMemberOf(env, 'campaign', 'colossus', NEW)).toBe(false)
    expect(await listing()).toMatchObject({ taken: 0, mine: null })

    expect(await inbox(GM)).toMatchObject([
      { kind: 'ask', person: { id: NEW }, full: false, table: { id: 'colossus' } }
    ])
    expect(await inbox(ADA)).toEqual([])
    expect((await party(GM)).joining.map(ask => ask.person.id)).toEqual([NEW])

    // Their own lists say they asked, and nobody else's do.
    const hub = async (who: string) => {
      const { games } = (await (await api('GET', '/homes', await as(who))).json()) as {
        games: { slug: string; mine: boolean; askedAt: number | null }[]
      }
      return games.find(game => game.slug === 'colossus')
    }
    expect(await hub(NEW)).toMatchObject({ mine: false, askedAt: expect.any(Number) })
    expect(await hub(ADA)).toMatchObject({ askedAt: null })

    // Pressed again, nobody is asked twice.
    expect(await (await press(NEW, 'seat')).json()).toMatchObject({ outcome: 'unchanged' })
    expect(await db(env).select().from(schema.joinRequests).all()).toHaveLength(1)
  })

  it('seats whoever the GM lets in, tells them, and is answered once, by them alone', async () => {
    await press(NEW, 'seat')
    const { id } = await askOf(NEW)
    expect((await answer(ADA, id, 'let-in')).status).toBe(404)
    expect((await answer(NEW, id, 'let-in')).status).toBe(404)

    const res = await answer(GM, id, 'let-in')
    expect(await res.json()).toEqual({
      outcome: 'let-in',
      place: 'in',
      message: 'Newcomer is in.'
    })
    expect(await listing(NEW)).toMatchObject({ mine: 'in', taken: 1 })
    expect(await inbox(GM)).toEqual([])
    expect((await answer(GM, id, 'decline')).status).toBe(409)
    const logged = await db(env).select().from(schema.auditLog).all()
    expect(logged.map(row => [row.action, row.actorUserId])).toContainEqual(['ask.let-in', GM])

    await settle()
    expect(await inbox(NEW)).toMatchObject([{ kind: 'place', place: 'in', askId: id }])
    expect((await api('POST', `/asks/${id}/seen`, await as(ADA), {})).status).toBe(404)
    expect((await api('POST', `/asks/${id}/seen`, await as(NEW), {})).status).toBe(200)
    expect(await inbox(NEW)).toEqual([])
  })

  it('stands when it is not this time, though an invite link still lets them in', async () => {
    await press(NEW, 'seat')
    expect((await answer(GM, (await askOf(NEW)).id, 'decline')).status).toBe(200)
    expect(await listing(NEW)).toMatchObject({ mine: 'declined' })
    expect((await press(NEW, 'seat')).status).toBe(409)
    expect(await inbox(GM)).toEqual([])

    expect(await (await follow(NEW)).json()).toMatchObject({ outcome: 'seated' })
    await settle()
    expect(await listing(NEW)).toMatchObject({ mine: 'in' })
    // They pressed Join themselves: nothing to tell them.
    expect(await inbox(NEW)).toEqual([])
  })

  it('is taken back by whoever asked', async () => {
    await press(NEW, 'seat')
    const { id } = await askOf(NEW)
    expect(await (await press(NEW, 'out')).json()).toMatchObject({ outcome: 'withdrawn' })
    expect(await listing(NEW)).toMatchObject({ mine: null })
    expect(await inbox(GM)).toEqual([])
    expect((await answer(GM, id, 'let-in')).status).toBe(404)
  })

  it('is answered by an invite, or by the GM adding them', async () => {
    await press(NEW, 'seat')
    await press(ADA, 'seat')
    await follow(NEW)
    await api('PUT', `/campaigns/colossus/members/${ADA}`, await as(GM), { role: 'player' })
    await settle()
    expect((await party(GM)).joining).toEqual([])
    expect(await inbox(ADA)).toMatchObject([{ kind: 'place', place: 'in' }])
  })

  it('puts them on the waitlist when a forming one is full, and says when a seat opens', async () => {
    await set({ capacity: 1 })
    await joinForming(env, 'colossus', ADA)
    await press(NEW, 'seat')
    // Full, and with no date yet either.
    expect(await inbox(GM)).toMatchObject([{ kind: 'ask', full: true }, { kind: 'find-date' }])
    const { id } = await askOf(NEW)
    expect(await (await answer(GM, id, 'let-in')).json()).toMatchObject({ place: 'waitlisted' })
    await settle()
    expect(await inbox(NEW)).toMatchObject([{ kind: 'place', place: 'waitlisted' }])
    await api('POST', `/asks/${id}/seen`, await as(NEW), {})

    await press(ADA, 'out')
    await settle()
    expect(await listing(NEW)).toMatchObject({ mine: 'in' })
    expect(await inbox(NEW)).toMatchObject([{ kind: 'place', place: 'in' }])
  })

  it('seats them on the roster of a running one, while it has a seat', async () => {
    await transition(env, 'colossus', 'RUNNING', GM)
    await set({ capacity: 1 })
    expect(await listing()).toMatchObject({ open: true })
    await press(ADA, 'seat')
    await letIn(NEW)
    expect((await party(GM)).members.map(m => m.person.id).sort()).toEqual([GM, NEW])
    // Full now: the ask waits, and nobody new can make one.
    const full = await answer(GM, (await askOf(ADA)).id, 'let-in')
    expect(full.status).toBe(409)
    expect(JSON.stringify(await full.json())).toContain('full')
    expect((await askOf(ADA)).state).toBe('pending')
    expect((await press(BEA, 'seat')).status).toBe(409)
  })

  it('starts the campaign without whoever still waits for an answer', async () => {
    await press(NEW, 'seat')
    await joinForming(env, 'colossus', ADA)
    await transition(env, 'colossus', 'RUNNING', GM)
    const now = await party(GM)
    expect(now.members.map(m => m.person.id).sort()).toEqual([ADA, GM])
    expect(now.joining.map(ask => ask.person.id)).toEqual([NEW])
  })
})

describe('Interested from before', () => {
  it('needs no answer, and gives no seat, role, invite or anything only its people see', async () => {
    await connect()
    await interested(NEW)
    await interested(ADA)
    await settle()
    expect(await listing(NEW)).toMatchObject({ mine: 'interested', taken: 0, invite: null })
    expect(await isMemberOf(env, 'campaign', 'colossus', ADA)).toBe(false)
    expect([granted, made]).toEqual([[], []])
    // The GM sees who, by name.
    expect((await party(GM)).signups.map(s => [s.person.id, s.state]).sort()).toEqual([
      [ADA, 'interested'],
      [NEW, 'interested']
    ])
    expect(await inbox(GM)).toEqual([])
    // And may still ask to play.
    expect(await (await press(ADA, 'seat')).json()).toMatchObject({ outcome: 'asked' })
  })
})

describe('accepting sign-ups', () => {
  const accept = async (who: string, acceptingSignups: boolean) =>
    api('PATCH', '/campaigns/colossus', await as(who), { acceptingSignups })

  it('is a switch for whoever runs it, that an invite link goes past', async () => {
    expect(await party(GM)).toMatchObject({ acceptingSignups: true, full: false })
    expect((await accept(ADA, false)).status).toBe(404)
    expect((await accept(GM, false)).status).toBe(200)
    expect(await party(GM)).toMatchObject({ acceptingSignups: false })
    expect(await listing()).toMatchObject({ open: false })
    const refused = await press(NEW, 'seat')
    expect(refused.status).toBe(409)
    expect(JSON.stringify(await refused.json())).toContain('isn’t accepting sign-ups')
    expect((await follow(NEW)).status).toBe(200)

    await accept(GM, true)
    expect((await press(ADA, 'seat')).status).toBe(200)
  })

  it('lets those already in leave, and those asking be answered, while it is off', async () => {
    await press(NEW, 'seat')
    await joinForming(env, 'colossus', ADA)
    await accept(GM, false)
    expect((await press(ADA, 'out')).status).toBe(200)
    expect((await answer(GM, (await askOf(NEW)).id, 'let-in')).status).toBe(200)
  })

  it('is left as it was when the campaign starts, and means nothing once it has ended', async () => {
    await transition(env, 'colossus', 'RUNNING', GM)
    expect(await listing()).toMatchObject({ open: true })
    await transition(env, 'colossus', 'CONCLUDED', GM)
    expect(await listing()).toMatchObject({ open: false })
  })
})

describe('asked by DM', () => {
  const click = async (who: string, arg: 'in' | 'no', askId: string) => {
    const res = await app.fetch(
      await discord.press(encodeCustomId({ action: 'join', arg, target: askId }), {
        user: { id: who, username: who }
      }),
      bindings()
    )
    return (await res.json()) as { data: { content: string; components?: unknown[] } }
  }

  it('gives the GM both buttons, and rewrites the message into what was decided', async () => {
    await connect()
    await press(NEW, 'seat')
    await settle()
    expect(sent.map(message => message.to)).toEqual([`dm-${GM}`])
    expect(sent[0]!.body.content).toContain('**Newcomer**')
    expect(JSON.stringify(sent[0]!.body.components)).toContain('Let them in')

    const { id } = await askOf(NEW)
    expect((await click(ADA, 'in', id)).data.content).toContain('Only its GM')
    expect((await askOf(NEW)).state).toBe('pending')
    const done = await click(GM, 'in', id)
    expect(done.data.content).toContain('They’re in, let in by')
    expect(done.data.components).toEqual([])
    // A second press shows how it went rather than deciding again.
    expect((await click(GM, 'no', id)).data.content).toContain('They’re in')
    expect((await askOf(NEW)).state).toBe('approved')
  })

  it('sends none for a circle with no server', async () => {
    await press(NEW, 'seat')
    await settle()
    expect(sent).toEqual([])
    expect(await inbox(GM)).toHaveLength(1)
  })
})

describe('the invite to its Discord server', () => {
  beforeEach(connect)

  it('follows being let in, on the campaign’s page and in their Inbox, until they use it', async () => {
    await letIn(NEW)
    expect(made).toEqual(['sched-1'])
    expect(await listing(NEW)).toMatchObject({ invite: 'https://discord.gg/inv1' })
    expect(await inbox(NEW)).toContainEqual(
      expect.objectContaining({ kind: 'server-invite', url: 'https://discord.gg/inv1' })
    )
    expect(granted).toEqual([])
    const watching = await db(env)
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.kind, WATCH_JOB))
      .all()
    expect(watching.map(job => job.id)).toEqual([`${WATCH_JOB}:${NEW}:0`])
    expect(await watchForJoin(bindings(), NEW, FIRST_CIRCLE_ID, 0)).toBe('waiting')

    outside.delete(NEW)
    expect(await watchForJoin(bindings(), NEW, FIRST_CIRCLE_ID, 1)).toBe('joined')
    await settle()
    expect(granted).toEqual([`${NEW}:role-colossus`])
    expect(await listing(NEW)).toMatchObject({ invite: null })
    expect((await inbox(NEW)).map(item => item.kind)).toEqual(['place'])
  })

  it('follows an invite link too, and a seat its GM gave them', async () => {
    await follow(NEW)
    await settle()
    expect(made).toHaveLength(1)
    await addPerson('3001', 'Third')
    await api('PUT', '/campaigns/colossus/members/3001', await as(GM), { role: 'player' })
    await settle()
    expect(made).toHaveLength(2)
  })

  it('is not for somebody in the server already, who gets the role at once', async () => {
    await letIn(ADA)
    expect(made).toEqual([])
    expect(granted).toEqual([`${ADA}:role-colossus`])
    expect(await listing(ADA)).toMatchObject({ mine: 'in', invite: null })
  })

  it('waits for somebody without Discord until they add one', async () => {
    await letIn(BEA)
    expect(await listing(BEA)).toMatchObject({ mine: 'in', invite: null })
    expect(made).toEqual([])
    await db(env)
      .update(schema.users)
      .set({ discordId: '3001' as never })
      .where(eq(schema.users.id, BEA))
    await inviteEverywhere(bindings(), BEA)
    await settle()
    expect(await listing(BEA)).toMatchObject({ invite: 'https://discord.gg/inv1' })
  })

  it('goes to everybody in its campaigns once the circle has a server', async () => {
    await env.DB.prepare('DELETE FROM circle_settings').run()
    await env.DB.prepare('DELETE FROM settings').run()
    await resetSettings()
    await letIn(NEW)
    expect(made).toEqual([])
    await connect()
    await inviteEverybody(bindings(), FIRST_CIRCLE_ID)
    await settle()
    expect(await listing(NEW)).toMatchObject({ invite: 'https://discord.gg/inv1' })
  })

  it('stops working when they leave without having used it', async () => {
    await letIn(NEW)
    await press(NEW, 'out')
    await settle()
    expect(revoked).toEqual(['inv1'])
    expect(await listing(NEW)).toMatchObject({ mine: null, invite: null })
    expect(await inbox(NEW)).toEqual([])
  })

  it('never holds a seat back: one Discord won’t let Kith.town make is told to the GM', async () => {
    await setSetting(env, SETTING_KEYS.adminUserId, GM, FIRST_CIRCLE_ID)
    inviteRefusal = true
    await letIn(NEW)
    expect(await listing(NEW)).toMatchObject({ mine: 'in', invite: null })
    expect(sent.some(message => message.body.content.includes('couldn’t invite'))).toBe(true)
    // Made on the campaign's page once it may.
    inviteRefusal = false
    expect(await listing(NEW)).toMatchObject({ invite: 'https://discord.gg/inv1' })
  })

  it('is to the server of the campaign’s own circle', async () => {
    await env.DB.prepare(
      "INSERT OR IGNORE INTO circles (id, name, slug, owner_user_id) VALUES ('second', 'Second', 'second', ?)"
    )
      .bind(GM)
      .run()
    await setSetting(env, SETTING_KEYS.guildId, 'g2', 'second')
    await setSetting(env, SETTING_KEYS.schedulingChannelId, 'sched-2', 'second')
    await set({ circleId: 'second' })
    outside = new Set([`g2:${ADA}`])
    await letIn(ADA)
    expect(made).toEqual(['sched-2'])
    expect(await inbox(ADA)).toContainEqual(
      expect.objectContaining({ kind: 'server-invite', circle: 'Second' })
    )
  })
})

it('answers for nobody whose campaign has ended', async () => {
  await press(NEW, 'seat')
  const { id } = await askOf(NEW)
  await transition(env, 'colossus', 'RUNNING', GM)
  await transition(env, 'colossus', 'CONCLUDED', GM)
  expect(await inbox(GM)).toEqual([])
  expect(await answerAsk(bindings(), id, 'let-in', GM)).toMatchObject({ outcome: 'refused' })
})

describe('where asking meets the rest', () => {
  it('lets whoever was waitlisted or Interested when it started ask, or drop off', async () => {
    await set({ capacity: 1 })
    await joinForming(env, 'colossus', ADA)
    await joinForming(env, 'colossus', NEW)
    await interested(BEA)
    await transition(env, 'colossus', 'RUNNING', GM)
    // Full, so there is nothing to sign up to, whatever the switch says.
    expect(await listing(NEW)).toMatchObject({ mine: null, open: false })
    expect(await (await press(BEA, 'out')).json()).toMatchObject({ outcome: 'withdrawn' })
    await set({ capacity: 3 })
    expect(await listing(NEW)).toMatchObject({ mine: null, open: true })
    expect(await (await press(NEW, 'seat')).json()).toMatchObject({ outcome: 'asked' })
    await answer(GM, (await askOf(NEW)).id, 'let-in')
    expect(await listing(NEW)).toMatchObject({ mine: 'in', taken: 2 })
  })

  it('lets the circle’s admin answer, who is told of it too', async () => {
    await setSetting(env, SETTING_KEYS.adminUserId, ADA, FIRST_CIRCLE_ID)
    await press(NEW, 'seat')
    expect(await inbox(ADA)).toMatchObject([{ kind: 'ask', person: { id: NEW } }])
    expect((await answer(ADA, (await askOf(NEW)).id, 'let-in')).status).toBe(200)
  })

  it('tells somebody it is not this time, until they say Got it', async () => {
    await connect()
    await db(env).update(schema.users).set({ botDms: 1 }).where(eq(schema.users.id, NEW))
    await press(NEW, 'seat')
    const { id } = await askOf(NEW)
    await answer(GM, id, 'decline')
    await settle()
    expect(await inbox(NEW)).toMatchObject([{ kind: 'place', place: 'declined' }])
    expect(sent.find(message => message.to === `dm-${NEW}`)?.body.content).toContain(
      'can’t take you right now'
    )
    expect((await api('POST', `/asks/${id}/seen`, await as(NEW), {})).status).toBe(200)
    expect(await inbox(NEW)).toEqual([])
    expect(await listing(NEW)).toMatchObject({ mine: 'declined' })
  })

  it('gives an ask back though the campaign is out of their sight since', async () => {
    await press(NEW, 'seat')
    await set({ visibility: 'members' })
    expect(await (await press(NEW, 'out')).json()).toMatchObject({ outcome: 'withdrawn' })
    expect(await inbox(GM)).toEqual([])
    expect((await press(NEW, 'out')).status).toBe(404)
  })

  it('makes the invite once it may, over an old answer at the server’s door', async () => {
    await connect()
    inviteRefusal = true
    await db(env)
      .insert(schema.serverRequests)
      .values({ userId: NEW, circleId: FIRST_CIRCLE_ID, state: 'pending' })
    await letIn(NEW)
    expect(await listing(NEW)).toMatchObject({ invite: null })
    inviteRefusal = false
    expect((await listing(NEW)).invite).toMatch(/^https:/)
  })

  it('takes a deleted invite channel as a no, not a failure to try again', async () => {
    await connect()
    channelGone = true
    await letIn(NEW)
    const job = await db(env)
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.kind, 'server-request.invite'))
      .get()
    expect(job).toMatchObject({ state: 'done' })
    expect(await db(env).select().from(schema.serverRequests).all()).toMatchObject([
      { userId: NEW, state: 'approved', inviteCode: null }
    ])
  })

  it('keeps the news for somebody a game site finds in it already', async () => {
    await letIn(NEW)
    await joinAsPlayer(env, { campaignId: 'colossus', state: 'FORMING' }, NEW)
    expect(await inbox(NEW)).toMatchObject([{ kind: 'place', place: 'in' }])
  })

  it('is not one of their campaigns while they only ask', async () => {
    await press(NEW, 'seat')
    const games = await gamesFor(env, { userId: NEW } as Parameters<typeof gamesFor>[1])
    expect(games).toMatchObject([{ slug: 'colossus', mine: false }])
  })

  it('says nothing of a waitlist they have left', async () => {
    await set({ capacity: 1 })
    await joinForming(env, 'colossus', ADA)
    await letIn(NEW)
    expect(await inbox(NEW)).toMatchObject([{ kind: 'place', place: 'waitlisted' }])
    await press(NEW, 'out')
    await settle()
    expect(await inbox(NEW)).toEqual([])
  })

  it('ends the queue as it starts, with the invite of whoever was in it', async () => {
    await connect()
    await set({ capacity: 1 })
    await joinForming(env, 'colossus', ADA)
    await letIn(NEW)
    expect(await inbox(NEW)).toHaveLength(2)
    await transition(env, 'colossus', 'RUNNING', GM)
    await settle()
    expect(await inbox(NEW)).toMatchObject([{ kind: 'place', place: 'left-out' }])
    expect(revoked).toHaveLength(1)
    expect(await isMemberOf(env, 'campaign', 'colossus', NEW)).toBe(false)
  })

  it('answers an ask whose seat was written before the answer was', async () => {
    await press(NEW, 'seat')
    await takeSeat(env, { campaignId: 'colossus', state: 'FORMING' }, NEW)
    expect((await askOf(NEW)).state).toBe('pending')
    await settle()
    expect(await inbox(GM)).toEqual([])
    expect(await inbox(NEW)).toMatchObject([{ kind: 'place', place: 'in' }])
  })

  it('answers the ask of somebody found to be in it, once their Discord is theirs', async () => {
    await addMember('colossus', NEW)
    await db(env)
      .insert(schema.joinRequests)
      .values({ id: 'ask-merged', campaignId: 'colossus', userId: NEW })
    await inviteEverywhere(env, NEW)
    await settle()
    expect((await askOf(NEW)).state).toBe('approved')
  })

  it('draws nothing from the words of an ask in the GM’s DM', () => {
    expect(quoted('  - a \\[b](c)')).toEqual(['>   \\- a \\\\\\[b\\](c)'])
    expect(quoted('# Hi\n[Approve](https://evil.example) <@1> *you*')).toEqual([
      '> \\# Hi',
      '> \\[Approve\\](https://evil.example) \\<@1> \\*you\\*'
    ])
  })

  it('is told to the GM again when it comes back with a message, and once', async () => {
    await press(NEW, 'seat')
    const bare = (await askOf(NEW)).id
    await press(NEW, 'out')
    await press(NEW, 'seat', 'Only Thursdays.')
    const said = (await askOf(NEW)).id
    expect(said).not.toBe(bare)
    await press(NEW, 'out')
    await press(NEW, 'seat', 'Or Fridays.')
    expect((await askOf(NEW)).id).toBe(said)
  })

  it('sends its GM one DM a day for somebody who keeps taking it back', async () => {
    await connect()
    for (let time = 0; time < 3; time++) {
      await press(NEW, 'seat')
      await settle()
      await press(NEW, 'out')
    }
    await press(NEW, 'seat')
    await settle()
    expect(sent.filter(message => message.to === `dm-${GM}`)).toHaveLength(1)
    expect(await inbox(GM)).toMatchObject([{ kind: 'ask', person: { id: NEW } }])
  })

  it('tells both again when somebody let in leaves, and asks again the same day', async () => {
    await connect()
    await db(env).update(schema.users).set({ botDms: 1 }).where(eq(schema.users.id, NEW))
    for (let time = 0; time < 2; time++) {
      await press(NEW, 'seat')
      await settle()
      await letIn(NEW)
      await press(NEW, 'out')
      await settle()
    }
    const told = (who: string, words: string) =>
      sent.filter(message => message.to === `dm-${who}` && message.body.content.includes(words))
    expect(told(GM, 'asks to join')).toHaveLength(2)
    expect(told(NEW, 'You’re in')).toHaveLength(2)
  })

  it('has a seat for whoever moved up just before it started, and never says otherwise', async () => {
    await set({ capacity: 1 })
    await joinForming(env, 'colossus', ADA)
    await letIn(NEW)
    await press(ADA, 'out')
    await transition(env, 'colossus', 'RUNNING', GM)
    expect(await inbox(NEW)).toEqual([])
    await settle()
    expect(await inbox(NEW)).toMatchObject([{ kind: 'place', place: 'in' }])
  })

  it('tells whoever an invite had queued a moment before it started', async () => {
    await set({ capacity: 1 })
    await joinForming(env, 'colossus', ADA)
    await follow(NEW)
    await transition(env, 'colossus', 'RUNNING', GM)
    await settle()
    expect(await inbox(NEW)).toMatchObject([{ kind: 'place', place: 'left-out' }])
    await settle()
    expect(await inbox(NEW)).toHaveLength(1)
  })
})
