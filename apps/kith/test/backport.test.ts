import { usersToWrite } from '../src/db/people-tables.ts'
import { env } from 'cloudflare:test'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { bringOnto, sweepBackports } from '../src/sites/backport.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { db, schema } from '../src/db/index.ts'
import type { Env } from '../src/env.ts'
import { bothIds } from './rows.ts'

/**
 * The game sites' campaigns brought onto Kith (`src/sites/backport.ts`): a table
 * waits, unlinked, until its GM signs in, then the site is asked to link it.
 */

const GM = '111111111111111111'
const NOW = new Date('2026-12-16T12:00:00Z')
const AT = Math.floor(NOW.getTime() / 1000)

const asked: unknown[] = []
function answering(answer: () => Promise<unknown>) {
  return {
    link: async (ask: { siteCampaignId: string }) => {
      asked.push(ask)
      const said = await answer()
      const { siteCampaignId } = ask
      return said === null
        ? null
        : { siteCampaignId, takes: null, players: [], ...(said as object) }
    }
  } as never
}

function withSites(sites: Partial<Pick<Env, 'SALVAGEUNION' | 'DUALITY_TOWN'>>): Env {
  return { ...env, SALVAGEUNION: undefined, DUALITY_TOWN: undefined, ...sites } as Env
}

async function signIn(discordId: string) {
  await db(env)
    .insert(schema.signInAccounts)
    .values({ accountId: `acc-${discordId}`, discordId, createdAt: AT, updatedAt: AT })
}

async function backport(
  site: 'salvageunion' | 'duality-town',
  siteCampaignId: string,
  campaignId: string
) {
  await db(env).insert(schema.campaigns).values({
    id: campaignId,
    name: campaignId,
    kind: 'run',
    circleId: FIRST_CIRCLE_ID,
    state: 'FORMING',
    visibility: 'organisers'
  })
  await db(env)
    .insert(schema.siteBackports)
    .values({ site, siteCampaignId, campaignId, gmUserId: GM })
}

async function row(siteCampaignId: string) {
  return db(env)
    .select()
    .from(schema.siteBackports)
    .where(eq(schema.siteBackports.siteCampaignId, siteCampaignId))
    .get()
}

beforeEach(async () => {
  asked.length = 0
  for (const table of [
    'site_backports',
    'links',
    'audit_log',
    'campaign_members',
    'campaigns',
    'sign_in_sessions',
    'sign_in_accounts',
    'users'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await db(env)
    .insert(usersToWrite)
    .values({ ...bothIds(GM), username: 'gm', feedToken: 't-gm' })
})

describe('bringing a back-ported campaign onto its site', () => {
  it('asks nothing of the sites until its GM has signed in', async () => {
    await backport('salvageunion', 'g-1', 'union-crawl')
    const sites = withSites({
      SALVAGEUNION: answering(async () => ({
        ok: true,
        url: 'https://salvageunion.io/campaigns/g-1'
      }))
    })
    await bringOnto(sites, GM, NOW)
    await sweepBackports(sites, NOW)
    expect(asked).toEqual([])
    expect((await row('g-1'))?.state).toBe('waiting')
  })

  it('links it once they have: the site page is a link and they are its GM', async () => {
    await backport('salvageunion', 'g-1', 'union-crawl')
    await backport('duality-town', 'c-1', 'the-hollow')
    await signIn(GM)
    const sites = withSites({
      SALVAGEUNION: answering(async () => ({
        ok: true,
        url: 'https://salvageunion.io/campaigns/g-1'
      })),
      DUALITY_TOWN: answering(async () => ({
        ok: true,
        url: 'https://duality.town/campaigns/g/c-1/'
      }))
    })
    await bringOnto(sites, GM, NOW)

    const gm = { accountId: `acc-${GM}`, discordId: GM }
    expect(asked).toMatchObject([
      { siteCampaignId: 'g-1', kithCampaignId: 'union-crawl', gm },
      { siteCampaignId: 'c-1', kithCampaignId: 'the-hollow', gm }
    ])
    expect(await row('g-1')).toMatchObject({ state: 'linked', settledAt: AT })
    expect(await row('c-1')).toMatchObject({ state: 'linked', settledAt: AT })
    const links = await db(env).select().from(schema.links).all()
    expect(links.map(l => [l.targetId, l.url, l.kind]).sort()).toEqual([
      ['the-hollow', 'https://duality.town/campaigns/g/c-1/', 'vtt'],
      ['union-crawl', 'https://salvageunion.io/campaigns/g-1', 'vtt']
    ])
    const gms = await db(env).select().from(schema.campaignMembers).all()
    expect(gms.map(m => [m.campaignId, m.userId, m.role]).sort()).toEqual([
      ['the-hollow', GM, 'gm'],
      ['union-crawl', GM, 'gm']
    ])

    // Out of sight until they signed in; theirs to show now.
    const shown = await db(env).select().from(schema.campaigns).all()
    expect(shown.map(c => c.visibility)).toEqual(['members', 'members'])

    // Settled: a later sign-in asks again of nothing.
    asked.length = 0
    await bringOnto(sites, GM, NOW)
    expect(asked).toEqual([])
  })

  it('keeps a refusal, and the campaign stays theirs unlinked', async () => {
    await backport('salvageunion', 'g-1', 'union-crawl')
    await signIn(GM)
    const sites = withSites({
      SALVAGEUNION: answering(async () => ({ ok: false, refusal: 'That Game has ended' }))
    })
    await bringOnto(sites, GM, NOW)
    expect(await row('g-1')).toMatchObject({
      state: 'refused',
      refusal: 'That Game has ended',
      settledAt: AT
    })
    expect(await db(env).select().from(schema.links).all()).toEqual([])
    // Unlinked, the table is theirs to run all the same.
    const gms = await db(env).select().from(schema.campaignMembers).all()
    expect(gms.map(m => [m.campaignId, m.userId, m.role])).toEqual([['union-crawl', GM, 'gm']])
  })

  it.each([
    ['a page that is not https', { ok: true, url: 'http://plain.example/' }],
    ['a refusal with no words', { ok: false }],
    ['nothing at all', null]
  ])('keeps nothing from %s, and asks again later', async (_, said) => {
    await backport('salvageunion', 'g-1', 'union-crawl')
    await signIn(GM)
    await bringOnto(withSites({ SALVAGEUNION: answering(async () => said) }), GM, NOW)
    expect(await row('g-1')).toMatchObject({ state: 'waiting', claimedAt: null })
    expect(await db(env).select().from(schema.links).all()).toEqual([])
  })

  it('leaves it waiting when the site is away, for the hourly sweep to try again', async () => {
    await backport('salvageunion', 'g-1', 'union-crawl')
    await signIn(GM)
    await bringOnto(
      withSites({ SALVAGEUNION: answering(async () => Promise.reject(new Error('down'))) }),
      GM,
      NOW
    )
    expect(await row('g-1')).toMatchObject({ state: 'waiting', claimedAt: null })
    // Signed in, the table is theirs and shown, whatever the site said.
    const [table] = await db(env).select().from(schema.campaigns).all()
    expect(table?.visibility).toBe('members')
    const gms = await db(env).select().from(schema.campaignMembers).all()
    expect(gms.map(m => [m.campaignId, m.userId, m.role])).toEqual([['union-crawl', GM, 'gm']])
    // Not bound at all is away too.
    await bringOnto(withSites({}), GM, NOW)
    expect(await row('g-1')).toMatchObject({ state: 'waiting', claimedAt: null })

    await sweepBackports(
      withSites({
        SALVAGEUNION: answering(async () => ({
          ok: true,
          url: 'https://salvageunion.io/campaigns/g-1'
        }))
      }),
      NOW
    )
    expect((await row('g-1'))?.state).toBe('linked')
  })

  it('asks once while another try holds the row, and again once that try is stale', async () => {
    await backport('salvageunion', 'g-1', 'union-crawl')
    await signIn(GM)
    await env.DB.prepare('UPDATE site_backports SET claimed_at = ?')
      .bind(AT - 60)
      .run()
    const sites = withSites({
      SALVAGEUNION: answering(async () => ({
        ok: true,
        url: 'https://salvageunion.io/campaigns/g-1'
      }))
    })
    await bringOnto(sites, GM, NOW)
    expect(asked).toEqual([])

    await env.DB.prepare('UPDATE site_backports SET claimed_at = ?')
      .bind(AT - 11 * 60)
      .run()
    await bringOnto(sites, GM, NOW)
    expect(asked).toHaveLength(1)
    expect((await row('g-1'))?.state).toBe('linked')
  })

  it('changes nothing for a try that lost its claim while the site answered', async () => {
    await backport('salvageunion', 'g-1', 'union-crawl')
    await signIn(GM)
    const sites = withSites({
      SALVAGEUNION: answering(async () => {
        // Another try took the row up meanwhile.
        await env.DB.prepare('UPDATE site_backports SET claimed_at = ?')
          .bind(AT + 1)
          .run()
        return { ok: true, url: 'https://salvageunion.io/campaigns/g-1' }
      })
    })
    await bringOnto(sites, GM, NOW)
    expect(await row('g-1')).toMatchObject({ state: 'waiting', claimedAt: AT + 1 })
    expect(await db(env).select().from(schema.links).all()).toEqual([])
  })

  it('makes the campaigns theirs once: what they do with them after stands', async () => {
    await backport('salvageunion', 'g-1', 'union-crawl')
    await signIn(GM)
    await bringOnto(withSites({}), GM, NOW)
    expect(await row('g-1')).toMatchObject({ state: 'waiting', uncoveredAt: AT })
    // They hide it again and hand it on; the site is still away.
    await env.DB.prepare("UPDATE campaigns SET visibility = 'organisers'").run()
    await env.DB.prepare("UPDATE campaign_members SET role = 'player'").run()
    await sweepBackports(withSites({}), NOW)
    const [table] = await db(env).select().from(schema.campaigns).all()
    expect(table?.visibility).toBe('organisers')
    const [seat] = await db(env).select().from(schema.campaignMembers).all()
    expect(seat?.role).toBe('player')
  })

  it('settles a campaign id no site takes as refused, without asking', async () => {
    const long = 'a'.repeat(70)
    await backport('salvageunion', 'g-1', long)
    await signIn(GM)
    await bringOnto(
      withSites({ SALVAGEUNION: answering(async () => ({ ok: true, url: 'https://x.example/' })) }),
      GM,
      NOW
    )
    expect(asked).toEqual([])
    expect(await row('g-1')).toMatchObject({ state: 'refused', settledAt: AT })
  })

  it('never throws into a sign-in', async () => {
    await backport('salvageunion', 'g-1', 'union-crawl')
    await signIn(GM)
    const broken = { ...withSites({}), DB: undefined } as unknown as Env
    await expect(bringOnto(broken, GM, NOW)).resolves.toBeUndefined()
  })
})
