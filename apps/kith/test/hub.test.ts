import { env } from 'cloudflare:test'
import { SITE_COPY } from '../src/site-copy.ts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { createApp } from '../src/http/app.ts'
import { canSee } from '../src/hub/visibility.ts'
import { listingFor, type Listing } from '../src/hub/listings.ts'
import { joinForming } from '../src/campaigns/forming-signup.ts'
import { rosterOf } from '../src/campaigns/roster.ts'
import { learnBots } from '../src/campaigns/ghosts.ts'
import { deleteUserData } from '../src/privacy/delete.ts'
import { putMember, removeMember } from '../src/campaigns/roster-write.ts'
import { setWords } from './words-fixture.ts'
import { plain } from '../src/hub/public-campaigns.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { resetSettings } from './reset-settings.ts'
import { makeGm } from './gm.ts'
import { as, call, testEnv } from './helpers.ts'
import { addPerson } from './rows.ts'

/**
 * The site's API. What matters: anybody can read what is public and nothing
 * else, a signed-in person acts only as themselves, and the writes go through
 * the same paths the Discord buttons do.
 */
const app = createApp()
const ORGANISER_ROLE = 'role-organiser'
const later = Math.floor(Date.now() / 1000) + 7 * 86_400

let roles: Record<string, string[]> = {}

beforeEach(async () => {
  roles = {}
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const member = url.match(/\/members\/(\d+)/)
    if (member) return Response.json({ roles: roles[member[1]!] ?? [] })
    return new Response('unexpected', { status: 500 })
  }) as typeof fetch

  for (const table of [
    'attendance',
    'signups',
    'join_requests',
    'campaign_members',
    'sessions',
    'game_days',
    'campaigns',
    'games',
    'audit_log',
    'sign_in_sessions',
    'sign_in_accounts',
    'users',
    'settings',
    'circle_settings'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)

  await addPerson('1001', 'Ada')
  await addPerson('1002', 'Grace')
  await addPerson('1003', 'Rowan')

  await db(env)
    .insert(schema.games)
    .values([
      { id: 'daggerheart', name: 'Daggerheart', maxPlayers: 5 },
      { id: 'arcs', name: 'Arcs', category: 'board', maxPlayers: 4 }
    ])
  await db(env)
    .insert(schema.campaigns)
    .values([
      {
        id: 'hollowmere',
        name: 'Hollowmere',
        kind: 'run',
        gameId: 'daggerheart',
        capacity: 1,
        visibility: 'public',
        tagline: 'Fog on the water.'
      },
      { id: 'secret', name: 'Secret campaign', kind: 'run', gameId: 'daggerheart' }
    ])
  await db(env)
    .insert(schema.gameDays)
    .values({
      id: 'arcs-afternoon',
      kind: 'single',
      gameId: 'arcs',
      title: 'Arcs afternoon',
      state: 'SEATING',
      startsAt: later,
      endsAt: later + 4 * 3600,
      capacity: 2,
      visibility: 'public'
    })
})

describe('the visibility rule', () => {
  it('is public for anybody, members for the campaign, organisers for organisers', () => {
    const anon = { userId: undefined, organiser: false }
    const ada = { userId: '1001', organiser: false }
    const boss = { userId: '1003', organiser: true }
    expect(canSee('public', anon, false)).toBe(true)
    expect(canSee('members', anon, true)).toBe(false)
    expect(canSee('members', ada, false)).toBe(false)
    expect(canSee('members', ada, true)).toBe(true)
    expect(canSee('organisers', ada, true)).toBe(false)
    expect(canSee('organisers', boss, false)).toBe(true)
  })
})

describe('reading the hub', () => {
  it('answers who you are, or that you are nobody yet', async () => {
    expect(await (await call('GET', '/api/v1/session')).json()).toEqual({ signedIn: false })

    await makeGm(env, '1003')
    const me = (await (await call('GET', '/api/v1/session', await as('1003'))).json()) as Record<
      string,
      unknown
    >
    expect(me).toMatchObject({
      signedIn: true,
      organiser: true,
      user: { id: '1003', name: 'Rowan' },
      runsTable: true,
      circlesRun: 1,
      // They run the circle and are in none of its campaigns.
      placed: false
    })

    // What the dashboard's menu is drawn from: somebody who runs nothing gets no table links.
    expect(await (await call('GET', '/api/v1/session', await as('1002'))).json()).toMatchObject({
      runsTable: false,
      circlesRun: 0
    })
    // A table's own GM runs a table, and no circle.
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'hollowmere', userId: '1001', role: 'gm' })
    expect(await (await call('GET', '/api/v1/session', await as('1001'))).json()).toMatchObject({
      runsTable: true,
      circlesRun: 0,
      placed: true
    })
  })

  it('lists public open campaigns to anybody and hides the rest', async () => {
    const { listings } = (await (await call('GET', '/api/v1/listings')).json()) as {
      listings: { id: string; kind: string }[]
    }
    expect(listings.map(l => l.id)).toEqual(['hollowmere'])
  })

  it('shows organisers everything', async () => {
    await makeGm(env, '1003')
    const { listings } = (await (
      await call('GET', '/api/v1/listings', await as('1003'))
    ).json()) as {
      listings: { id: string }[]
    }
    expect(listings.map(l => l.id)).toContain('secret')
  })

  it('answers a hidden splash page exactly like a missing one', async () => {
    const hidden = await call('GET', '/api/v1/listings/campaign/secret')
    const missing = await call('GET', '/api/v1/listings/campaign/nope')
    expect(hidden.status).toBe(404)
    expect(await hidden.text()).toBe(await missing.text())

    const open = (await (await call('GET', '/api/v1/listings/campaign/hollowmere')).json()) as {
      listing: Record<string, unknown>
    }
    expect(open.listing).toMatchObject({
      name: 'Hollowmere',
      tagline: 'Fog on the water.',
      capacity: 1,
      taken: 0,
      open: true
    })
  })

  it('serves the catalog to anybody', async () => {
    const { games } = (await (await call('GET', '/api/v1/games')).json()) as {
      games: { id: string; category: string }[]
    }
    expect(games).toMatchObject([
      { id: 'arcs', category: 'board' },
      { id: 'daggerheart', category: 'ttrpg' }
    ])
  })
})

describe('signing up from the site', () => {
  it('needs a signed-in person and a JSON body', async () => {
    expect(
      (await call('PUT', '/api/v1/campaigns/hollowmere/signup', undefined, { action: 'seat' }))
        .status
    ).toBe(401)
    const form = await app.fetch(
      new Request('https://kith.test/api/v1/campaigns/hollowmere/signup', {
        method: 'PUT',
        headers: { cookie: await as('1001'), 'content-type': 'application/x-www-form-urlencoded' },
        body: 'action=seat'
      }),
      testEnv()
    )
    expect(form.status).toBe(415)

    // A media type that merely mentions JSON is a simple request a page can send cross-origin.
    const sneaky = await app.fetch(
      new Request('https://kith.test/api/v1/campaigns/hollowmere/signup', {
        method: 'PUT',
        headers: { cookie: await as('1001'), 'content-type': 'text/plain; x=application/json' },
        body: JSON.stringify({ action: 'seat' })
      }),
      testEnv()
    )
    expect(sneaky.status).toBe(415)
  })

  it('refuses a write that says it came from somewhere else', async () => {
    for (const headers of [
      { origin: 'https://other.alxjrvs.com' },
      { 'sec-fetch-site': 'same-site' }
    ]) {
      const response = await app.fetch(
        new Request('https://kith.test/api/v1/campaigns/hollowmere/signup', {
          method: 'PUT',
          headers: { cookie: await as('1001'), 'content-type': 'application/json', ...headers },
          body: JSON.stringify({ action: 'seat' })
        }),
        testEnv()
      )
      expect(response.status).toBe(403)
    }
    expect(await db(env).select().from(schema.signups).all()).toEqual([])
  })

  it('asks for a seat, seats the first let in, queues the next, and moves the queue up', async () => {
    const path = '/api/v1/campaigns/hollowmere/signup'
    const asked = await call('PUT', path, await as('1001'), { action: 'seat' })
    expect(await asked.json()).toMatchObject({
      outcome: 'asked',
      listing: { taken: 0, mine: 'asked' }
    })
    expect(await db(env).select().from(schema.signups).all()).toEqual([])

    const mine = async (who: string) => {
      const res = await call('GET', '/api/v1/listings/campaign/hollowmere', await as(who))
      return ((await res.json()) as { listing: Listing }).listing
    }
    await joinForming(env, 'hollowmere', '1001')
    expect(await mine('1001')).toMatchObject({ taken: 1, mine: 'in' })
    await joinForming(env, 'hollowmere', '1002')
    expect(await mine('1002')).toMatchObject({ taken: 1, waitlist: 1, mine: 'waitlisted' })

    await call('PUT', path, await as('1001'), { action: 'out' })
    const rows = await db(env).select().from(schema.signups).all()
    expect(rows.find(s => s.userId === '1002')?.state).toBe('in')
    expect(rows.find(s => s.userId === '1001')?.state).toBe('out')
  })

  it('will not sign anybody up to a campaign they cannot see', async () => {
    const response = await call('PUT', '/api/v1/campaigns/secret/signup', await as('1001'), {
      action: 'seat'
    })
    expect(response.status).toBe(404)
    expect(await db(env).select().from(schema.signups).all()).toEqual([])
  })
})

describe('when a campaign says it meets', () => {
  it('goes by its next evening, not the one it counts from', async () => {
    const week = 7 * 86_400
    const next = Math.floor(Date.now() / 1000) + 86_400
    await db(env)
      .update(schema.campaigns)
      .set({ recurrenceAnchor: next - 30 * week, intervalWeeks: 1, timezone: 'UTC' })
    const res = await call('GET', '/api/v1/listings/campaign/hollowmere')
    const { listing } = (await res.json()) as { listing: { when: unknown } }
    expect(listing.when).toMatchObject({ startsAt: next, intervalWeeks: 1 })
  })
})

describe('saying in or out from the site', () => {
  beforeEach(async () => {
    await db(env)
      .update(schema.campaigns)
      .set({ state: 'RUNNING', recurrenceAnchor: later, intervalWeeks: 2 })
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'hollowmere', userId: '1001' })
    await db(env)
      .insert(schema.sessions)
      .values({
        id: 's1',
        kind: 'campaign_session',
        campaignId: 'hollowmere',
        startsAt: later,
        endsAt: later + 3600
      })
  })

  it('is for the people in that campaign', async () => {
    const stranger = await call('PUT', '/api/v1/sessions/s1/rsvp', await as('1002'), {
      intent: 'in'
    })
    // Somebody else's table is not found, as on every read.
    expect(stranger.status).toBe(404)
  })

  it('writes the answer and shows it on the agenda', async () => {
    const response = await call('PUT', '/api/v1/sessions/s1/rsvp', await as('1001'), {
      intent: 'maybe'
    })
    expect(response.status).toBe(200)

    const agenda = (await (
      await call('GET', '/api/v1/agenda?scope=mine', await as('1001'))
    ).json()) as {
      rows: { sessionId: string; mine: boolean; myIntent: string }[]
    }
    expect(agenda.rows).toMatchObject([{ sessionId: 's1', mine: true, myIntent: 'maybe' }])

    const theirs = (await (
      await call('GET', '/api/v1/agenda?scope=mine', await as('1002'))
    ).json()) as { rows: unknown[] }
    expect(theirs.rows).toEqual([])
  })
})

describe('who can’t make it, on the agenda', () => {
  it('is named to its GM, and only counted for anybody else', async () => {
    await db(env).update(schema.campaigns).set({ state: 'RUNNING' })
    const { campaignMembers, sessions } = schema
    await db(env)
      .insert(campaignMembers)
      .values([
        { campaignId: 'hollowmere', userId: '1001' },
        { campaignId: 'hollowmere', userId: '1002', role: 'gm' }
      ])
    await db(env)
      .insert(sessions)
      .values({
        id: 's1',
        kind: 'campaign_session',
        campaignId: 'hollowmere',
        startsAt: later,
        endsAt: later + 3600
      })
    for (const who of ['1001', '1002'])
      await call('PUT', '/api/v1/sessions/s1/rsvp', await as(who), { intent: 'out' })
    const rows = async (who: string) =>
      (
        (await (await call('GET', '/api/v1/agenda?scope=mine', await as(who))).json()) as {
          rows: { out?: string[]; tally: { out: number } }[]
        }
      ).rows
    // The others: what the GM said is theirs already.
    expect((await rows('1002'))[0]?.out).toHaveLength(1)
    const [seen] = await rows('1001')
    expect(seen?.out).toBeUndefined()
    expect(seen?.tally.out).toBe(2)
  })
})

describe('what your campaigns have played', () => {
  const DAY = 86_400
  const now = Math.floor(Date.now() / 1000)
  const read = async (who: string | null, from: number, to: number) =>
    call('GET', `/api/v1/agenda/past?from=${from}&to=${to}`, who ? await as(who) : undefined)

  beforeEach(async () => {
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'hollowmere', userId: '1001' })
    const at = (id: string, days: number, state: 'PLAYED' | 'CANCELLED' | 'SCHEDULED') => ({
      ...{ id, state, kind: 'campaign_session' as const, campaignId: 'hollowmere' },
      ...{ startsAt: now + days * DAY, endsAt: now + days * DAY + 3600 }
    })
    await db(env)
      .insert(schema.sessions)
      .values([
        at('long-ago', -60, 'PLAYED'),
        at('last-week', -7, 'PLAYED'),
        at('called-off', -5, 'CANCELLED'),
        at('ahead', 3, 'SCHEDULED')
      ])
  })

  it('is yours alone, says whether there was more before, and holds a concluded one', async () => {
    await db(env).update(schema.campaigns).set({ state: 'CONCLUDED' })
    const mine = await (await read('1001', now - 20 * DAY, now + 10 * DAY)).json()
    expect(mine).toMatchObject({ rows: [{ sessionId: 'last-week' }], earlier: true })
    const first = await (await read('1001', now - 70 * DAY, now - 50 * DAY)).json()
    expect(first).toMatchObject({ rows: [{ sessionId: 'long-ago' }], earlier: false })
    expect(await (await read('1002', now - 20 * DAY, now)).json()).toMatchObject({
      rows: [],
      earlier: false
    })
  })

  it('is asked a month at a time, by somebody signed in', async () => {
    expect((await read('1001', now - 40 * DAY, now)).status).toBe(400)
    expect((await read('1001', now, now - DAY)).status).toBe(400)
    expect((await read(null, now - DAY, now)).status).toBe(401)
  })
})

describe('organisers writing a listing', () => {
  it('is organisers only, sets who may see it, leaves its words to the Campaign Page tab, and is audited', async () => {
    const refused = await call(
      'PUT',
      '/api/v1/tables/campaign/hollowmere/listing',
      await as('1001'),
      { visibility: 'members' }
    )
    // Somebody else's table answers as though there were none.
    expect(refused.status).toBe(404)

    await makeGm(env, '1003')
    for (const words of [
      { pitch: 'A drowned town.' },
      { heroUrl: 'https://example.com/a.jpg' },
      { tagline: 'x' },
      { soundUrl: 'https://example.com/a.mp3' }
    ]) {
      expect(
        (await call('PUT', '/api/v1/tables/campaign/hollowmere/listing', await as('1003'), words))
          .status
      ).toBe(400)
    }

    const ok = await call('PUT', '/api/v1/tables/campaign/hollowmere/listing', await as('1003'), {
      visibility: 'members'
    })
    expect(ok.status).toBe(200)
    const row = await db(env).select().from(schema.campaigns).all()
    expect(row.find(c => c.id === 'hollowmere')).toMatchObject({ visibility: 'members' })
    const audit = await db(env).select().from(schema.auditLog).all()
    expect(audit.map(a => a.action)).toContain('campaign.listing')
  })

  it('edits the catalog entry', async () => {
    await makeGm(env, '1003')
    const ok = await call(
      'PATCH',
      `/api/v1/circles/${FIRST_CIRCLE_ID}/games/arcs/catalog`,
      await as('1003'),
      { summary: 'Space knives.', category: 'board' }
    )
    expect(ok.status).toBe(200)
    const bad = await call(
      'PATCH',
      `/api/v1/circles/${FIRST_CIRCLE_ID}/games/arcs/catalog`,
      await as('1003'),
      { category: 'card' }
    )
    expect(bad.status).toBe(400)
  })
})

describe("each game's home base", () => {
  async function runHollowmere() {
    await env.DB.prepare(`UPDATE campaigns SET state = 'RUNNING' WHERE id = 'hollowmere'`).run()
    await db(env)
      .insert(schema.campaignMembers)
      .values([
        { campaignId: 'hollowmere', userId: '1003', role: 'gm' },
        { campaignId: 'hollowmere', userId: '1001', role: 'player', characterName: 'Wren Ashdown' }
      ])
    await db(env)
      .insert(schema.sessions)
      .values({
        id: 's1',
        kind: 'campaign_session',
        campaignId: 'hollowmere',
        startsAt: later,
        endsAt: later + 3600
      })
  }

  type Home = {
    kind: string
    roster?: {
      person: { name: string } | null
      character: string | null
      sheetUrl?: string | null
      description?: string | null
      mine?: boolean
      role: string
      state: string
    }[]
    listing?: { tagline: string | null; pitch: string | null }
    links?: { label: string }[]
    pages?: { slug: string }[]
    upcoming: {
      sessionId?: string
      listing?: { id: string }
      seats?: { person: { name: string } | null }[]
    }[]
  }

  it('maps players to characters, GM first, and lists the next sessions', async () => {
    await runHollowmere()
    const res = await call('GET', '/api/v1/homes/hollowmere', await as('1001'))
    expect(res.status).toBe(200)
    const { home } = (await res.json()) as { home: Home }
    expect(home.kind).toBe('campaign')
    expect(home.roster).toEqual([
      {
        person: expect.objectContaining({ name: 'Rowan' }),
        character: null,
        sheetUrl: null,
        mine: false,
        role: 'gm',
        state: 'in'
      },
      {
        person: expect.objectContaining({ name: 'Ada' }),
        character: 'Wren Ashdown',
        sheetUrl: null,
        mine: true,
        role: 'player',
        state: 'in'
      }
    ])
    expect(home.upcoming.map(r => r.sessionId)).toEqual(['s1'])
  })

  it("takes a game's words, characters, sheets and pages from its words", async () => {
    await runHollowmere()
    await setWords({
      games: [
        {
          slug: 'hollowmere',
          data: {
            title: 'Hollowmere',
            tagline: 'From the CMS',
            system: 'Daggerheart',
            cover: { id: 'm', src: '/_emdash/api/media/file/01AB.01CD.png' },
            pitch: [{ _type: 'block', style: 'normal', children: [{ text: 'Fog on the moor.' }] }]
          }
        }
      ],
      characters: [
        {
          slug: 'c',
          data: {
            name: 'Vess',
            game: 'hollowmere',
            player: 'ada',
            sheet: 'https://sheets.example/vess'
          }
        }
      ],
      pages: [
        {
          slug: 'house-rules',
          data: {
            title: 'House rules',
            game: 'hollowmere',
            visibility: 'members',
            content: [{ _type: 'block', style: 'h2', children: [{ text: 'Dice' }] }]
          }
        }
      ],
      links: [
        {
          slug: 'l',
          data: {
            label: 'Foundry',
            url: 'https://vtt.example',
            game: 'hollowmere',
            kind: 'vtt',
            visibility: 'public'
          }
        }
      ]
    })
    try {
      const { home } = (await (
        await call('GET', '/api/v1/homes/hollowmere', await as('1001'))
      ).json()) as { home: Home }
      expect(home.listing?.tagline).toBe('From the CMS')
      expect(home.listing).toMatchObject({ system: 'Daggerheart', logoUrl: '/media/01AB.01CD.png' })
      expect(home.listing?.pitch).toBe('Fog on the moor.')
      // The slideshow's list carries the description too.
      const { games } = (await (await call('GET', '/api/v1/homes')).json()) as {
        games: { slug: string; pitch: string | null }[]
      }
      expect(games.find(g => g.slug === 'hollowmere')?.pitch).toBe('Fog on the moor.')
      expect(home.roster?.[1]).toMatchObject({
        character: 'Vess',
        sheetUrl: 'https://sheets.example/vess'
      })
      expect(home.links?.map(l => l.label)).toContain('Foundry')
      expect(home.pages?.map(p => p.slug)).toContain('house-rules')
      // Off the table: the members-only page is not listed.
      const outside = (await (await call('GET', '/api/v1/homes/hollowmere')).json()) as {
        home: Home
      }
      expect(outside.home.pages?.map(p => p.slug) ?? []).not.toContain('house-rules')
    } finally {
      await setWords(null)
    }
  })

  it("serves the site's own copy from its code, whatever the words campaign holds", async () => {
    await setWords({ sections: [{ slug: 'home', data: { title: 'An old EmDash heading' } }] })
    try {
      const { copy } = (await (await call('GET', '/api/v1/copy')).json()) as {
        copy: Record<string, unknown>
      }
      expect(copy).toEqual(SITE_COPY)
    } finally {
      await setWords(null)
    }
  })

  it('shows anyone off the campaign the characters but not the people', async () => {
    await runHollowmere()
    for (const cookie of [undefined, await as('1002')]) {
      const { home } = (await (await call('GET', '/api/v1/homes/hollowmere', cookie)).json()) as {
        home: Home
      }
      // The GM is public already, as the listing's lead; the players are not.
      expect(home.roster?.map(s => [s.person?.name ?? null, s.character])).toEqual([
        ['Rowan', null],
        [null, 'Wren Ashdown']
      ])
    }
  })

  it('answers a hidden game exactly like a missing one', async () => {
    const hidden = await call('GET', '/api/v1/homes/secret')
    const missing = await call('GET', '/api/v1/homes/nope')
    expect(hidden.status).toBe(404)
    expect(await hidden.json()).toEqual(await missing.json())
    // A TTRPG system is a label in a campaign, not a game with a home of its own.
    expect((await call('GET', '/api/v1/homes/daggerheart')).status).toBe(404)
  })

  it('lists every game the viewer may see on the hub, and nothing else', async () => {
    const anon = (await (await call('GET', '/api/v1/homes')).json()) as {
      games: { slug: string; kind: string }[]
    }
    expect(anon.games.map(g => [g.kind, g.slug])).toEqual([['campaign', 'hollowmere']])

    await makeGm(env, '1003')
    const boss = (await (await call('GET', '/api/v1/homes', await as('1003'))).json()) as {
      games: { slug: string }[]
    }
    expect(boss.games.map(g => g.slug)).toEqual(['hollowmere', 'secret'])
  })
})

describe('naming past sessions', () => {
  const earlier = Math.floor(Date.now() / 1000) - 14 * 86_400

  async function playedHollowmere() {
    await env.DB.prepare(`UPDATE campaigns SET state = 'RUNNING' WHERE id = 'hollowmere'`).run()
    await db(env)
      .insert(schema.campaignMembers)
      .values([
        { campaignId: 'hollowmere', userId: '1003', role: 'gm' },
        { campaignId: 'hollowmere', userId: '1001', role: 'player' }
      ])
    await db(env)
      .insert(schema.sessions)
      .values([
        {
          id: 'old',
          kind: 'campaign_session',
          campaignId: 'hollowmere',
          startsAt: earlier - 14 * 86_400,
          endsAt: earlier - 14 * 86_400 + 3600,
          state: 'PLAYED',
          title: 'He Who Is Transplanted'
        },
        {
          id: 'last',
          kind: 'campaign_session',
          campaignId: 'hollowmere',
          startsAt: earlier,
          endsAt: earlier + 3600,
          state: 'PLAYED'
        },
        {
          id: 'off',
          kind: 'campaign_session',
          campaignId: 'hollowmere',
          startsAt: earlier - 7 * 86_400,
          endsAt: earlier - 7 * 86_400 + 3600,
          state: 'CANCELLED'
        },
        {
          id: 'vetoed',
          kind: 'campaign_session',
          campaignId: 'hollowmere',
          startsAt: earlier - 3 * 86_400,
          endsAt: earlier - 3 * 86_400 + 3600,
          state: 'JEOPARDY'
        },
        {
          id: 'next',
          kind: 'campaign_session',
          campaignId: 'hollowmere',
          startsAt: later,
          endsAt: later + 3600
        }
      ])
  }

  type Past = { home: { past: { sessionId: string; title: string | null }[]; canName: boolean } }

  it('lists played sessions newest first with their names, and nothing signed out', async () => {
    await playedHollowmere()
    const member = (await (
      await call('GET', '/api/v1/homes/hollowmere', await as('1001'))
    ).json()) as Past
    expect(member.home.past).toEqual([
      expect.objectContaining({ sessionId: 'last', title: null }),
      expect.objectContaining({ sessionId: 'old', title: 'He Who Is Transplanted' })
    ])
    expect(member.home.canName).toBe(false)
    const gm = (await (
      await call('GET', '/api/v1/homes/hollowmere', await as('1003'))
    ).json()) as Past
    expect(gm.home.canName).toBe(true)
    const outside = (await (await call('GET', '/api/v1/homes/hollowmere')).json()) as Past
    expect(outside.home.past).toEqual([])
  })

  it("carries each session's recaps for those in the campaign, and none for anyone else", async () => {
    await playedHollowmere()
    await db(env)
      .insert(schema.sessionLogs)
      .values([
        { sessionId: 'last', author: '1003', body: 'The bridge held.', createdAt: earlier + 7200 },
        { sessionId: 'last', author: '1001', body: 'Barely.', createdAt: earlier + 7200 }
      ])
    type WithRecaps = {
      home: { past: { sessionId: string; recaps: { author: { id: string }; body: string }[] }[] }
    }
    const member = (await (
      await call('GET', '/api/v1/homes/hollowmere', await as('1001'))
    ).json()) as WithRecaps
    expect(member.home.past[0]?.recaps.map(r => [r.author.id, r.body])).toEqual([
      ['1003', 'The bridge held.'],
      ['1001', 'Barely.']
    ])
    expect(member.home.past[1]?.recaps).toEqual([])
    const stranger = (await (
      await call('GET', '/api/v1/homes/hollowmere', await as('1002'))
    ).json()) as WithRecaps
    for (const session of stranger.home.past) expect(session.recaps).toEqual([])
  })

  it('lets the GM name, rename and clear one, audited', async () => {
    await playedHollowmere()
    const gm = await as('1003')
    expect(
      (await call('PUT', '/api/v1/sessions/last/title', gm, { title: '  Where There’s   Smoke ' }))
        .status
    ).toBe(200)
    let row = await db(env)
      .select()
      .from(schema.sessions)
      .where(eq(schema.sessions.id, 'last'))
      .get()
    expect(row?.title).toBe('Where There’s Smoke')
    expect((await call('PUT', '/api/v1/sessions/last/title', gm, { title: '' })).status).toBe(200)
    row = await db(env).select().from(schema.sessions).where(eq(schema.sessions.id, 'last')).get()
    expect(row?.title).toBeNull()
    const audit = await db(env)
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, 'session.title'))
      .all()
    expect(audit.map(a => a.detail)).toEqual([
      { before: null, after: 'Where There’s Smoke' },
      { before: 'Where There’s Smoke', after: null }
    ])
  })

  it('lets an organiser off the campaign name one, and nobody else', async () => {
    await playedHollowmere()
    expect(
      (await call('PUT', '/api/v1/sessions/last/title', await as('1001'), { title: 'Mine now' }))
        .status
    ).toBe(403)
    expect(
      (await call('PUT', '/api/v1/sessions/last/title', undefined, { title: 'Anyone' })).status
    ).toBe(401)
    await makeGm(env, '1002')
    expect(
      (
        await call('PUT', '/api/v1/sessions/last/title', await as('1002'), {
          title: 'Dust in the Wind'
        })
      ).status
    ).toBe(200)
  })

  it('refuses a session not yet played, a cancelled one, and a name too long', async () => {
    await playedHollowmere()
    const gm = await as('1003')
    expect(
      (await call('PUT', '/api/v1/sessions/next/title', gm, { title: 'Too soon' })).status
    ).toBe(409)
    expect(
      (await call('PUT', '/api/v1/sessions/off/title', gm, { title: 'Never was' })).status
    ).toBe(409)
    expect(
      (await call('PUT', '/api/v1/sessions/vetoed/title', gm, { title: 'Never moved' })).status
    ).toBe(409)
    expect(
      (await call('PUT', '/api/v1/sessions/last/title', gm, { title: 'x'.repeat(201) })).status
    ).toBe(400)
    expect((await call('PUT', '/api/v1/sessions/last/title', gm, { title: 7 })).status).toBe(400)
    expect((await call('PUT', '/api/v1/sessions/nope/title', gm, { title: 'Who' })).status).toBe(
      404
    )
    // A body with no title is refused rather than read as "clear it".
    await call('PUT', '/api/v1/sessions/old/title', gm, { title: 'Kept' })
    expect((await call('PUT', '/api/v1/sessions/old/title', gm, { name: 'Oops' })).status).toBe(400)
    const row = await db(env)
      .select()
      .from(schema.sessions)
      .where(eq(schema.sessions.id, 'old'))
      .get()
    expect(row?.title).toBe('Kept')
  })
})

describe('a player writing their own character', () => {
  async function runHollowmere() {
    await env.DB.prepare(`UPDATE campaigns SET state = 'RUNNING' WHERE id = 'hollowmere'`).run()
    await db(env)
      .insert(schema.campaignMembers)
      .values([
        { campaignId: 'hollowmere', userId: '1003', role: 'gm' },
        { campaignId: 'hollowmere', userId: '1001', role: 'player', characterName: 'Wren Ashdown' }
      ])
  }
  type Seat = {
    person: { name: string } | null
    character: string | null
    sheetUrl: string | null
    mine: boolean
  }
  const roster = async (cookie?: string) =>
    (
      (await (await call('GET', '/api/v1/homes/hollowmere', cookie)).json()) as {
        home: { roster: Seat[] }
      }
    ).home.roster
  const put = (cookie: string | undefined, body: unknown) =>
    call('PUT', '/api/v1/homes/hollowmere/character', cookie, body)

  it('saves a name and a sheet, and nothing else about them, shown to everyone who sees the roster', async () => {
    await runHollowmere()
    const ada = await as('1001')
    const res = await put(ada, {
      name: '  Vess Moorlight ',
      sheetUrl: 'https://sheets.example/vess',
      description: 'A lamplighter.'
    })
    expect(res.status).toBe(200)
    const mine = (await roster(ada))[1]
    expect(mine).toMatchObject({
      character: 'Vess Moorlight',
      sheetUrl: 'https://sheets.example/vess',
      mine: true
    })
    // Sent by a page from before: the sheet is where a character is described.
    expect(mine).not.toHaveProperty('description')
    // Off the table: the character, not the person, and not theirs to edit.
    expect((await roster())[1]).toMatchObject({
      person: null,
      character: 'Vess Moorlight',
      mine: false
    })

    const audit = await db(env).select().from(schema.auditLog).all()
    expect(audit.find(a => a.action === 'member.character')).toMatchObject({
      actorUserId: '1001',
      targetId: 'hollowmere'
    })
  })

  it('wins over a character written in the words once the player has written theirs', async () => {
    await runHollowmere()
    await setWords({
      characters: [
        {
          slug: 'c',
          data: {
            name: 'From the CMS',
            game: 'hollowmere',
            player: 'ada',
            sheet: 'https://cms.example/sheet'
          }
        }
      ]
    })
    try {
      const ada = await as('1001')
      expect((await roster(ada))[1]).toMatchObject({
        character: 'From the CMS',
        sheetUrl: 'https://cms.example/sheet'
      })
      // The sheet is optional, and an empty one clears the CMS's link too.
      expect((await put(ada, { name: 'Vess', sheetUrl: '' })).status).toBe(200)
      expect((await roster(ada))[1]).toMatchObject({
        character: 'Vess',
        sheetUrl: null
      })
    } finally {
      await setWords(null)
    }
  })

  it('needs a name and a real link', async () => {
    await runHollowmere()
    const ada = await as('1001')
    expect((await put(ada, { name: '  ' })).status).toBe(400)
    const bad = await put(ada, { name: 'Vess', sheetUrl: 'javascript:alert(1)' })
    expect(bad.status).toBe(400)
    expect(((await bad.json()) as { error: { message: string } }).error.message).toMatch(/https/)
    expect((await put(ada, { name: 'x'.repeat(81) })).status).toBe(400)
    expect((await roster(ada))[1]?.character).toBe('Wren Ashdown')
  })

  it('is only for players on the roster, signed in', async () => {
    await runHollowmere()
    expect((await put(undefined, { name: 'Vess' })).status).toBe(401)
    // The GM runs the table; somebody off it has no seat to describe.
    expect((await put(await as('1003'), { name: 'Vess' })).status).toBe(403)
    expect((await put(await as('1002'), { name: 'Vess' })).status).toBe(403)
    expect(
      (await call('PUT', '/api/v1/homes/nope/character', await as('1001'), { name: 'Vess' })).status
    ).toBe(404)
    expect((await roster(await as('1003'))).some(s => s.mine)).toBe(false)
  })
})

describe("each game's calendar", () => {
  it("keeps a board game's old feed valid and empty for a real token", async () => {
    const feed = await call('GET', '/ics/t-1001/game/arcs.ics')
    expect(feed.status).toBe(200)
    const text = await feed.text()
    expect(text).toContain('BEGIN:VCALENDAR')
    expect(text).not.toContain('BEGIN:VEVENT')
    expect((await call('GET', '/ics/nope/game/arcs.ics')).status).toBe(404)
    expect((await call('GET', '/ics/t-1001/game/nope.ics')).status).toBe(404)
  })

  it("gives a public campaign's feed to anyone signed in, and a members-only one to its roster only", async () => {
    expect((await call('GET', '/ics/t-1002/campaign/hollowmere.ics')).status).toBe(200)
    expect((await call('GET', '/ics/t-1002/campaign/secret.ics')).status).toBe(404)
    await db(env).insert(schema.campaignMembers).values({ campaignId: 'secret', userId: '1002' })
    expect((await call('GET', '/ics/t-1002/campaign/secret.ics')).status).toBe(200)
  })

  it("offers a campaign's calendar to its roster only", async () => {
    const urlFor = async (who?: string) =>
      (
        (await (
          await call('GET', '/api/v1/homes/hollowmere', who ? await as(who) : undefined)
        ).json()) as { home: { calendarUrl: string | null } }
      ).home.calendarUrl
    expect(await urlFor()).toBeNull()
    expect(await urlFor('1002')).toBeNull()
    await db(env).insert(schema.signups).values({
      targetType: 'campaign_forming',
      targetId: 'hollowmere',
      userId: '1002',
      state: 'interested',
      position: 1
    })
    expect(await urlFor('1002')).toBeNull()
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'hollowmere', userId: '1002' })
    expect(await urlFor('1002')).toBe('https://kith.test/ics/t-1002/campaign/hollowmere.ics')
  })
})

describe('the public campaigns feed', () => {
  type Feed = { campaigns: Array<Record<string, unknown>> }
  const feed = async (cookie?: string) =>
    (await (await call('GET', '/api/v1/directory/campaigns', cookie)).json()) as Feed

  it('lists public campaigns that are running or signing up, with no people in them', async () => {
    await db(env)
      .insert(schema.campaigns)
      .values([
        {
          id: 'ember',
          name: 'Ember',
          kind: 'run',
          gameId: 'daggerheart',
          state: 'RUNNING',
          visibility: 'public',
          heroUrl: 'https://art.example/ember.jpg'
        },
        {
          id: 'done',
          name: 'Done',
          kind: 'run',
          gameId: 'daggerheart',
          state: 'CONCLUDED',
          visibility: 'public'
        },
        {
          id: 'resting',
          name: 'Resting',
          kind: 'run',
          gameId: 'daggerheart',
          state: 'HIATUS',
          visibility: 'public'
        },
        {
          id: 'test-run',
          name: 'Test run',
          kind: 'run',
          gameId: 'daggerheart',
          state: 'RUNNING',
          visibility: 'public',
          staging: 1
        }
      ])
    await db(env)
      .insert(schema.campaignMembers)
      .values([
        { campaignId: 'ember', userId: '1003', role: 'gm' },
        { campaignId: 'ember', userId: '1001', role: 'player' }
      ])
    await db(env)
      .insert(schema.sessions)
      .values({
        id: 'e1',
        kind: 'campaign_session',
        campaignId: 'ember',
        startsAt: later,
        endsAt: later + 3600
      })

    const res = await call('GET', '/api/v1/directory/campaigns')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('public, max-age=300')
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    const { campaigns } = (await res.json()) as Feed
    expect(campaigns).toEqual([
      {
        slug: 'ember',
        name: 'Ember',
        state: 'RUNNING',
        open: true,
        system: 'Daggerheart',
        tagline: null,
        description: null,
        url: 'https://kith.test/games/ember',
        imageUrl: 'https://art.example/ember.jpg',
        logoUrl: null,
        next: later,
        players: 1,
        capacity: null
      },
      expect.objectContaining({
        slug: 'hollowmere',
        state: 'FORMING',
        open: true,
        tagline: 'Fog on the water.'
      })
    ])
    // Nobody's name or face, the GM's included.
    expect(JSON.stringify(campaigns)).not.toMatch(/Rowan|Ada|lead|avatar/)
  })

  it('still answers at its old address, for alxjrvs.com', async () => {
    const old = await call('GET', '/api/hub/campaigns', await as('1003'))
    expect(old.status).toBe(200)
    expect(old.headers.get('access-control-allow-origin')).toBe('*')
    const { campaigns } = (await old.json()) as Feed
    expect(campaigns).toEqual((await feed()).campaigns)
    // Nothing else of the old site API is left.
    expect((await call('GET', '/api/hub/listings')).status).toBe(404)
  })

  it("is the stranger's list whoever asks, an organiser included", async () => {
    await makeGm(env, '1003')
    await env.DB.prepare(`UPDATE campaigns SET state = 'RUNNING' WHERE id = 'secret'`).run()
    // asOf is the second it was asked, which can tick between the two asks.
    expect((await feed(await as('1003'))).campaigns).toEqual((await feed()).campaigns)
    expect((await feed()).campaigns.map(c => c.slug)).toEqual(['hollowmere'])
  })

  it('gives one campaign of the list for its card, and nothing the list leaves out', async () => {
    const one = await call('GET', '/api/v1/directory/campaigns/hollowmere', await as('1003'))
    expect(one.status).toBe(200)
    expect(one.headers.get('access-control-allow-origin')).toBe('*')
    const { campaign } = (await one.json()) as { campaign: Record<string, unknown> }
    expect(campaign).toEqual((await feed()).campaigns.find(c => c.slug === 'hollowmere'))
    // Members-only and unknown campaigns have no card, whoever asks.
    expect((await call('GET', '/api/v1/directory/campaigns/secret', await as('1003'))).status).toBe(
      404
    )
    const nope = await call('GET', '/api/v1/directory/campaigns/nope')
    expect(nope.status).toBe(404)
    expect(nope.headers.get('access-control-allow-origin')).toBe('*')
  })

  it('serves the embeddable card page with the campaign written in, for any site to frame', async () => {
    const page =
      '<!doctype html><title>x</title><script type="application/json" id="campaign">null</script>'
    const assets = {
      fetch: async (request: Request) =>
        new URL(request.url).pathname === '/embed'
          ? new Response(page, { headers: { 'content-type': 'text/html' } })
          : new Response('no', { status: 404 })
    }
    const get = (path: string) =>
      app.fetch(new Request(`https://kith.test${path}`), { ...testEnv(), ASSETS: assets })
    const res = await get('/embed/hollowmere')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-security-policy')).toBe('frame-ancestors *')
    expect(res.headers.get('cache-control')).toBe('public, max-age=300')
    const html = await res.text()
    expect(html).toContain('<title>Hollowmere on Kith.town</title>')
    const json = /id="campaign">([^<]*)</.exec(html)?.[1] ?? 'null'
    expect(JSON.parse(json)).toMatchObject({ slug: 'hollowmere', open: true })
    expect((await get('/embed/secret')).status).toBe(404)
  })
})

describe('a pitch made plain for other sites', () => {
  it('keeps the words and drops the Markdown', () => {
    expect(
      plain(
        '## The drylands\n\nA **colossus** walks. [Join us](https://kith.town/x)!\n\n- _bring_ a hat'
      )
    ).toBe('The drylands A colossus walks. Join us! bring a hat')
    expect(plain('Ask my_handle: is 5 * 3 __really__ ~~fifteen~~ `15`?')).toBe(
      'Ask my_handle: is 5 * 3 really fifteen 15?'
    )
    expect(plain(null)).toBeNull()
    expect(plain('  \n ')).toBeNull()
  })
})

describe("the site's views under /api/v1", () => {
  async function body(path: string, cookie?: string): Promise<unknown> {
    const res = await call('GET', path, cookie)
    return { status: res.status, json: (await res.json()) as Record<string, unknown> }
  }

  beforeEach(async () => {
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'hollowmere', userId: '1001', role: 'player' })
    await db(env)
      .insert(schema.sessions)
      .values({
        id: 's1',
        kind: 'campaign_session',
        campaignId: 'hollowmere',
        startsAt: later,
        endsAt: later + 3600
      })
    await db(env)
      .insert(schema.attendance)
      .values({ sessionId: 's1', userId: '1001', intent: 'out' })
    await setWords({
      games: [
        {
          slug: 'hollowmere',
          data: {
            title: 'Hollowmere',
            tagline: 'From the CMS',
            system: 'Daggerheart',
            pitch: [{ _type: 'block', style: 'normal', children: [{ text: 'Fog.' }] }]
          }
        }
      ],
      characters: [
        {
          slug: 'c',
          data: {
            name: 'Vess',
            game: 'hollowmere',
            player: 'ada',
            sheet: 'https://sheets.example/vess'
          }
        }
      ],
      pages: [
        {
          slug: 'house-rules',
          data: {
            title: 'House rules',
            game: 'hollowmere',
            visibility: 'public',
            content: [{ _type: 'block', style: 'normal', children: [{ text: 'Dice.' }] }]
          }
        }
      ],
      links: [
        {
          slug: 'l',
          data: {
            label: 'Foundry',
            url: 'https://vtt.example',
            game: 'hollowmere',
            kind: 'vtt',
            visibility: 'public'
          }
        }
      ],
      sections: [
        {
          slug: 'home',
          data: {
            title: 'Every game we run',
            kicker: 'Kith',
            body: [{ _type: 'block', style: 'normal', children: [{ text: 'Pull up a chair.' }] }]
          }
        }
      ]
    })
  })

  afterEach(async () => {
    await setWords(null)
    await env.DB.prepare('DELETE FROM pages').run()
  })

  it("serves the site's copy and a public page, and hides another campaign's", async () => {
    const copy = (await body('/api/v1/copy')) as { json: { copy: Record<string, unknown> } }
    expect(copy.json.copy.home).toMatchObject({ title: SITE_COPY.home.title })
    expect(await body('/api/v1/tables/campaign/hollowmere/pages/house-rules')).toMatchObject({
      status: 200
    })
    expect(await body('/api/v1/tables/campaign/secret/pages/x')).toMatchObject({ status: 404 })
  })

  it('never hands a renewed session to a response any cache may keep', async () => {
    const cookie = await as('1001')
    // In its second half: any other response would renew it.
    await env.DB.prepare('UPDATE sign_in_sessions SET expires_at = ?')
      .bind(Date.now() + 86_400_000)
      .run()
    const res = await call('GET', '/api/v1/directory/campaigns', cookie)
    expect(res.headers.get('cache-control')).toContain('public')
    expect(res.headers.get('set-cookie')).toBeNull()
  })
})

describe("the site's writes under /api/v1", () => {
  type V1Error = { error: { code: string; message: string } }
  const earlier = Math.floor(Date.now() / 1000) - 14 * 86_400

  it('asks to join a forming campaign, and refuses the rest', async () => {
    const first = await call('PUT', '/api/v1/campaigns/hollowmere/signup', await as('1001'), {
      action: 'seat'
    })
    expect(first.status).toBe(200)
    expect(await first.json()).toMatchObject({
      outcome: 'asked',
      listing: { taken: 0, mine: 'asked' }
    })
    // An ask gives nothing: it isn't one of theirs in the list.
    const { games } = (await (await call('GET', '/api/v1/homes', await as('1001'))).json()) as {
      games: { slug: string; mine: boolean }[]
    }
    expect(games.find(game => game.slug === 'hollowmere')?.mine).toBe(false)

    expect(
      (await call('PUT', '/api/v1/campaigns/hollowmere/signup', undefined, { action: 'seat' }))
        .status
    ).toBe(401)
    expect(
      (await call('PUT', '/api/v1/campaigns/hollowmere/signup', await as('1003'), { action: 'in' }))
        .status
    ).toBe(400)
    // Being only curious goes in the ask's message now.
    expect(
      (
        await call('PUT', '/api/v1/campaigns/hollowmere/signup', await as('1003'), {
          action: 'interested'
        })
      ).status
    ).toBe(400)
    const hidden = await call('PUT', '/api/v1/campaigns/secret/signup', await as('1003'), {
      action: 'seat'
    })
    expect(hidden.status).toBe(404)
    expect(((await hidden.json()) as V1Error).error.code).toBe('not_found')
    const foreign = await app.fetch(
      new Request('https://kith.test/api/v1/campaigns/hollowmere/signup', {
        method: 'PUT',
        headers: {
          cookie: await as('1003'),
          'content-type': 'application/json',
          origin: 'https://other.example'
        },
        body: JSON.stringify({ action: 'seat' })
      }),
      testEnv()
    )
    expect(foreign.status).toBe(403)
    expect(await db(env).select().from(schema.signups).all()).toEqual([])
    expect((await db(env).select().from(schema.joinRequests).all()).map(r => r.userId)).toEqual([
      '1001'
    ])
  })

  it('refuses a campaign that is not accepting sign-ups', async () => {
    await env.DB.prepare(`UPDATE campaigns SET accepting_signups = 0 WHERE id = 'hollowmere'`).run()
    const res = await call('PUT', '/api/v1/campaigns/hollowmere/signup', await as('1001'), {
      action: 'seat'
    })
    expect(res.status).toBe(409)
    expect(((await res.json()) as V1Error).error.code).toBe('conflict')
  })

  it('answers a session and lists it on your own agenda', async () => {
    await db(env)
      .update(schema.campaigns)
      .set({ state: 'RUNNING', recurrenceAnchor: later, intervalWeeks: 2 })
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'hollowmere', userId: '1001' })
    await db(env)
      .insert(schema.sessions)
      .values({
        id: 's1',
        kind: 'campaign_session',
        campaignId: 'hollowmere',
        startsAt: later,
        endsAt: later + 3600
      })
    expect(
      (await call('PUT', '/api/v1/sessions/s1/rsvp', await as('1001'), { intent: 'maybe' })).status
    ).toBe(200)
    const agenda = (await (
      await call('GET', '/api/v1/agenda?scope=mine', await as('1001'))
    ).json()) as {
      rows: { sessionId: string; myIntent: string }[]
    }
    expect(agenda.rows).toMatchObject([{ sessionId: 's1', myIntent: 'maybe' }])
    expect((await call('GET', '/api/v1/agenda?scope=everyone')).status).toBe(400)
  })

  it('names a played session for its GM, and nobody else', async () => {
    await env.DB.prepare(`UPDATE campaigns SET state = 'RUNNING' WHERE id = 'hollowmere'`).run()
    await db(env)
      .insert(schema.campaignMembers)
      .values([
        { campaignId: 'hollowmere', userId: '1003', role: 'gm' },
        { campaignId: 'hollowmere', userId: '1001', role: 'player' }
      ])
    await db(env)
      .insert(schema.sessions)
      .values([
        {
          id: 'last',
          kind: 'campaign_session',
          campaignId: 'hollowmere',
          startsAt: earlier,
          endsAt: earlier + 3600,
          state: 'PLAYED'
        },
        {
          id: 'next',
          kind: 'campaign_session',
          campaignId: 'hollowmere',
          startsAt: later,
          endsAt: later + 3600
        }
      ])
    const gm = await as('1003')
    expect(
      (await call('PUT', '/api/v1/sessions/last/title', gm, { title: ' Smoke ' })).status
    ).toBe(200)
    expect(
      (await db(env).select().from(schema.sessions).where(eq(schema.sessions.id, 'last')).get())
        ?.title
    ).toBe('Smoke')
    expect((await call('PUT', '/api/v1/sessions/last/title', gm, { title: null })).status).toBe(200)
    expect(
      (await db(env).select().from(schema.sessions).where(eq(schema.sessions.id, 'last')).get())
        ?.title
    ).toBeNull()
    expect(
      (await call('PUT', '/api/v1/sessions/last/title', await as('1001'), { title: 'Mine' })).status
    ).toBe(403)
    expect((await call('PUT', '/api/v1/sessions/next/title', gm, { title: 'Soon' })).status).toBe(
      409
    )
    expect(
      (await call('PUT', '/api/v1/sessions/last/title', gm, { title: 'x'.repeat(201) })).status
    ).toBe(400)
    // A body with no title is refused rather than read as "clear it".
    expect((await call('PUT', '/api/v1/sessions/last/title', gm, { name: 'Oops' })).status).toBe(
      400
    )
    // PATCH is not the verb here.
    expect(
      (await call('PATCH', '/api/v1/sessions/last/title', gm, { title: 'Patch' })).status
    ).toBe(404)
  })

  it("saves a player's own character and refuses anybody off the roster", async () => {
    await env.DB.prepare(`UPDATE campaigns SET state = 'RUNNING' WHERE id = 'hollowmere'`).run()
    await db(env)
      .insert(schema.campaignMembers)
      .values([
        { campaignId: 'hollowmere', userId: '1003', role: 'gm' },
        { campaignId: 'hollowmere', userId: '1001', role: 'player' }
      ])
    const put = async (who: string | undefined, input: unknown) =>
      call('PUT', '/api/v1/homes/hollowmere/character', who ? await as(who) : undefined, input)
    expect(
      (await put('1001', { name: ' Vess ', sheetUrl: 'https://sheets.example/vess' })).status
    ).toBe(200)
    const row = await db(env)
      .select()
      .from(schema.campaignMembers)
      .where(eq(schema.campaignMembers.userId, '1001'))
      .get()
    expect(row?.characterName).toBe('Vess')
    const bad = await put('1001', { name: 'Vess', sheetUrl: 'javascript:alert(1)' })
    expect(bad.status).toBe(400)
    expect(((await bad.json()) as V1Error).error.message).toMatch(/https/)
    expect((await put(undefined, { name: 'Vess' })).status).toBe(401)
    expect((await put('1003', { name: 'Vess' })).status).toBe(403)
    expect(
      (await call('PUT', '/api/v1/homes/secret/character', await as('1001'), { name: 'Vess' }))
        .status
    ).toBe(404)
  })

  it("asks afresh, in the campaign's own circle, before a write", async () => {
    // The home circle's GM only: another circle's members-only table stays out of reach.
    await db(env).insert(schema.circles).values({ id: 'other', name: 'Other', slug: 'other' })
    await db(env).insert(schema.campaigns).values({
      id: 'elsewhere',
      name: 'Elsewhere',
      kind: 'run',
      visibility: 'members',
      circleId: 'other'
    })
    await makeGm(env, '1003')
    const rowan = await as('1003')
    expect(
      (await call('PUT', '/api/v1/campaigns/elsewhere/signup', rowan, { action: 'seat' })).status
    ).toBe(404)
    expect(
      (await call('POST', '/api/v1/homes/elsewhere/suggestions', rowan, { body: 'hi' })).status
    ).toBe(404)
    // At home the same GM may reach a GMs-only table, and stepping down stops it at once.
    expect(
      (await call('POST', '/api/v1/homes/secret/suggestions', rowan, { body: 'hi' })).status
    ).toBe(200)
    await makeGm(env, null)
    expect(
      (await call('POST', '/api/v1/homes/secret/suggestions', rowan, { body: 'hi again' })).status
    ).toBe(404)
    await env.DB.prepare("DELETE FROM campaigns WHERE id = 'elsewhere'").run()
    await env.DB.prepare("DELETE FROM circles WHERE id = 'other'").run()
  })
})

describe("the hub, with every circle's campaigns (phase 14)", () => {
  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM circle_visits').run()
    await env.DB.prepare(`DELETE FROM circles WHERE id <> '${FIRST_CIRCLE_ID}'`).run()
    await db(env)
      .insert(schema.circles)
      .values({ id: 'den', name: 'The Den', slug: 'den', ownerUserId: '1002' })
    await db(env)
      .insert(schema.campaigns)
      .values([
        {
          id: 'den-open',
          name: 'Den open campaign',
          kind: 'run',
          gameId: 'daggerheart',
          visibility: 'public',
          circleId: 'den'
        },
        {
          id: 'den-quiet',
          name: 'Den quiet campaign',
          kind: 'run',
          gameId: 'daggerheart',
          visibility: 'organisers',
          circleId: 'den'
        },
        {
          id: 'den-trial',
          name: 'Den trial',
          kind: 'run',
          gameId: 'daggerheart',
          visibility: 'public',
          staging: 1,
          circleId: 'den'
        }
      ])
  })

  afterEach(async () => {
    await env.DB.prepare("DELETE FROM campaigns WHERE circle_id = 'den'").run()
    await env.DB.prepare("DELETE FROM circles WHERE id = 'den'").run()
  })

  const ids = async (cookie?: string) =>
    (
      (await (await call('GET', '/api/v1/listings', cookie)).json()) as {
        listings: { id: string; circle: { id: string; name: string } }[]
      }
    ).listings

  it("lists another circle's public campaign to anybody, naming its circle", async () => {
    const listings = await ids()
    expect(listings.map(l => l.id)).toEqual(['den-open', 'hollowmere'])
    expect(listings.find(l => l.id === 'den-open')?.circle).toEqual({
      id: 'den',
      name: 'The Den',
      slug: 'den'
    })
    expect(listings.find(l => l.id === 'hollowmere')?.circle.id).toBe(FIRST_CIRCLE_ID)
  })

  it("shows a circle's hidden and test campaigns to whoever runs it, and to nobody else", async () => {
    const owner = (await ids(await as('1002'))).map(l => l.id)
    expect(owner).toEqual(expect.arrayContaining(['den-open', 'den-quiet', 'den-trial']))
    expect(owner).not.toContain('secret')

    // Running Kith's own circle is nobody special in another's.
    await makeGm(env, '1003')
    const homeOrganiser = (await ids(await as('1003'))).map(l => l.id)
    expect(homeOrganiser).toContain('secret')
    expect(homeOrganiser).not.toContain('den-quiet')
    expect(homeOrganiser).not.toContain('den-trial')
  })

  it("lets only the campaign's own circle edit it from its page", async () => {
    const table = async (cookie: string) =>
      (
        (await (await call('GET', '/api/v1/tables/campaign/den-open', cookie)).json()) as {
          canEdit: boolean
        }
      ).canEdit
    expect(await table(await as('1002'))).toBe(true)
    await makeGm(env, '1003')
    expect(await table(await as('1003'))).toBe(false)
  })

  it('lets its GM add a page and a link, as whoever runs its circle can', async () => {
    const gm = await as('1003')
    const at = '/api/v1/tables/campaign/den-open'
    const canEdit = async () =>
      ((await (await call('GET', at, gm)).json()) as { canEdit: boolean }).canEdit
    expect(await canEdit()).toBe(false)
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'den-open', userId: '1003', role: 'gm' })
    expect(await canEdit()).toBe(true)

    const page = async (method: string, cookie: string, slug: string, visibility = 'members') =>
      (
        await call(
          method,
          `${at}/pages/${slug}`,
          cookie,
          method === 'PUT' ? { title: 'Secrets', body: 'x', visibility } : {}
        )
      ).status
    expect(await page('PUT', gm, 'house-rules')).toBe(200)
    // One kept to whoever runs the circle: its GM can't see it, so can't write over it, delete it or make one.
    expect(await page('PUT', await as('1002'), 'secrets', 'organisers')).toBe(200)
    expect(await page('PUT', gm, 'secrets')).toBe(400)
    expect(await page('DELETE', gm, 'secrets')).toBe(404)
    expect(await page('PUT', gm, 'mine', 'organisers')).toBe(400)
    expect(await page('DELETE', await as('1002'), 'secrets')).toBe(200)

    const link = (cookie: string, visibility: string) =>
      call('POST', `${at}/links`, cookie, {
        label: 'Map',
        url: 'https://example.com/map',
        kind: 'other',
        visibility
      })
    expect((await link(gm, 'members')).status).toBe(201)
    expect((await link(gm, 'organisers')).status).toBe(400)
    const hidden = (await (await link(await as('1002'), 'organisers')).json()) as { id: string }
    expect((await call('DELETE', `${at}/links/${hidden.id}`, gm, {})).status).toBe(404)
  })
})

describe('being on the roster of a campaign still forming', () => {
  it('moves the queue up when whoever held the seat runs it, is a bot, or is deleted', async () => {
    const d = db(env)
    const stateOf = async (who: string) =>
      (await d.select().from(schema.signups).where(eq(schema.signups.userId, who)).get())?.state
    const queued = async () => {
      await d.delete(schema.signups)
      await d.delete(schema.campaignMembers)
      await d.delete(schema.auditLog)
      await joinForming(env, 'hollowmere', '1001')
      await joinForming(env, 'hollowmere', '1002')
      expect(await stateOf('1002')).toBe('waitlisted')
    }

    await queued()
    await putMember(env, 'hollowmere', { userId: '1001', role: 'gm' }, '1003')
    expect(await stateOf('1002')).toBe('in')

    await queued()
    await d
      .insert(schema.campaignMembers)
      .values({ campaignId: 'hollowmere', userId: '1001', role: 'player' })
    await d.update(schema.users).set({ bot: null }).where(eq(schema.users.id, '1001'))
    globalThis.fetch = (async () =>
      Response.json({ id: '1001', username: 'x', bot: true })) as typeof fetch
    await learnBots({ ...env, DISCORD_BOT_TOKEN: 'token' }, ['1001'])
    expect(await stateOf('1002')).toBe('in')

    await d.update(schema.users).set({ bot: 0 })
    globalThis.fetch = (async () => Response.json({ roles: [] })) as typeof fetch
    await queued()
    await deleteUserData(env, '1001')
    expect(await stateOf('1002')).toBe('in')
  })

  it('counts as signed up, whatever their own signup says, and takes a seat', async () => {
    const d = db(env)
    const path = '/api/v1/campaigns/hollowmere/signup'
    await d.insert(schema.signups).values({
      targetType: 'campaign_forming',
      targetId: 'hollowmere',
      userId: '1001',
      state: 'interested'
    })
    await d
      .insert(schema.campaignMembers)
      .values({ campaignId: 'hollowmere', userId: '1001', role: 'player' })
    const read = async (who: string) =>
      (await listingFor(env, 'campaign', 'hollowmere', { userId: who, organiser: false }))!
    expect(await read('1001')).toMatchObject({ taken: 1, interested: 0, mine: 'in' })
    expect((await rosterOf(env, 'hollowmere')).map(row => row.userId)).toEqual(['1001'])

    // Its one seat is theirs, so the next to sign up queues.
    expect(await joinForming(env, 'hollowmere', '1002')).toBe('waitlisted')
    expect(await read('1002')).toMatchObject({ taken: 1, waitlist: 1 })
    // Taken off, their seat goes to whoever is next.
    await removeMember(env, 'hollowmere', '1001', '1003')
    expect(await read('1002')).toMatchObject({ taken: 1, waitlist: 0, mine: 'in' })
    // Put on it by its GM, un-signing up takes them off it too.
    await d
      .insert(schema.campaignMembers)
      .values({ campaignId: 'hollowmere', userId: '1002', role: 'player' })
    await call('PUT', path, await as('1002'), { action: 'out' })
    expect(await read('1002')).toMatchObject({ taken: 0, mine: null })
    expect(await rosterOf(env, 'hollowmere')).toEqual([])
    // A ghost holds none.
    await d
      .insert(schema.campaignMembers)
      .values({ campaignId: 'hollowmere', userId: '1002', role: 'player' })
    await d.update(schema.campaignMembers).set({ ghost: 1 })
    expect(await read('1002')).toMatchObject({ taken: 0 })
    expect(await rosterOf(env, 'hollowmere')).toEqual([])
  })
})
