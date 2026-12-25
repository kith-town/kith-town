import { deleteUserData } from '../src/privacy/delete.ts'
import { env } from 'cloudflare:test'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { resetSettings } from './reset-settings.ts'
import { makeGm } from './gm.ts'
import { api, as, testEnv } from './helpers.ts'
import { addCampaign, addPerson, bothIds } from './rows.ts'

/**
 * `/api/v1`, the cookie door. What matters: it answers anybody signed in, for
 * themselves only; a circle that isn't yours is the same as no circle; and
 * every refusal has the one shape.
 */
const app = createApp()
let roles: Record<string, string[]> = {}

const get = (path: string, cookie?: string) => api('GET', path, cookie)

function put(path: string, body: unknown, cookie?: string, headers: Record<string, string> = {}) {
  return app.fetch(
    new Request(`https://kith.test/api/v1${path}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body)
    }),
    testEnv()
  )
}

async function wipe() {
  for (const table of [
    'poll_responses',
    'poll_dates',
    'date_polls',
    'attendance',
    'sessions',
    'signups',
    'game_days',
    'campaign_members',
    'campaigns',
    'games',
    'sign_in_sessions',
    'sign_in_accounts',
    'users'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await env.DB.prepare('DELETE FROM circle_settings').run()
  await env.DB.prepare('DELETE FROM circle_organisers').run()
  await env.DB.prepare(`DELETE FROM circles WHERE id <> '${FIRST_CIRCLE_ID}'`).run()
  await resetSettings()
}

beforeEach(async () => {
  roles = {}
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const member = url.match(/\/members\/(\d+)/)
    if (member) return Response.json({ roles: roles[member[1]!] ?? [] })
    return new Response('unexpected', { status: 500 })
  }) as typeof fetch

  await wipe()
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await db(env)
    .insert(schema.users)
    .values([
      { ...bothIds('1001'), username: 'ada', globalName: 'Ada', feedToken: 't-1001' },
      { ...bothIds('1002'), username: 'grace', globalName: 'Grace', feedToken: 't-1002' }
    ])
  await db(env)
    .insert(schema.circles)
    .values([
      { id: 'second', name: 'Second', slug: 'second', ownerUserId: '1001' },
      { id: 'third', name: 'Third', slug: 'third' },
      { id: 'fourth', name: 'Fourth', slug: 'fourth' }
    ])
  await setSetting(env, SETTING_KEYS.timezone, 'America/New_York', 'second')
  await makeGm(env, '1002', 'third')
  await addCampaign('far', { name: 'Far', circleId: 'fourth' })
  await db(env)
    .insert(schema.campaignMembers)
    .values({ campaignId: 'far', userId: '1002', role: 'player' })
})

afterEach(async () => {
  await wipe()
})

describe('GET /api/v1/me', () => {
  it('refuses somebody not signed in, in the one error shape', async () => {
    const res = await get('/me')
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({
      error: { code: 'unauthenticated', message: expect.any(String) }
    })
  })

  it('refuses a cookie whose person Kith no longer has', async () => {
    const res = await get('/me', await as('9999'))
    expect(res.status).toBe(401)
  })

  it('answers a player who runs nothing, past the organiser gate', async () => {
    const res = await get('/me', await as('1002'))
    expect(res.status).toBe(200)
    const me = (await res.json()) as {
      user: { id: string; name: string }
      circles: { id: string; role: string }[]
    }
    expect(me.user).toMatchObject({ id: '1002', name: 'Grace' })
    expect(me.circles.map(c => [c.id, c.role])).toEqual([
      ['fourth', 'member'],
      [FIRST_CIRCLE_ID, 'member'],
      ['third', 'owner']
    ])
  })

  it("names each circle's role and clock, and leaves out circles with no tie", async () => {
    await makeGm(env, '1001')
    const me = (await (await get('/me', await as('1001'))).json()) as {
      circles: { id: string; role: string; timezone: string }[]
    }
    expect(me.circles).toEqual([
      {
        id: FIRST_CIRCLE_ID,
        name: expect.any(String),
        slug: expect.any(String),
        timezone: 'Europe/London',
        timezoneSet: false,
        role: 'owner',
        staging: false,
        connected: true
      },
      {
        id: 'second',
        name: 'Second',
        slug: 'second',
        timezone: 'America/New_York',
        timezoneSet: true,
        role: 'owner',
        staging: false,
        connected: false
      }
    ])
  })

  it('asks Discord nothing to answer who runs what', async () => {
    globalThis.fetch = (async () => new Response('down', { status: 500 })) as typeof fetch
    const res = await get('/me', await as('1002'))
    expect(res.status).toBe(200)
    const me = (await res.json()) as { circles: { id: string; role: string }[] }
    expect(me.circles.find(c => c.id === FIRST_CIRCLE_ID)?.role).toBe('member')
  })
})

describe('GET /api/v1/circles/{id}', () => {
  it('answers one of yours', async () => {
    const res = await get('/circles/second', await as('1001'))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ id: 'second', role: 'owner' })
  })

  it("answers somebody else's circle as it answers no circle", async () => {
    for (const id of ['third', 'nowhere']) {
      const res = await get(`/circles/${id}`, await as('1001'))
      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({
        error: { code: 'not_found', message: 'This circle is gone.' }
      })
    }
  })

  it('refuses somebody not signed in', async () => {
    expect((await get('/circles/second')).status).toBe(401)
  })
})

describe('GET /api/v1/openapi.json', () => {
  it('describes every route, from their schemas', async () => {
    const res = await get('/openapi.json')
    expect(res.status).toBe(200)
    const doc = (await res.json()) as {
      openapi: string
      paths: Record<string, unknown>
      components: { schemas: Record<string, unknown> }
    }
    expect(doc.openapi).toBe('3.1.0')
    expect(Object.keys(doc.paths).sort()).toEqual([
      '/agenda',
      '/agenda/past',
      '/asks/{id}',
      '/asks/{id}/seen',
      '/campaigns',
      '/campaigns/{id}',
      '/campaigns/{id}/availability',
      '/campaigns/{id}/back-on',
      '/campaigns/{id}/circle',
      '/campaigns/{id}/conduct',
      '/campaigns/{id}/invite',
      '/campaigns/{id}/leave',
      '/campaigns/{id}/media',
      '/campaigns/{id}/members',
      '/campaigns/{id}/members/{userId}',
      '/campaigns/{id}/no-date',
      '/campaigns/{id}/places',
      '/campaigns/{id}/plan',
      '/campaigns/{id}/poll',
      '/campaigns/{id}/record',
      '/campaigns/{id}/roster',
      '/campaigns/{id}/seat',
      '/campaigns/{id}/sessions',
      '/campaigns/{id}/signup',
      '/campaigns/{id}/site-gone',
      '/campaigns/{id}/sites',
      '/campaigns/{id}/skip',
      '/campaigns/{id}/surveys',
      '/campaigns/{id}/table',
      '/campaigns/{id}/transition',
      '/campaigns/{id}/words',
      '/circle-pages/{slug}',
      '/circles',
      '/circles/{id}',
      '/circles/{id}/campaigns',
      '/circles/{id}/changes',
      '/circles/{id}/connect',
      '/circles/{id}/organisers',
      '/circles/{id}/organisers/{userId}',
      '/circles/{id}/people',
      '/circles/{id}/server',
      '/circles/{id}/server/people',
      '/circles/{id}/settings',
      '/circles/{id}/settings/{key}',
      '/circles/{id}/staging',
      '/copy',
      '/directory/campaigns',
      '/directory/campaigns/{slug}',
      '/feedback',
      '/forget-characters',
      '/games',
      '/homes',
      '/homes/{slug}',
      '/homes/{slug}/character',
      '/homes/{slug}/conduct',
      '/homes/{slug}/lines',
      '/homes/{slug}/lines/{id}',
      '/homes/{slug}/stop',
      '/homes/{slug}/stop/lift',
      '/homes/{slug}/suggestions',
      '/homes/{slug}/wiki',
      '/homes/{slug}/wiki-pictures',
      '/homes/{slug}/wiki/{page}',
      '/homes/{slug}/wiki/{page}/hidden',
      '/homes/{slug}/wiki/{page}/history',
      '/homes/{slug}/wiki/{page}/history/{edit}',
      '/invites/{code}',
      '/listings',
      '/listings/{kind}/{id}',
      '/me',
      '/me/agenda',
      '/me/availability',
      '/me/conduct',
      '/me/data',
      '/me/dms',
      '/me/email-reminders',
      '/me/inbox',
      '/me/people',
      '/me/survey-templates',
      '/me/survey-templates/{id}',
      '/me/tables',
      '/me/timezone',
      '/me/timezone/seen',
      '/polls/{id}',
      '/polls/{id}/response',
      '/polls/{id}/settle',
      '/session',
      '/sessions/{id}',
      '/sessions/{id}/came',
      '/sessions/{id}/cancel',
      '/sessions/{id}/change',
      '/sessions/{id}/days',
      '/sessions/{id}/gm-call',
      '/sessions/{id}/lock',
      '/sessions/{id}/news-read',
      '/sessions/{id}/no-recap',
      '/sessions/{id}/note',
      '/sessions/{id}/plan',
      '/sessions/{id}/play',
      '/sessions/{id}/poll',
      '/sessions/{id}/recap',
      '/sessions/{id}/recap/{logId}',
      '/sessions/{id}/restore',
      '/sessions/{id}/rsvp',
      '/sessions/{id}/title',
      '/sessions/{id}/unlock',
      '/site-campaigns',
      '/site-campaigns/{id}',
      '/site-campaigns/{id}/changes',
      '/suggestions/{id}',
      '/surveys/{id}',
      '/surveys/{id}/answers',
      '/surveys/{id}/close',
      '/tables/{kind}/{id}',
      '/tables/{kind}/{id}/links',
      '/tables/{kind}/{id}/links/{linkId}',
      '/tables/{kind}/{id}/listing',
      '/tables/{kind}/{id}/pages/{slug}'
    ])
    expect(Object.keys(doc.components.schemas)).toEqual(
      expect.arrayContaining(['Me', 'Circle', 'Person', 'Error'])
    )
  })
})

describe('anything else under /api/v1', () => {
  it("answers a JSON 404, not the site's page, signed in or not", async () => {
    for (const cookie of [undefined, await as('1002')]) {
      for (const path of ['/nope', '/nope/deeper', '']) {
        const res = await get(path, cookie)
        expect(res.status).toBe(404)
        expect(await res.json()).toEqual({
          error: { code: 'not_found', message: 'No such route.' }
        })
      }
    }
  })

  it('answers a wrong method on a real route the same way', async () => {
    for (const method of ['POST', 'PATCH', 'DELETE', 'OPTIONS']) {
      const res = await app.fetch(new Request('https://kith.test/api/v1/me', { method }), testEnv())
      expect(res.status).toBe(404)
    }
    expect(
      (
        await app.fetch(
          new Request('https://kith.test/api/v1/sessions/x/rsvp', { method: 'POST' }),
          testEnv()
        )
      ).status
    ).toBe(404)
  })

  it('answers a failure inside Kith in the one shape', async () => {
    const cookie = await as('1002')
    await env.DB.prepare('ALTER TABLE circles RENAME TO circles_away').run()
    try {
      const res = await get('/me', cookie)
      expect(res.status).toBe(500)
      expect(await res.json()).toEqual({ error: { code: 'internal', message: expect.any(String) } })
    } finally {
      await env.DB.prepare('ALTER TABLE circles_away RENAME TO circles').run()
    }
  })
})

describe('a cookie whose person is gone', () => {
  it('is refused by /circles/{id} as /me refuses it', async () => {
    const cookie = await as('1002')
    await env.DB.prepare("DELETE FROM circle_organisers WHERE user_id = '1002'").run()
    // Deleting your data takes your sign-in with it.
    await deleteUserData(env, '1002')
    expect((await get('/me', cookie)).status).toBe(401)
    expect((await get(`/circles/${FIRST_CIRCLE_ID}`, cookie)).status).toBe(401)
  })
})

describe('campaigns and sessions', () => {
  const later = Math.floor(Date.now() / 1000) + 7 * 86_400
  const earlier = Math.floor(Date.now() / 1000) - 7 * 86_400

  beforeEach(async () => {
    await addPerson('1003', 'Rowan')
    await db(env)
      .insert(schema.campaigns)
      .values([
        {
          id: 'umbra',
          name: 'Umbra',
          kind: 'run',
          state: 'RUNNING',
          visibility: 'public',
          circleId: FIRST_CIRCLE_ID
        },
        {
          id: 'quiet',
          name: 'Quiet',
          kind: 'run',
          state: 'RUNNING',
          visibility: 'members',
          circleId: FIRST_CIRCLE_ID
        },
        {
          id: 'trial',
          name: 'Trial',
          kind: 'run',
          state: 'RUNNING',
          visibility: 'public',
          staging: 1,
          circleId: FIRST_CIRCLE_ID
        }
      ])
    await db(env)
      .insert(schema.campaignMembers)
      .values([
        { campaignId: 'umbra', userId: '1001', role: 'gm', characterName: null },
        { campaignId: 'umbra', userId: '1003', role: 'player', characterName: 'Wren' },
        { campaignId: 'quiet', userId: '1003', role: 'player' },
        { campaignId: 'trial', userId: '1003', role: 'player' }
      ])
    await db(env)
      .insert(schema.sessions)
      .values([
        {
          id: 'u-next',
          kind: 'campaign_session',
          campaignId: 'umbra',
          startsAt: later,
          endsAt: later + 3600
        },
        {
          id: 'u-past',
          kind: 'campaign_session',
          campaignId: 'umbra',
          number: 1,
          title: 'The fog',
          state: 'PLAYED',
          startsAt: earlier,
          endsAt: earlier + 3600
        },
        {
          id: 'q-next',
          kind: 'campaign_session',
          campaignId: 'quiet',
          startsAt: later,
          endsAt: later + 3600
        },
        {
          id: 't-next',
          kind: 'campaign_session',
          campaignId: 'trial',
          startsAt: later,
          endsAt: later + 3600
        }
      ])
    await db(env)
      .insert(schema.attendance)
      .values([
        { sessionId: 'u-next', userId: '1003', intent: 'out' },
        { sessionId: 'u-next', userId: '1001', intent: 'in' }
      ])
  })

  it('lists only your own campaigns, with your seat', async () => {
    const res = await get('/campaigns', await as('1003'))
    const { campaigns } = (await res.json()) as {
      campaigns: { id: string; role: string; circleId: string }[]
    }
    expect(campaigns.map(c => [c.id, c.role, c.circleId]).sort()).toEqual([
      ['quiet', 'player', FIRST_CIRCLE_ID],
      ['umbra', 'player', FIRST_CIRCLE_ID]
    ])
    expect((await get('/campaigns')).status).toBe(401)
  })

  it('answers your agenda with your own answer on each', async () => {
    const res = await get('/me/agenda', await as('1003'))
    expect(res.status).toBe(200)
    const agenda = (await res.json()) as {
      rows: { sessionId: string; myIntent: string | null; mine: boolean }[]
    }
    expect(agenda.rows.map(r => [r.sessionId, r.myIntent, r.mine]).sort()).toEqual([
      ['q-next', null, true],
      ['u-next', 'out', true]
    ])
  })

  it('shows a public campaign to anybody, and a members-only one only to its campaign', async () => {
    expect((await get('/campaigns/umbra')).status).toBe(200)
    expect((await get('/campaigns/quiet')).status).toBe(404)
    expect((await get('/campaigns/quiet', await as('1002'))).status).toBe(404)
    const quiet = (await (await get('/campaigns/quiet', await as('1003'))).json()) as {
      id: string
      member: boolean
      listing: { name: string }
    }
    expect(quiet).toMatchObject({ id: 'quiet', member: true, listing: { name: 'Quiet' } })
  })

  it('keeps a test game to whoever runs its circle', async () => {
    expect((await get('/campaigns/trial', await as('1003'))).status).toBe(404)
    await makeGm(env, '1002')
    expect((await get('/campaigns/trial', await as('1002'))).status).toBe(200)
  })

  it("answers no campaign for a board game's slug", async () => {
    expect((await get('/campaigns/nowhere', await as('1003'))).status).toBe(404)
  })

  it("shows the roster's people to the campaign and only its characters to everybody else", async () => {
    const outside = (await (await get('/campaigns/umbra/roster')).json()) as {
      roster: { person: unknown; character: string | null; role: string }[]
    }
    const player = outside.roster.find(s => s.role === 'player')
    expect(player).toMatchObject({ person: null, character: 'Wren' })

    const inside = (await (await get('/campaigns/umbra/roster', await as('1003'))).json()) as {
      roster: { person: { id: string } | null; mine: boolean }[]
    }
    expect(inside.roster.find(s => s.mine)?.person?.id).toBe('1003')
  })

  it('answers a campaign and its sessions together, with the one being played apart', async () => {
    const now = Math.floor(Date.now() / 1000)
    const begun = (id: string, state: 'SCHEDULED' | 'CANCELLED') => ({
      id,
      kind: 'campaign_session' as const,
      campaignId: 'umbra',
      state,
      startsAt: now - 600,
      endsAt: now + 3600
    })
    const read = async (path: string) =>
      (await (await get(path, await as('1003'))).json()) as Record<string, unknown>
    await db(env).insert(schema.sessions).values(begun('u-off', 'CANCELLED'))
    expect(await read('/campaigns/umbra/sessions')).toMatchObject({ underway: null })
    await db(env).insert(schema.sessions).values(begun('u-now', 'SCHEDULED'))

    const table = (await read('/campaigns/umbra/table')) as {
      campaign: unknown
      sessions: { upcoming: { sessionId: string }[]; underway: unknown }
    }
    expect(table.campaign).toEqual(await read('/campaigns/umbra'))
    expect(table.sessions).toEqual(await read('/campaigns/umbra/sessions'))
    expect(table.sessions.upcoming.map(r => r.sessionId)).toEqual(['u-next'])
    // Being played: a late Out would put it on hold, so nobody is asked.
    expect(table.sessions.underway).toMatchObject({ sessionId: 'u-now', canAnswer: false })
    // On hold when its time came, so nobody is playing it.
    await db(env)
      .update(schema.sessions)
      .set({ state: 'JEOPARDY' })
      .where(eq(schema.sessions.id, 'u-now'))
    expect(await read('/campaigns/umbra/sessions')).toMatchObject({ underway: null })
    expect((await get('/campaigns/quiet/table')).status).toBe(404)
  })

  it('answers what is coming to anybody who can see it, and what was played only when signed in', async () => {
    const anon = (await (await get('/campaigns/umbra/sessions')).json()) as {
      upcoming: { sessionId: string }[]
      past: unknown[]
    }
    expect(anon.upcoming.map(r => r.sessionId)).toEqual(['u-next'])
    expect(anon.past).toEqual([])
    const signedIn = (await (await get('/campaigns/umbra/sessions', await as('1002'))).json()) as {
      past: { sessionId: string; title: string }[]
    }
    expect(signedIn.past).toEqual([
      {
        sessionId: 'u-past',
        number: 1,
        startsAt: earlier,
        title: 'The fog',
        recaps: [],
        mayRecap: false
      }
    ])
  })

  it("answers a session's attendance to its campaign and its organisers, and nobody else", async () => {
    const res = await get('/sessions/u-next', await as('1003'))
    expect(res.status).toBe(200)
    const session = (await res.json()) as {
      campaignId: string
      attendance: { person: { id: string }; intent: string }[]
    }
    expect(session.campaignId).toBe('umbra')
    expect(session.attendance.map(a => [a.person.id, a.intent]).sort()).toEqual([
      ['1001', 'in'],
      ['1003', 'out']
    ])

    expect((await get('/sessions/u-next', await as('1002'))).status).toBe(404)
    expect((await get('/sessions/u-next')).status).toBe(401)
    await makeGm(env, '1002')
    expect((await get('/sessions/u-next', await as('1002'))).status).toBe(200)
    expect((await get('/sessions/missing', await as('1002'))).status).toBe(404)
  })

  it("keeps a test campaign out of a player's list and agenda, and in its organiser's", async () => {
    const ids = async (path: string, key: 'campaigns' | 'rows', field: 'id' | 'sessionId') =>
      (
        (await (await get(path, await as('1003'))).json()) as Record<
          string,
          Record<string, string>[]
        >
      )[key]!.map(r => r[field])
    expect(await ids('/campaigns', 'campaigns', 'id')).not.toContain('trial')
    expect(await ids('/me/agenda', 'rows', 'sessionId')).not.toContain('t-next')

    await makeGm(env, '1003')
    expect(await ids('/campaigns', 'campaigns', 'id')).toContain('trial')
    expect(await ids('/me/agenda', 'rows', 'sessionId')).toContain('t-next')
  })

  it('never says who is holding a session up', async () => {
    const anon = (await (await get('/campaigns/umbra/sessions')).json()) as {
      upcoming: { quorum: Record<string, unknown> }[]
    }
    expect(anon.upcoming[0]!.quorum).not.toHaveProperty('vetoes')
  })

  it("keeps a session's answers from somebody only interested in its campaign", async () => {
    await db(env).insert(schema.signups).values({
      targetType: 'campaign_forming',
      targetId: 'umbra',
      userId: '1002',
      state: 'interested'
    })
    expect((await get('/sessions/u-next', await as('1002'))).status).toBe(404)
  })

  it('takes an answer from somebody in the campaign, through the same lock as the buttons', async () => {
    const res = await put(
      '/sessions/u-next/rsvp',
      { intent: 'in', note: '  running   late ' },
      await as('1003')
    )
    expect(res.status).toBe(200)
    const { intent, session } = (await res.json()) as {
      intent: string
      session: { attendance: { person: { id: string }; intent: string }[] }
    }
    expect(intent).toBe('in')
    expect(session.attendance.find(a => a.person.id === '1003')?.intent).toBe('in')
    const row = await env.DB.prepare(
      "SELECT note FROM attendance WHERE session_id = 'u-next' AND user_id = '1003'"
    ).first<{ note: string }>()
    expect(row?.note).toBe('running late')
  })

  it("refuses an answer from anybody else, and anything that isn't one", async () => {
    expect((await put('/sessions/u-next/rsvp', { intent: 'in' }, await as('1002'))).status).toBe(
      404
    )
    expect((await put('/sessions/nope/rsvp', { intent: 'in' }, await as('1003'))).status).toBe(404)
    expect((await put('/sessions/u-next/rsvp', { intent: 'in' })).status).toBe(401)
    const bad = await put('/sessions/u-next/rsvp', { intent: 'perhaps' }, await as('1003'))
    expect(bad.status).toBe(400)
    expect(((await bad.json()) as { error: { code: string } }).error.code).toBe('invalid')
    expect(
      (
        await put('/sessions/u-next/rsvp', 'intent=in', await as('1003'), {
          'content-type': 'application/x-www-form-urlencoded'
        })
      ).status
    ).toBe(415)
    expect(
      (
        await put('/sessions/u-next/rsvp', { intent: 'in' }, await as('1003'), {
          origin: 'https://evil.test'
        })
      ).status
    ).toBe(403)
    expect((await put('/sessions/u-past/rsvp', { intent: 'in' }, await as('1003'))).status).toBe(
      409
    )
  })

  it('answers nothing a hub type carries beyond the contract', async () => {
    const campaign = (await (await get('/campaigns/umbra', await as('1003'))).json()) as Record<
      string,
      unknown
    >
    expect(Object.keys(campaign).sort()).toEqual([
      'calendarUrl',
      'canEdit',
      'canName',
      'id',
      'links',
      'listing',
      'member',
      'pages'
    ])
  })
})

describe('polls', () => {
  const later = Math.floor(Date.now() / 1000) + 7 * 86_400

  beforeEach(async () => {
    await db(env)
      .insert(schema.games)
      .values([
        { id: 'arcs', name: 'Arcs', category: 'board', maxPlayers: 4, circleId: FIRST_CIRCLE_ID },
        { id: 'proto', name: 'Proto', category: 'board', staging: 1, circleId: FIRST_CIRCLE_ID }
      ])
    await addCampaign('umbra', { name: 'Umbra', visibility: 'public', circleId: FIRST_CIRCLE_ID })
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'umbra', userId: '1001', role: 'player' })
    await db(env)
      .insert(schema.datePolls)
      .values([
        { id: 'p-camp', campaignId: 'umbra', circleId: FIRST_CIRCLE_ID },
        { id: 'p-game', gameId: 'arcs', circleId: FIRST_CIRCLE_ID },
        { id: 'p-proto', gameId: 'proto', circleId: FIRST_CIRCLE_ID },
        { id: 'p-multi', gameDayKind: 'multi', circleId: FIRST_CIRCLE_ID },
        { id: 'p-orphan', circleId: FIRST_CIRCLE_ID },
        { id: 'p-away', gameId: 'arcs', circleId: 'fourth' }
      ])
    await db(env)
      .insert(schema.pollDates)
      .values([
        { id: 'pd1', pollId: 'p-camp', startsAt: later, endsAt: later + 3600 },
        { id: 'pd2', pollId: 'p-camp', startsAt: later + 86_400, endsAt: later + 90_000 },
        { id: 'pg1', pollId: 'p-game', startsAt: later, endsAt: later + 3600 }
      ])
    await db(env)
      .insert(schema.pollResponses)
      .values([
        { pollDateId: 'pd1', userId: '1001', available: 1 },
        { pollDateId: 'pg1', userId: '1002', available: 1 }
      ])
  })

  it("takes a player's dates all at once, and nobody else's", async () => {
    const res = await put(
      '/polls/p-camp/response',
      { dates: ['pd2', 'not-a-date'] },
      await as('1001')
    )
    expect(res.status).toBe(200)
    const poll = (await res.json()) as { dates: { id: string; mine: boolean | null }[] }
    expect(poll.dates.map(d => [d.id, d.mine])).toEqual([
      ['pd1', false],
      ['pd2', true]
    ])
    expect((await put('/polls/p-camp/response', { dates: [] }, await as('1002'))).status).toBe(404)
    // An organiser who isn't playing reads the campaign's poll but doesn't answer it.
    await makeGm(env, '1002')
    expect((await get('/polls/p-camp', await as('1002'))).status).toBe(200)
    expect((await put('/polls/p-camp/response', { dates: ['pd1'] }, await as('1002'))).status).toBe(
      404
    )
    await env.DB.prepare("UPDATE date_polls SET status = 'closed' WHERE id = 'p-camp'").run()
    expect((await put('/polls/p-camp/response', { dates: ['pd1'] }, await as('1001'))).status).toBe(
      409
    )
  })

  it("names who can make a campaign's dates only to its campaign, and counts them for anybody", async () => {
    const outside = (await (await get('/polls/p-camp', await as('1002'))).json()) as {
      dates: { id: string; available: number; people: unknown; mine: unknown }[]
    }
    expect(outside.dates.map(d => [d.id, d.available, d.people, d.mine])).toEqual([
      ['pd1', 1, null, null],
      ['pd2', 0, null, null]
    ])
    const inside = (await (await get('/polls/p-camp', await as('1001'))).json()) as {
      dates: { people: { id: string }[]; mine: boolean }[]
    }
    expect(inside.dates.map(d => [d.people.map(p => p.id), d.mine])).toEqual([
      [['1001'], true],
      [[], false]
    ])
  })
})
