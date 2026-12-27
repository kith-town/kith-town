import { usersToWrite } from '../src/db/people-tables.ts'
import { env } from 'cloudflare:test'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Env } from '../src/env.ts'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { resetSettings } from './reset-settings.ts'
import { NO_SITES, as, caller, testEnv } from './helpers.ts'
import { addPerson, bothIds } from './rows.ts'

/**
 * Making a campaign: in a circle you run, or in your own, which is made with your first.
 */
const app = createApp()

/** The game sites' doors (`src/sites/index.ts`), as a test sets them. */
let sites: Partial<Pick<Env, 'SALVAGEUNION' | 'DUALITY_TOWN'>> = {}

const bindings = () => testEnv({ ...NO_SITES, ...sites })

const api = caller({ env: bindings, base: '/api/v1' })

beforeEach(async () => {
  globalThis.fetch = (async () => Response.json({ roles: [] })) as typeof fetch
  for (const table of [
    'audit_log',
    'signups',
    'campaign_members',
    'campaigns',
    'words',
    'sign_in_sessions',
    'sign_in_accounts',
    'users'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await env.DB.prepare("DELETE FROM circles WHERE slug LIKE 'tables-%'").run()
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
      .insert(usersToWrite)
      .values({ ...bothIds(id), username: `u${id}`, feedToken: `t${id}` })
  }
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
      system: 'Mothership'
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
      circleId: FIRST_CIRCLE_ID
    })
    const words = await db(env).select().from(schema.words).where(eq(schema.words.slug, id)).get()
    expect(words?.data).toMatchObject({ system: 'Mothership' })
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

  it("is nobody else's: a campaign's GM, a player, another circle's owner, nobody signed in", async () => {
    for (const who of ['gm-1', 'p-1', 'owner-2']) {
      const cookie = await as(who)
      expect(
        (await api('POST', `/circles/${FIRST_CIRCLE_ID}/campaigns`, cookie, { name: 'Mine now' }))
          .status
      ).toBe(404)
    }
    expect((await api('POST', '/campaigns', undefined, { name: 'X' })).status).toBe(401)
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
})

describe('making a campaign without naming a circle', () => {
  const make = async (who: string, name: string) => {
    const res = await api('POST', '/campaigns', await as(who), { name })
    expect(res.status).toBe(201)
    const { id } = (await res.json()) as { id: string }
    return db(env).select().from(schema.campaigns).where(eq(schema.campaigns.id, id)).get()
  }
  const mine = (who: string) =>
    db(env).select().from(schema.circles).where(eq(schema.circles.ownerUserId, who)).all()

  it('makes a circle with the first one, once, and never says its name', async () => {
    const first = await make('p-1', 'Lantern Road')
    const second = await make('p-1', 'Lantern Hill')
    const circles = await mine('p-1')
    expect(circles).toMatchObject([{ name: 'My campaigns', guildId: null }])
    expect([first?.circleId, second?.circleId]).toEqual([circles[0]?.id, circles[0]?.id])
    const listing = await api('GET', '/listings/campaign/lantern-road', await as('p-1'))
    expect(await listing.json()).toMatchObject({ listing: { circle: { name: '', slug: null } } })
  })

  it('goes in the circle somebody has already', async () => {
    expect((await make('owner-2', 'Over Here'))?.circleId).toBe('second')
  })
})

describe('a campaign made on a game site too (src/sites/index.ts)', () => {
  const asked: unknown[] = []
  const answering = (answer: () => Promise<unknown>) =>
    ({
      link: async (ask: unknown) => {
        asked.push(ask)
        const said = await answer()
        return { siteCampaignId: 'g-1', takes: null, players: [], ...(said as object) }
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
        kithCampaignId: 'union-crawl',
        name: 'Union Crawl',
        gm: {
          person: 'owner-1',
          accountId: expect.any(String),
          discordId: 'owner-1',
          username: 'uowner-1',
          name: 'Owner One',
          avatarUrl: null
        }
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

    const making = async () =>
      (await env.DB.prepare('SELECT campaign_id, site FROM site_making').all()).results
    let during: unknown
    sites = {
      DUALITY_TOWN: answering(async () => {
        during = await making()
        throw new Error('link_failed')
      })
    }
    const away = await api('POST', `/circles/${FIRST_CIRCLE_ID}/campaigns`, await as('owner-1'), {
      name: 'Away There',
      alsoOn: 'duality-town'
    })
    expect(await away.json()).toMatchObject({
      also: {
        site: 'duality-town',
        refusal:
          'Duality.town couldn’t be reached, so the campaign is on Kith.town only for now. Make it there later, from its Settings tab.'
      }
    })
    // Held for that site while it is at it, so its Settings tab offers no other.
    expect(during).toEqual([{ campaign_id: 'away-there', site: 'duality-town' }])
    expect(await making()).toEqual([])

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

  it('makes a campaign its GM has already, once', async () => {
    const page = 'https://salvageunion.io/campaigns/g-7'
    sites = {
      SALVAGEUNION: answering(async () => ({ ok: true, siteCampaignId: 'g-7', url: page }))
    }
    const owner = await as('owner-1')
    const { id } = (await (
      await api('POST', `/circles/${FIRST_CIRCLE_ID}/campaigns`, owner, { name: 'Long Road' })
    ).json()) as { id: string }
    await addPerson('player-7', 'Seven')
    await env.DB.prepare(
      "INSERT INTO campaign_members (campaign_id, user_id, role) VALUES (?, 'player-7', 'player')"
    )
      .bind(id)
      .run()
    const may = async () =>
      ((await (await api('GET', `/campaigns/${id}/plan`, owner)).json()) as { canMakeOn: boolean })
        .canMakeOn
    const make = (who: string) =>
      api('POST', `/campaigns/${id}/sites`, who, { site: 'salvageunion' })
    expect(await may()).toBe(true)
    expect((await make(await as('player-7'))).status).toBe(404)
    // The other site is still at it: one at a time, until it has had its two minutes.
    const making = (ago: number) =>
      env.DB.prepare(
        "INSERT OR REPLACE INTO site_making VALUES (?, 'duality-town', unixepoch() - ?)"
      )
        .bind(id, ago)
        .run()
    await making(10)
    expect(await may()).toBe(false)
    expect((await make(owner)).status).toBe(409)
    await making(125)
    expect(await may()).toBe(true)
    await env.DB.prepare("INSERT INTO site_gone (campaign_id, site) VALUES (?, 'duality-town')")
      .bind(id)
      .run()

    // Another site refused it for one of its own once: nothing to either of them any more.
    await env.DB.prepare(
      `INSERT INTO site_backports (site, site_campaign_id, campaign_id, gm_user_id, state, refusal)
       VALUES ('duality-town', 'old-one', ?, 'owner-1', 'refused', 'no')`
    )
      .bind(id)
      .run()

    const made = await make(owner)
    expect(made.status).toBe(200)
    expect(await made.json()).toEqual({ site: 'salvageunion', url: page })
    const count = async (sql: string) =>
      (await env.DB.prepare(`SELECT count(*) AS n FROM ${sql}`).bind(id).first<{ n: number }>())?.n
    // In use again, and theirs before the site's: never one to go with the site's.
    expect(await count('site_gone WHERE campaign_id = ?')).toBe(0)
    expect(await count("audit_log WHERE target_id = ? AND action = 'campaign.pick'")).toBe(1)
    expect(await count('site_links WHERE campaign_id = ?')).toBe(1)
    expect(await count('links WHERE target_id = ?')).toBe(1)
    expect(await count('site_making WHERE campaign_id = ?')).toBe(0)
    expect(await count('site_backports WHERE campaign_id = ?')).toBe(0)
    expect(await may()).toBe(false)
    expect((await make(owner)).status).toBe(409)
    expect(asked).toHaveLength(1)
  })

  it('refuses a site it does not know', async () => {
    const res = await api('POST', `/circles/${FIRST_CIRCLE_ID}/campaigns`, await as('owner-1'), {
      name: 'Nowhere',
      alsoOn: 'elsewhere.example'
    })
    expect(res.status).toBe(400)
  })
})
