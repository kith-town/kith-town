import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import type { Env } from '../src/env.ts'
import { VIEWER_HEADER, gatewayFetch } from '../src/gateway/index.ts'
import { siteCampaign, siteCampaignInput } from '../src/site-campaigns.ts'
import { type Site, TAKES_WITHOUT_DISCORD } from '../src/sites.ts'
import { bothIds } from './rows.ts'

/**
 * A campaign made on a game site gets its Kith side at once
 * (`src/site-campaigns.ts`): a table in its GM's own circle, hidden until
 * they have signed in, then linked to the site as a back-ported one is.
 */

const GM = '222222222222222222'
const OTHER = '333333333333333333'
const AT = Math.floor(Date.now() / 1000)

const asked: unknown[] = []
const sites = (): Env =>
  ({
    ...env,
    SALVAGEUNION: {
      adopt: async (input: unknown) => {
        asked.push(input)
        return { ok: true, url: 'https://salvageunion.io/campaigns/g-9' }
      }
    },
    DUALITY_TOWN: undefined
  }) as unknown as Env

async function post(body: unknown, viewer: string | undefined = GM, method = 'POST') {
  const headers = new Headers({ 'content-type': 'application/json' })
  if (viewer) headers.set(VIEWER_HEADER, viewer)
  const ctx = createExecutionContext()
  const res = await gatewayFetch(
    new Request('https://kith/v1/site-campaigns', {
      method,
      headers,
      ...(method === 'POST' ? { body: JSON.stringify(body) } : {})
    }),
    sites(),
    ctx,
    { site: 'salvageunion' }
  )
  await waitOnExecutionContext(ctx)
  return res
}

const campaign = (id: string) =>
  db(env).select().from(schema.campaigns).where(eq(schema.campaigns.id, id)).get()

beforeEach(async () => {
  asked.length = 0
  for (const table of [
    'site_backports',
    'links',
    'audit_log',
    'campaign_members',
    'campaigns',
    'sign_in_sessions',
    'sign_in_accounts'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await env.DB.prepare('DELETE FROM circles WHERE owner_user_id IN (?1, ?2)').bind(GM, OTHER).run()
  await env.DB.prepare('DELETE FROM users WHERE discord_id = ?1').bind(GM).run()
})

describe('a campaign made on a site', () => {
  it('gets a hidden table in a new "My campaigns" circle of its GM, and a back-port row', async () => {
    const made = await siteCampaign(env, 'salvageunion', GM, {
      siteCampaignId: 'g-9',
      name: 'The Salt Road'
    })
    expect(made.created).toBe(true)
    expect(made.campaignId).toMatch(/^the-salt-road-[a-z0-9]{6}$/)
    const table = await campaign(made.campaignId)
    expect(table).toMatchObject({ name: 'The Salt Road', kind: 'run', visibility: 'organisers' })
    const circle = await db(env)
      .select()
      .from(schema.circles)
      .where(eq(schema.circles.id, table?.circleId ?? ''))
      .get()
    expect(circle).toMatchObject({
      name: 'My campaigns',
      slug: expect.stringMatching(/^tables-[a-z0-9]{6}$/),
      ownerUserId: GM
    })
    const row = await db(env).select().from(schema.siteBackports).get()
    expect(row).toMatchObject({
      site: 'salvageunion',
      siteCampaignId: 'g-9',
      campaignId: made.campaignId,
      gmUserId: GM,
      state: 'waiting'
    })
  })

  it('answers the same campaign when asked again, and uses the circle the GM already has', async () => {
    const first = await siteCampaign(env, 'salvageunion', GM, { siteCampaignId: 'g-9', name: 'A' })
    const again = await siteCampaign(env, 'salvageunion', GM, { siteCampaignId: 'g-9', name: 'A' })
    expect(again).toEqual({ campaignId: first.campaignId, created: false })
    const other = await siteCampaign(env, 'salvageunion', GM, { siteCampaignId: 'g-10', name: 'A' })
    expect(other.campaignId).not.toBe(first.campaignId)
    expect(other.campaignId).toMatch(/^a-/)
    const tables = await db(env).select().from(schema.campaigns).all()
    expect(new Set(tables.map(t => t.circleId)).size).toBe(1)
  })

  it('makes an id from a name with no Latin letters', async () => {
    const made = await siteCampaign(env, 'salvageunion', GM, {
      siteCampaignId: 'g-9',
      name: '鉄の道'
    })
    expect(made.campaignId).toMatch(/^table-[a-z0-9]{6}$/)
  })
})

describe('POST /v1/site-campaigns through the gateway', () => {
  it('makes it, and asks the site to link it at once for a GM who has signed in', async () => {
    await db(env)
      .insert(schema.users)
      .values({ ...bothIds(GM), username: 'gm', feedToken: 't-gm2' })
    await db(env)
      .insert(schema.signInAccounts)
      .values({ accountId: `acc-${GM}`, discordId: GM, createdAt: AT, updatedAt: AT })
    const res = await post({ siteCampaignId: 'g-9', name: 'The Salt Road' })
    expect(res.status).toBe(201)
    const { campaignId } = (await res.json()) as { campaignId: string }
    expect(asked).toEqual([
      { discordId: GM, aliases: [], gameId: 'g-9', kithCampaignId: campaignId }
    ])
    expect((await campaign(campaignId))?.visibility).toBe('members')
    const again = await post({ siteCampaignId: 'g-9', name: 'The Salt Road' })
    expect(again.status).toBe(200)
  })

  it('makes nothing for a GM without Discord until the site takes them, nor for a name Kith has no account for', async () => {
    await db(env)
      .insert(schema.signInAccounts)
      .values({ accountId: 'by-mail', discordId: null, createdAt: AT, updatedAt: AT })
    // A site that does not name people as Kith does yet.
    ;(TAKES_WITHOUT_DISCORD as Set<Site>).delete('salvageunion')
    try {
      const res = await post({ siteCampaignId: 'g-9', name: 'The Salt Road' }, 'account:by-mail')
      expect(res.status).toBe(400)
    } finally {
      ;(TAKES_WITHOUT_DISCORD as Set<Site>).add('salvageunion')
    }
    // Even from a site that names people as Kith does: one Kith has no sign-in account for.
    const stranger = await post({ siteCampaignId: 'g-9', name: 'The Salt Road' }, 'account:nobody')
    expect(stranger.status).toBe(403)
    expect(asked).toEqual([])
    expect(await db(env).select().from(schema.campaigns).all()).toEqual([])
  })

  it('makes the campaign for a GM without Discord on a site that names them as Kith does', async () => {
    await db(env)
      .insert(schema.signInAccounts)
      .values({ accountId: 'by-mail', discordId: null, createdAt: AT, updatedAt: AT })
    const res = await post({ siteCampaignId: 'g-9', name: 'The Salt Road' }, 'account:by-mail')
    expect(res.status).toBe(201)
  })

  it('keeps it hidden and asks nothing for a GM who has never signed in', async () => {
    const res = await post({ siteCampaignId: 'g-9', name: 'The Salt Road' })
    expect(res.status).toBe(201)
    expect(asked).toEqual([])
    const { campaignId } = (await res.json()) as { campaignId: string }
    expect((await campaign(campaignId))?.visibility).toBe('organisers')
  })

  it('refuses an ask with no GM or no name, and any other method', async () => {
    expect((await post({ siteCampaignId: 'g-9', name: 'x' }, '')).status).toBe(400)
    expect((await post({ siteCampaignId: 'g-9', name: '  ' })).status).toBe(400)
    expect((await post({ name: 'x' })).status).toBe(400)
    expect((await post(undefined, GM, 'GET')).status).toBe(404)
  })

  it('reads an ask as trimmed words within their limits', () => {
    expect(siteCampaignInput({ siteCampaignId: ' g ', name: ' N ' })).toEqual({
      siteCampaignId: 'g',
      name: 'N'
    })
    expect(typeof siteCampaignInput({ siteCampaignId: 'g', name: 'x'.repeat(101) })).toBe('string')
  })

  it('refuses a site campaign another GM already has a campaign for', async () => {
    await siteCampaign(env, 'salvageunion', OTHER, { siteCampaignId: 'g-9', name: 'Theirs' })
    const res = await post({ siteCampaignId: 'g-9', name: 'Mine' })
    expect(res.status).toBe(409)
    expect(await db(env).select().from(schema.campaigns).all()).toHaveLength(1)
  })

  it('keeps a long name inside the length of a Kith id, suffix and all', async () => {
    const name = 'word '.repeat(20).trim()
    const first = await siteCampaign(env, 'salvageunion', GM, { siteCampaignId: 'g-1', name })
    const second = await siteCampaign(env, 'salvageunion', GM, { siteCampaignId: 'g-2', name })
    expect(first.campaignId.length).toBeLessThanOrEqual(64)
    expect(second.campaignId.length).toBeLessThanOrEqual(64)
    expect(second.campaignId).toMatch(/^[A-Za-z0-9_-]{1,64}$/)
  })

  it("goes in the GM's own \"My campaigns\", never a server's, a test or somebody else's circle", async () => {
    await env.DB.prepare(
      `INSERT INTO circles (id, name, slug, owner_user_id, guild_id, staging) VALUES
        ('server-c', 'Our server', 'our-server', ?1, '999999999999999999', 0),
        ('test-c', 'My campaigns', 'tables-test', ?1, NULL, 1),
        ('hand-c', 'My campaigns', 'my-tables', ?1, NULL, 0),
        ('theirs-c', 'My campaigns', 'tables-theirs', ?2, NULL, 0)`
    )
      .bind(GM, OTHER)
      .run()
    const made = await siteCampaign(env, 'salvageunion', GM, { siteCampaignId: 'g-9', name: 'A' })
    const circleId = (await campaign(made.campaignId))?.circleId
    expect(['server-c', 'test-c', 'hand-c', 'theirs-c']).not.toContain(circleId)
  })

  it('uses the circle the back-port made for the GM, under its first name', async () => {
    await env.DB.prepare(
      "INSERT INTO circles (id, name, slug, owner_user_id) VALUES ('bp-c', 'My tables', 'tables-bpc123', ?1)"
    )
      .bind(GM)
      .run()
    const made = await siteCampaign(env, 'salvageunion', GM, { siteCampaignId: 'g-9', name: 'A' })
    expect((await campaign(made.campaignId))?.circleId).toBe('bp-c')
  })

  it('makes another "My campaigns" once a server has joined the first', async () => {
    const first = await siteCampaign(env, 'salvageunion', GM, { siteCampaignId: 'g-1', name: 'A' })
    const circleId = (await campaign(first.campaignId))?.circleId ?? ''
    await env.DB.prepare("UPDATE circles SET guild_id = '999999999999999999' WHERE id = ?1")
      .bind(circleId)
      .run()
    const second = await siteCampaign(env, 'salvageunion', GM, { siteCampaignId: 'g-2', name: 'B' })
    expect((await campaign(second.campaignId))?.circleId).not.toBe(circleId)
  })

  it('never takes the bare name a GM on Kith may want', async () => {
    const made = await siteCampaign(env, 'salvageunion', GM, {
      siteCampaignId: 'g-9',
      name: 'Salt'
    })
    expect(made.campaignId).not.toBe('salt')
  })

  it('makes one "My campaigns" circle when two asks come at once', async () => {
    await Promise.all([
      siteCampaign(env, 'salvageunion', GM, { siteCampaignId: 'g-1', name: 'A' }),
      siteCampaign(env, 'salvageunion', GM, { siteCampaignId: 'g-2', name: 'B' })
    ])
    const circles = await db(env)
      .select()
      .from(schema.circles)
      .where(eq(schema.circles.ownerUserId, GM))
      .all()
    expect(circles).toHaveLength(1)
  })
})
