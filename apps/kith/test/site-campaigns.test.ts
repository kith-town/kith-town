import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { drainJobs } from '../src/jobs/drain.ts'
import { answerGone, siteCampaignGone } from '../src/site-gone.ts'
import { sweepBackports } from '../src/backport.ts'
import { db, schema } from '../src/db/index.ts'
import { ensureUser } from '../src/db/users.ts'
import type { Env } from '../src/env.ts'
import { VIEWER_HEADER, gatewayFetch } from '../src/gateway/index.ts'
import { siteCampaign, siteCampaignInput, tablesToLink } from '../src/site-campaigns.ts'
import type { PersonId } from '../src/people.ts'
import { deleteUserData } from '../src/privacy/delete.ts'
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
const seated: string[] = []
/** Whether the site has a campaign on the table already, linked there by hand. */
let holds = false
/** Whether it has several. */
let several = false
/** Whether the site can't say. */
let mute = false
/** Whether the site can't be reached to link one. */
let away = false
/** Whether the site fails to seat anybody. */
let full = false
/** Why the site won't link one, if it won't. */
let refusal: string | undefined
const sites = (): Env =>
  ({
    ...env,
    SALVAGEUNION: {
      adopt: async (input: unknown) => {
        if (away) throw new Error('away')
        if (refusal !== undefined) return { ok: false, refusal }
        asked.push(input)
        return { ok: true, url: 'https://salvageunion.io/campaigns/g-9' }
      },
      seated: async () => {
        if (mute) throw new Error('mute')
        if (several) return { seated: false, gm: null, several }
        return { seated: false, gm: holds || asked.length > 0 ? GM : null }
      },
      linked: async () => {
        if (mute) throw new Error('mute')
        return holds
      },
      seat: async (input: { discordId: string }) => {
        if (full) throw new Error('down')
        seated.push(input.discordId)
        return { ok: true }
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
  seated.length = 0
  holds = false
  several = false
  mute = false
  away = false
  full = false
  refusal = undefined
  for (const table of [
    'jobs',
    'signups',
    'site_gone',
    'site_renames',
    'site_stops',
    'stop_signs',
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
  await env.DB.prepare('DELETE FROM users WHERE discord_id = ?1 OR discord_user_id IN (?1, ?2)')
    .bind(GM, OTHER)
    .run()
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
      { accountId: `acc-${GM}`, discordId: GM, gameId: 'g-9', kithCampaignId: campaignId }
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
    // The site hears so before it makes anything, by asking what they could link.
    expect((await post(undefined, 'account:nobody', 'GET')).status).toBe(403)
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
    // What they could link is refused, so a site can have them sign in first.
    expect((await post(undefined, GM, 'GET')).status).toBe(403)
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
    expect((await post(undefined, GM, 'PUT')).status).toBe(404)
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

describe('a table the GM already has on Kith', () => {
  /** A signed-in GM with a table of their own, and whatever it is besides. */
  async function table(id: string, more: Partial<typeof schema.campaigns.$inferInsert> = {}) {
    for (const [who, token] of [
      [GM, 't-gm'],
      [OTHER, 't-other']
    ] as const)
      await db(env)
        .insert(schema.users)
        .values({ ...bothIds(who), username: `u${who.slice(0, 3)}`, feedToken: token })
        .onConflictDoNothing()
    await db(env)
      .insert(schema.signInAccounts)
      .values({ accountId: `acc-${GM}`, discordId: GM, createdAt: AT, updatedAt: AT })
      .onConflictDoNothing()
    await db(env)
      .insert(schema.campaigns)
      .values({
        id,
        name: `Table ${id}`,
        kind: 'run',
        state: 'RUNNING',
        visibility: 'members',
        ...more
      })
    await db(env).insert(schema.campaignMembers).values({ campaignId: id, userId: GM, role: 'gm' })
  }
  const offered = async () => (await tablesToLink(env, GM)).map(t => t.campaignId)

  it('is offered to its GM alone, and never one ended, a test or on a site already', async () => {
    await table('mine')
    await table('over', { state: 'CONCLUDED' })
    await table('testing', { staging: 1 })
    await table('on-site')
    await db(env).insert(schema.links).values({
      id: 'l-1',
      targetType: 'campaign',
      targetId: 'on-site',
      label: 'Play here',
      url: 'https://duality.town/campaigns/x',
      kind: 'vtt'
    })
    await siteCampaign(env, 'duality-town', GM, { siteCampaignId: 'd-1', name: 'Made there' })
    expect(await offered()).toEqual(['mine'])
    expect(await tablesToLink(env, OTHER)).toEqual([])
    const res = await post(undefined, GM, 'GET')
    expect(await res.json()).toEqual({ campaigns: [{ campaignId: 'mine', name: 'Table mine' }] })
  })

  it('stands for the campaign once picked: no second table, the site linked, its players seated there', async () => {
    await table('mine')
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'mine', userId: OTHER, role: 'player' })
    const res = await post({ siteCampaignId: 'g-9', name: 'The Salt Road', campaignId: 'mine' })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ campaignId: 'mine' })
    expect(asked).toEqual([
      { accountId: `acc-${GM}`, discordId: GM, gameId: 'g-9', kithCampaignId: 'mine' }
    ])
    await drainJobs(sites())
    expect(seated).toEqual([OTHER])
    expect(await db(env).select().from(schema.campaigns).all()).toHaveLength(1)
    expect(await campaign('mine')).toMatchObject({ name: 'Table mine', visibility: 'members' })
    expect(await offered()).toEqual([])
    // Asked again it answers the same; for another campaign it is taken.
    const again = await post({ siteCampaignId: 'g-9', name: 'The Salt Road', campaignId: 'mine' })
    expect(again.status).toBe(200)
    const taken = await post({ siteCampaignId: 'g-10', name: 'Another', campaignId: 'mine' })
    expect(taken.status).toBe(409)
  })

  it('is still offered with a link to another page on a site', async () => {
    await table('mine')
    await db(env).insert(schema.links).values({
      id: 'l-2',
      targetType: 'campaign',
      targetId: 'mine',
      label: 'Rules',
      url: 'https://duality.town/rules/',
      kind: 'rules'
    })
    expect(await offered()).toEqual(['mine'])
  })

  it('seats its players when a site that was away links it later', async () => {
    await table('mine')
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'mine', userId: OTHER, role: 'player' })
    away = true
    expect((await post({ siteCampaignId: 'g-9', name: 'A', campaignId: 'mine' })).status).toBe(201)
    expect(seated).toEqual([])
    away = false
    await sweepBackports(sites())
    await drainJobs(sites())
    expect(seated).toEqual([OTHER])
  })

  it('asks a site again for a seat it missed, and for whoever signed up while it forms', async () => {
    await table('mine')
    await env.DB.prepare("UPDATE campaigns SET state = 'FORMING' WHERE id = 'mine'").run()
    await db(env)
      .insert(schema.signups)
      .values({ targetType: 'campaign_forming', targetId: 'mine', userId: OTHER, state: 'in' })
    full = true
    expect((await post({ siteCampaignId: 'g-9', name: 'A', campaignId: 'mine' })).status).toBe(201)
    await drainJobs(sites())
    expect(seated).toEqual([])
    full = false
    // The next try, its wait over.
    await env.DB.prepare("UPDATE jobs SET run_at = 0 WHERE kind = 'site.seat'").run()
    await drainJobs(sites())
    expect(seated).toEqual([OTHER])
  })

  it('may be picked again after its site refused it, but not while a site holds it', async () => {
    await table('mine')
    refusal = 'It ended.'
    expect((await post({ siteCampaignId: 'g-9', name: 'A', campaignId: 'mine' })).status).toBe(201)
    // Even for the same campaign there, once the site would take it.
    const again = { siteCampaignId: 'g-9', name: 'A', campaignId: 'mine' }
    expect((await post(again)).status).toBe(201)
    refusal = undefined
    expect(await offered()).toEqual(['mine'])
    mute = true
    const unsure = await post({ siteCampaignId: 'g-10', name: 'B', campaignId: 'mine' })
    expect(unsure.status).toBe(503)
    expect(JSON.stringify(await unsure.json())).toContain('Try again')
    mute = false
    holds = true
    expect((await post({ siteCampaignId: 'g-10', name: 'B', campaignId: 'mine' })).status).toBe(409)
    holds = false
    expect((await post({ siteCampaignId: 'g-10', name: 'B', campaignId: 'mine' })).status).toBe(201)
    expect(await offered()).toEqual([])
  })

  it('is not free while a site has several campaigns on it, nor offered while its GM’s account is off', async () => {
    await table('mine')
    several = true
    expect((await post({ siteCampaignId: 'g-9', name: 'A', campaignId: 'mine' })).status).toBe(409)
    several = false
    await env.DB.prepare("UPDATE campaigns SET off_at = 1 WHERE id = 'mine'").run()
    expect(await offered()).toEqual([])
    expect((await post({ siteCampaignId: 'g-9', name: 'A', campaignId: 'mine' })).status).toBe(409)
  })

  it('keeps its own name, which the site is told, and its GM is no longer asked to conclude it', async () => {
    await table('mine')
    await db(env).insert(schema.siteGone).values({ campaignId: 'mine', site: 'salvageunion' })
    await post({ siteCampaignId: 'g-9', name: 'The Salt Road', campaignId: 'mine' })
    expect(await db(env).select().from(schema.siteGone).all()).toEqual([])
    expect(await db(env).select().from(schema.siteRenames).all()).toEqual([
      { campaignId: 'mine', site: 'salvageunion', name: 'Table mine', triedAt: 0 }
    ])
  })

  it('shows a Stop Sign that is up on the site as it is linked, however old', async () => {
    await table('mine')
    await db(env)
      .insert(schema.stopSigns)
      .values({
        id: 's',
        gameKind: 'campaign',
        gameId: 'mine',
        userId: OTHER,
        createdAt: AT - 9 * 86_400
      })
    await post({ siteCampaignId: 'g-9', name: 'A', campaignId: 'mine' })
    expect(await db(env).select().from(schema.siteStops).all()).toEqual([
      { campaignId: 'mine', site: 'salvageunion', triedAt: 0, asks: 1 }
    ])
  })

  it('is offered again when Kith made the site’s campaign itself and that was deleted', async () => {
    await table('mine')
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'mine', userId: OTHER, role: 'player' })
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO wiki_pages (id, campaign_id, slug, title, kind, version, notes_version, changed_at) VALUES ('p', 'mine', 'npcs', 'NPCs', 'lore', 'v', 'n', 1)"
      ),
      env.DB.prepare(
        "INSERT INTO links (id, target_type, target_id, label, url, kind) VALUES ('l', 'campaign', 'mine', 'SalvageUnion.io', 'https://salvageunion.io/campaigns/g-1', 'vtt')"
      )
    ])
    expect(await offered()).toEqual([])
    await siteCampaignGone(sites(), 'salvageunion', 'mine', GM as PersonId)
    expect(await offered()).toEqual(['mine'])
    await env.DB.prepare('DELETE FROM wiki_pages').run()
  })

  it('is asked about, never deleted, when its campaign on the site goes and nobody has played', async () => {
    await table('mine')
    await post({ siteCampaignId: 'g-9', name: 'A', campaignId: 'mine' })
    const said = await siteCampaignGone(sites(), 'salvageunion', 'mine', GM as PersonId)
    expect(said).toEqual({ outcome: 'asked' })
    expect(await campaign('mine')).toBeDefined()
  })

  it('answers the same pick asked twice at once as done, not taken', async () => {
    await table('mine')
    const ask = { siteCampaignId: 'g-9', name: 'A', campaignId: 'mine' }
    const answers = await Promise.all([post(ask), post(ask), post(ask)])
    expect(answers.map(res => res.status).sort()).toEqual([200, 200, 201])
  })

  it('is free again once kept, when its site could not say as its campaign went', async () => {
    await table('mine')
    await post({ siteCampaignId: 'g-9', name: 'A', campaignId: 'mine' })
    mute = true
    await siteCampaignGone(sites(), 'salvageunion', 'mine', GM as PersonId)
    expect(await answerGone(sites(), 'mine', GM as PersonId, false)).toBe(true)
    const again = async () => {
      await env.DB.prepare("UPDATE jobs SET run_at = 0 WHERE kind = 'site.let-go'").run()
      await drainJobs(sites())
    }
    await again()
    expect(await offered()).toEqual([])
    mute = false
    await again()
    expect(await offered()).toEqual(['mine'])
  })

  it('is free again when somebody else deleted its campaign on the site', async () => {
    await table('mine')
    await post({ siteCampaignId: 'g-9', name: 'A', campaignId: 'mine' })
    const said = await siteCampaignGone(sites(), 'salvageunion', 'mine', OTHER as PersonId)
    expect(said).toEqual({ outcome: 'kept' })
    await env.DB.prepare("UPDATE jobs SET run_at = 0 WHERE kind = 'site.let-go'").run()
    await drainJobs(sites())
    expect(await offered()).toEqual(['mine'])
  })

  it('is free again when its campaign went while it was still being linked', async () => {
    await table('mine')
    away = true
    await post({ siteCampaignId: 'g-9', name: 'A', campaignId: 'mine' })
    await siteCampaignGone(sites(), 'salvageunion', 'mine', GM as PersonId)
    away = false
    await sweepBackports(sites())
    expect(await offered()).toEqual([])
    await env.DB.prepare("UPDATE jobs SET run_at = 0 WHERE kind = 'site.let-go'").run()
    await drainJobs(sites())
    expect(await offered()).toEqual(['mine'])
  })

  it('gives way to a new one, asked for after its site refused it', async () => {
    await table('mine')
    refusal = 'That campaign is over.'
    await post({ siteCampaignId: 'g-9', name: 'A', campaignId: 'mine' })
    refusal = undefined
    const res = await post({ siteCampaignId: 'g-9', name: 'A' })
    expect(res.status).toBe(201)
    expect(((await res.json()) as { campaignId: string }).campaignId).not.toBe('mine')
    expect(await offered()).toEqual(['mine'])
  })

  it('adds nobody from an old signup once it has started', async () => {
    await table('mine')
    await env.DB.prepare("UPDATE campaigns SET state = 'RUNNING' WHERE id = 'mine'").run()
    await db(env)
      .insert(schema.signups)
      .values({ targetType: 'campaign_forming', targetId: 'mine', userId: OTHER, state: 'in' })
    await post({ siteCampaignId: 'g-9', name: 'A', campaignId: 'mine' })
    expect(await db(env).select().from(schema.jobs).all()).toEqual([])
  })

  it('is offered again once its campaign on the site was deleted and it was kept', async () => {
    await table('mine')
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'mine', userId: OTHER, role: 'player' })
    await env.DB.prepare(
      "INSERT INTO wiki_pages (id, campaign_id, slug, title, kind, version, notes_version, changed_at) VALUES ('p', 'mine', 'npcs', 'NPCs', 'lore', 'v', 'n', 1)"
    ).run()
    await post({ siteCampaignId: 'g-9', name: 'A', campaignId: 'mine' })
    expect(await offered()).toEqual([])
    const [gm] = await db(env).select().from(schema.siteBackports).all()
    const gone = () => siteCampaignGone(sites(), 'salvageunion', 'mine', gm?.gmUserId as PersonId)
    // One the site has on it still, or since, is nobody's to let go of.
    holds = true
    expect(await gone()).toEqual({ outcome: 'asked' })
    expect(await db(env).select().from(schema.siteBackports).all()).toHaveLength(1)
    holds = false
    expect(await gone()).toEqual({ outcome: 'asked' })
    expect(await db(env).select().from(schema.links).all()).toEqual([])
    expect(await offered()).toEqual(['mine'])
    await env.DB.prepare('DELETE FROM wiki_pages').run()
  })

  it('is never passed over in silence for a table the campaign already has', async () => {
    await table('mine')
    await post({ siteCampaignId: 'g-9', name: 'A' })
    const res = await post({ siteCampaignId: 'g-9', name: 'A', campaignId: 'mine' })
    expect(res.status).toBe(409)
  })

  it('is found and linked for a GM kept by a permanent id, named by their Discord id', async () => {
    const id = await ensureUser(env, GM)
    expect(id).not.toBe(GM)
    await db(env)
      .insert(schema.signInAccounts)
      .values({ accountId: `acc-${GM}`, discordId: GM, createdAt: AT, updatedAt: AT })
    await db(env)
      .insert(schema.campaigns)
      .values({ id: 'mine', name: 'Mine', kind: 'run', state: 'FORMING' })
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'mine', userId: id, role: 'gm' })
    // Deleted, until they sign in again.
    await env.DB.prepare('UPDATE users SET off_at = 1 WHERE discord_id = ?').bind(id).run()
    expect((await post(undefined, GM, 'GET')).status).toBe(403)
    await env.DB.prepare('UPDATE users SET off_at = NULL WHERE discord_id = ?').bind(id).run()
    const list = await post(undefined, GM, 'GET')
    expect(await list.json()).toEqual({ campaigns: [{ campaignId: 'mine', name: 'Mine' }] })
    const res = await post({ siteCampaignId: 'g-9', name: 'A', campaignId: 'mine' })
    expect(res.status).toBe(201)
    expect(asked).toHaveLength(1)
  })

  it('is refused to somebody who does not run it, and to an id no table has', async () => {
    await table('mine')
    for (const [viewer, campaignId] of [
      [OTHER, 'mine'],
      [GM, 'nothing']
    ] as const) {
      const res = await post({ siteCampaignId: 'g-9', name: 'A', campaignId }, viewer)
      expect(res.status).toBe(409)
    }
    expect((await post({ siteCampaignId: 'g-9', name: 'A', campaignId: 'a b' })).status).toBe(400)
    expect(await db(env).select().from(schema.siteBackports).all()).toEqual([])
  })

  it('outlives its GM’s data: a picked table is never taken for one nobody saw', async () => {
    await table('mine')
    await siteCampaign(sites(), 'salvageunion', GM, {
      siteCampaignId: 'g-9',
      name: 'A',
      campaignId: 'mine'
    })
    await deleteUserData(env, GM)
    expect(await campaign('mine')).toBeDefined()
  })
})
