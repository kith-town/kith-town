import { env } from 'cloudflare:test'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Env } from '../src/env.ts'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { resetSettings } from './reset-settings.ts'
import { NO_SITES, as, caller, testEnv } from './helpers.ts'
import { bothIds } from './rows.ts'

/**
 * What whoever runs a circle makes in it from the dashboard: a new table, and
 * the circle's games. A table's GM runs that table, not the circle.
 */
const app = createApp()

/** The game sites' doors (`src/sites.ts`), as a test sets them. */
let sites: Partial<Pick<Env, 'SALVAGEUNION' | 'DUALITY_TOWN'>> = {}

const bindings = () => testEnv({ ...NO_SITES, ...sites })

const api = caller({ env: bindings, base: '/api/v1' })

type Games = {
  games: { id: string; name: string; circleId?: string; tables: { id: string; name: string }[] }[]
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

afterEach(() => {
  sites = {}
})

describe('making things in a circle you run', () => {
  it("makes a forming campaign in that circle, run by default, under the maker's name", async () => {
    const res = await api('POST', `/circles/${FIRST_CIRCLE_ID}/campaigns`, await as('owner-1'), {
      name: 'Saltmarsh Nights',
      gameId: 'mothership'
    })
    expect(res.status).toBe(201)
    const { id } = (await res.json()) as { id: string }
    const row = await db(env)
      .select()
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, id))
      .get()
    expect(row).toMatchObject({
      name: 'Saltmarsh Nights',
      kind: 'run',
      state: 'FORMING',
      circleId: FIRST_CIRCLE_ID,
      gameId: 'mothership'
    })
    const second = await api('POST', '/circles/second/campaigns', await as('owner-2'), {
      name: 'Over There'
    })
    const made = await db(env)
      .select()
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, ((await second.json()) as { id: string }).id))
      .get()
    expect(made?.circleId).toBe('second')
  })

  it('seats whoever makes it as its GM', async () => {
    const res = await api('POST', `/circles/${FIRST_CIRCLE_ID}/campaigns`, await as('owner-1'), {
      name: 'Saltmarsh Nights'
    })
    const { id } = (await res.json()) as { id: string }
    const seats = await db(env)
      .select({ who: schema.campaignMembers.userId, role: schema.campaignMembers.role })
      .from(schema.campaignMembers)
      .where(eq(schema.campaignMembers.campaignId, id))
      .all()
    expect(seats).toEqual([{ who: 'owner-1', role: 'gm' }])
  })

  it('makes a test campaign of a test game', async () => {
    await env.DB.prepare("UPDATE games SET staging = 1 WHERE id = 'mothership'").run()
    const res = await api('POST', `/circles/${FIRST_CIRCLE_ID}/campaigns`, await as('owner-1'), {
      name: 'Trial run',
      gameId: 'mothership'
    })
    const { id } = (await res.json()) as { id: string }
    expect(
      (await db(env).select().from(schema.campaigns).where(eq(schema.campaigns.id, id)).get())
        ?.staging
    ).toBe(1)
  })

  it("won't flip a game a campaign plays to or from a test", async () => {
    await env.DB.prepare(
      "UPDATE campaigns SET game_id = 'mothership' WHERE id = 'hollowmere'"
    ).run()
    const res = await api(
      'PUT',
      `/circles/${FIRST_CIRCLE_ID}/games/mothership`,
      await as('owner-1'),
      { name: 'Mothership', staging: true }
    )
    expect(res.status).toBe(400)
    expect(
      (await db(env).select().from(schema.games).where(eq(schema.games.id, 'mothership')).get())
        ?.staging
    ).toBe(0)
  })

  it("refuses another circle's game, and no name", async () => {
    const cookie = await as('owner-1')
    expect(
      (
        await api('POST', `/circles/${FIRST_CIRCLE_ID}/campaigns`, cookie, {
          name: 'X',
          gameId: 'theirs'
        })
      ).status
    ).toBe(400)
    expect(
      (await api('POST', `/circles/${FIRST_CIRCLE_ID}/campaigns`, cookie, { name: ' ' })).status
    ).toBe(400)
  })

  it("is nobody else's: a campaign's GM, a player, another circle's owner, nobody signed in", async () => {
    for (const who of ['gm-1', 'p-1', 'owner-2']) {
      const cookie = await as(who)
      expect(
        (await api('POST', `/circles/${FIRST_CIRCLE_ID}/campaigns`, cookie, { name: 'Mine now' }))
          .status
      ).toBe(404)
      expect((await api('GET', `/circles/${FIRST_CIRCLE_ID}/games`, cookie)).status).toBe(404)
      expect(
        (await api('POST', `/circles/${FIRST_CIRCLE_ID}/games`, cookie, { name: 'Mine' })).status
      ).toBe(404)
      expect(
        (await api('DELETE', `/circles/${FIRST_CIRCLE_ID}/games/mothership`, cookie, {})).status
      ).toBe(404)
    }
    expect((await api('GET', `/circles/${FIRST_CIRCLE_ID}/games`)).status).toBe(401)
    expect(
      (
        await api(
          'POST',
          `/circles/${FIRST_CIRCLE_ID}/campaigns`,
          await as('owner-1'),
          { name: 'X' },
          { origin: 'https://evil.test' }
        )
      ).status
    ).toBe(403)
  })

  it("lists only that circle's games, with how many campaigns play each", async () => {
    await env.DB.prepare(
      "UPDATE campaigns SET game_id = 'mothership' WHERE id = 'hollowmere'"
    ).run()
    const res = await api('GET', `/circles/${FIRST_CIRCLE_ID}/games`, await as('owner-1'))
    expect(res.status).toBe(200)
    expect(((await res.json()) as Games).games.map(g => [g.id, g.tables.map(t => t.id)])).toEqual([
      ['mothership', ['hollowmere']]
    ])
  })

  it('adds, changes and deletes a game, and never one a campaign plays or another circle keeps', async () => {
    const cookie = await as('owner-1')
    const added = await api('POST', `/circles/${FIRST_CIRCLE_ID}/games`, cookie, {
      name: 'Cairn',
      maxPlayers: 5
    })
    expect(added.status).toBe(201)
    const cairn = ((await added.json()) as Games).games.find(g => g.name === 'Cairn')
    expect(cairn).toBeDefined()
    const row = await db(env)
      .select()
      .from(schema.games)
      .where(eq(schema.games.id, cairn!.id))
      .get()
    expect(row?.circleId).toBe(FIRST_CIRCLE_ID)
    expect(
      (await api('POST', `/circles/${FIRST_CIRCLE_ID}/games`, cookie, { name: 'cairn' })).status
    ).toBe(409)
    // A name that slugs to it is the same game, and is refused rather than written over it.
    expect(
      (
        await api('POST', `/circles/${FIRST_CIRCLE_ID}/games`, cookie, {
          name: 'Cairn!',
          maxPlayers: 2
        })
      ).status
    ).toBe(409)
    expect(
      await db(env).select().from(schema.games).where(eq(schema.games.id, cairn!.id)).get()
    ).toMatchObject({ name: 'Cairn', maxPlayers: 5 })
    expect(
      (
        await api('PUT', `/circles/${FIRST_CIRCLE_ID}/games/${cairn!.id}`, cookie, {
          name: 'Cairn',
          maxPlayers: 6
        })
      ).status
    ).toBe(200)
    expect(
      (await db(env).select().from(schema.games).where(eq(schema.games.id, cairn!.id)).get())
        ?.maxPlayers
    ).toBe(6)
    expect(
      (await api('PUT', `/circles/${FIRST_CIRCLE_ID}/games/theirs`, cookie, { name: 'Mine' }))
        .status
    ).toBe(404)
    expect(
      (await api('DELETE', `/circles/${FIRST_CIRCLE_ID}/games/theirs`, cookie, {})).status
    ).toBe(404)
    await env.DB.prepare(
      "UPDATE campaigns SET game_id = 'mothership' WHERE id = 'hollowmere'"
    ).run()
    expect(
      (await api('DELETE', `/circles/${FIRST_CIRCLE_ID}/games/mothership`, cookie, {})).status
    ).toBe(409)
    const gone = await api('DELETE', `/circles/${FIRST_CIRCLE_ID}/games/${cairn!.id}`, cookie, {})
    expect(gone.status).toBe(200)
    expect(((await gone.json()) as Games).games.map(g => g.id)).toEqual(['mothership'])
  })
})

describe('a campaign made on a game site too (src/sites.ts)', () => {
  const asked: unknown[] = []
  const answering = (answer: () => Promise<unknown>) =>
    ({
      provision: (input: unknown) => {
        asked.push(input)
        return answer()
      }
    }) as never

  beforeEach(async () => {
    asked.length = 0
    await env.DB.prepare('DELETE FROM links').run()
    await env.DB.prepare(
      "UPDATE users SET global_name = 'Owner One', avatar = NULL WHERE discord_id = 'owner-1'"
    ).run()
  })

  it('asks the site for the GM, answers its page and keeps it as one of the campaign’s links', async () => {
    sites = {
      SALVAGEUNION: answering(async () => ({
        ok: true,
        gameId: 'g-1',
        url: 'https://salvageunion.io/campaigns/g-1'
      }))
    }
    const res = await api('POST', `/circles/${FIRST_CIRCLE_ID}/campaigns`, await as('owner-1'), {
      name: 'Union Crawl',
      alsoOn: 'salvageunion'
    })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({
      id: 'union-crawl',
      also: { site: 'salvageunion', url: 'https://salvageunion.io/campaigns/g-1' }
    })
    expect(asked).toEqual([
      {
        accountId: expect.any(String),
        discordId: 'owner-1',
        aliases: [],
        username: 'uowner-1',
        name: 'Owner One',
        avatarUrl: null,
        kithCampaignId: 'union-crawl',
        campaignName: 'Union Crawl'
      }
    ])
    const links = await db(env)
      .select({ label: schema.links.label, url: schema.links.url, kind: schema.links.kind })
      .from(schema.links)
      .where(eq(schema.links.targetId, 'union-crawl'))
      .all()
    expect(links).toEqual([
      { label: 'SalvageUnion.io', url: 'https://salvageunion.io/campaigns/g-1', kind: 'vtt' }
    ])
  })

  it('makes the campaign on Kith whatever the site answers, and says why it isn’t made there', async () => {
    sites = {
      DUALITY_TOWN: answering(async () => ({
        ok: false,
        refusal: 'An account holds 100 campaigns at most'
      }))
    }
    const refused = await api(
      'POST',
      `/circles/${FIRST_CIRCLE_ID}/campaigns`,
      await as('owner-1'),
      {
        name: 'Refused There',
        alsoOn: 'duality-town'
      }
    )
    expect(refused.status).toBe(201)
    expect(await refused.json()).toEqual({
      id: 'refused-there',
      also: {
        site: 'duality-town',
        refusal: 'Duality.town said: An account holds 100 campaigns at most'
      }
    })

    sites = { DUALITY_TOWN: answering(async () => Promise.reject(new Error('provision_failed'))) }
    const away = await api('POST', `/circles/${FIRST_CIRCLE_ID}/campaigns`, await as('owner-1'), {
      name: 'Away There',
      alsoOn: 'duality-town'
    })
    expect(await away.json()).toMatchObject({
      also: {
        site: 'duality-town',
        refusal: 'Duality.town couldn’t be reached. The campaign is made on Kith.town.'
      }
    })

    sites = {}
    const unbound = await api(
      'POST',
      `/circles/${FIRST_CIRCLE_ID}/campaigns`,
      await as('owner-1'),
      {
        name: 'Unbound There',
        alsoOn: 'salvageunion'
      }
    )
    expect(await unbound.json()).toMatchObject({ also: { site: 'salvageunion' } })
    const made = await env.DB.prepare('SELECT count(*) AS n FROM campaigns WHERE id LIKE ?')
      .bind('%-there')
      .first<{ n: number }>()
    expect(made?.n).toBe(3)
  })

  it('says a name too long for the sites is too long, before asking them', async () => {
    sites = { SALVAGEUNION: answering(async () => ({ ok: true, url: 'https://x' })) }
    const res = await api('POST', `/circles/${FIRST_CIRCLE_ID}/campaigns`, await as('owner-1'), {
      name: 'a'.repeat(70),
      alsoOn: 'salvageunion'
    })
    expect(res.status).toBe(201)
    expect(await res.json()).toMatchObject({
      also: { site: 'salvageunion', refusal: expect.stringContaining('too long') }
    })
    expect(asked).toEqual([])
  })

  it('never makes a test campaign on a live game site, nor answers a page that is not https', async () => {
    sites = { SALVAGEUNION: answering(async () => ({ ok: true, url: 'http://plain.example/' })) }
    await db(env)
      .insert(schema.games)
      .values({ id: 'trial', name: 'Trial', circleId: FIRST_CIRCLE_ID, staging: 1 })
    const test = await api('POST', `/circles/${FIRST_CIRCLE_ID}/campaigns`, await as('owner-1'), {
      name: 'Trial Run',
      gameId: 'trial',
      alsoOn: 'salvageunion'
    })
    expect(await test.json()).toMatchObject({
      also: { site: 'salvageunion', refusal: 'A test campaign is made on Kith.town only.' }
    })
    expect(asked).toEqual([])
    const plain = await api('POST', `/circles/${FIRST_CIRCLE_ID}/campaigns`, await as('owner-1'), {
      name: 'Plain There',
      alsoOn: 'salvageunion'
    })
    expect(await plain.json()).toMatchObject({
      also: { refusal: expect.stringContaining('made the campaign, but its page') }
    })
  })

  it('refuses a site it does not know', async () => {
    const res = await api('POST', `/circles/${FIRST_CIRCLE_ID}/campaigns`, await as('owner-1'), {
      name: 'Nowhere',
      alsoOn: 'elsewhere.example'
    })
    expect(res.status).toBe(400)
  })
})
