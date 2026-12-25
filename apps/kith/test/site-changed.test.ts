import { myCampaigns } from '../src/circles/own.ts'
import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { updateCampaign } from '../src/campaigns/write.ts'
import type { Env } from '../src/env.ts'
import { gatewayFetch, VIEWER_HEADER } from '../src/gateway/index.ts'
import { tellRenames } from '../src/site-changed.ts'
import { makeGm } from './gm.ts'
import { addCampaign, addMember, addPerson } from './rows.ts'

const GM = '111111111111111111'
const PLAYER = '222222222222222222'
const STRANGER = '333333333333333333'
const NOW = new Date('2026-12-22T12:00:00Z')

/** The other site: not answering `renamed`, and by default with nothing linked. */
let other: ReturnType<typeof vi.fn>
const away = async () => {
  throw new Error('away')
}
let renamed: ReturnType<typeof vi.fn>
const bindings = () =>
  ({
    ...env,
    SALVAGEUNION: { renamed },
    DUALITY_TOWN: { renamed: away, seated: other }
  }) as unknown as Env

const nameOf = async (id = 'mine') =>
  (
    await env.DB.prepare('SELECT name FROM campaigns WHERE id = ?')
      .bind(id)
      .first<{ name: string }>()
  )?.name
const roles = async () =>
  Object.fromEntries(
    (
      await env.DB.prepare(
        "SELECT user_id, role FROM campaign_members WHERE campaign_id = 'mine'"
      ).all<{ user_id: string; role: string }>()
    ).results.map(row => [row.user_id, row.role])
  )

const standsFor = (gm: string, uncovered: number | null) =>
  env.DB.prepare(
    `INSERT INTO site_backports (site, site_campaign_id, campaign_id, gm_user_id, uncovered_at)
     VALUES ('salvageunion', 'g1', 'mine', ?, ?)`
  )
    .bind(gm, uncovered)
    .run()

const changed = async (body: Record<string, unknown>, viewer = GM) => {
  const ctx = createExecutionContext()
  const res = await gatewayFetch(
    new Request('https://kith/v1/site-campaign-changed', {
      method: 'POST',
      headers: { [VIEWER_HEADER]: viewer },
      body: JSON.stringify(body)
    }),
    bindings(),
    ctx,
    { site: 'salvageunion' }
  )
  await waitOnExecutionContext(ctx)
  return res.ok ? ((await res.json()) as { outcome: string }).outcome : res.status
}

beforeEach(async () => {
  other = vi.fn(async () => ({ seated: false, gm: null }))
  renamed = vi.fn(async () => ({ ok: true }))
  for (const table of [
    'site_backports',
    'site_renames',
    'audit_log',
    'campaign_members',
    'campaigns',
    'games',
    'circles',
    'users'
  ])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await makeGm(env, null)
  await addPerson(GM, 'Ada')
  await addPerson(PLAYER, 'Bo')
  await addCampaign('mine')
  await addMember('mine', GM, { role: 'gm' })
  await addMember('mine', PLAYER)
})

describe('a campaign changed on its game site', () => {
  it('takes the new name of a linked campaign from its GM', async () => {
    expect(await changed({ siteCampaignId: 'g9', campaignId: 'mine', name: ' New ' })).toBe(
      'changed'
    )
    expect(await nameOf()).toBe('New')
  })

  it('takes it for the campaign that stands for the site’s, linked or not', async () => {
    await env.DB.prepare('DELETE FROM campaign_members').run()
    await standsFor(GM, null)
    expect(await changed({ siteCampaignId: 'g1', name: 'New' })).toBe('changed')
    expect(await nameOf()).toBe('New')
  })

  it('changes nothing for anybody who does not run it, or a campaign Kith has none for', async () => {
    const before = await nameOf()
    await standsFor(GM, 1)
    expect(await changed({ siteCampaignId: 'g1', name: 'New' }, PLAYER)).toBe('none')
    expect(await changed({ siteCampaignId: 'g2', name: 'New' })).toBe('none')
    expect(await changed({ siteCampaignId: 'g2', campaignId: 'gone', name: 'New' })).toBe('none')
    expect(await nameOf()).toBe(before)
  })

  it('refuses what is not a change', async () => {
    expect(await changed({ name: 'New' })).toBe(400)
    expect(await changed({ siteCampaignId: 'g1', name: ' ' })).toBe(400)
    expect(await changed({ siteCampaignId: 'g1', gm: 'Bo' })).toBe(400)
    expect(await changed({ siteCampaignId: 'g1', campaignId: 'not one' })).toBe(400)
  })

  it('hands it to another GM, the one before a player', async () => {
    await standsFor(GM, 1)
    await env.DB.prepare(
      "INSERT INTO signups (target_type, target_id, user_id, state, character_name) VALUES ('campaign_forming', 'mine', ?, 'in', 'Wren')"
    )
      .bind(GM)
      .run()
    expect(await changed({ siteCampaignId: 'g1', campaignId: 'mine', gm: PLAYER })).toBe('changed')
    expect(await roles()).toEqual({ [GM]: 'player', [PLAYER]: 'gm' })
    // Who they said they play as they signed up.
    const seat = env.DB.prepare('SELECT character_name FROM campaign_members WHERE user_id = ?')
    expect(await seat.bind(GM).first('character_name')).toBe('Wren')
    const row = await env.DB.prepare('SELECT gm_user_id FROM site_backports').first()
    expect(row).toEqual({ gm_user_id: PLAYER })
  })

  it('takes nothing from a GM Kith took off since, whatever the site still says', async () => {
    await standsFor(GM, 1)
    await env.DB.prepare('UPDATE circles SET owner_user_id = NULL').run()
    await env.DB.prepare("UPDATE campaign_members SET role = 'player'").run()
    expect(await changed({ siteCampaignId: 'g1', name: 'New', gm: PLAYER })).toBe('none')
    expect(await roles()).toEqual({ [GM]: 'player', [PLAYER]: 'player' })
  })

  it('leaves the old GM’s own circle for the new one’s, its clock too, who runs it from then', async () => {
    await env.DB.prepare(
      "INSERT INTO circles (id, name, slug, owner_user_id) VALUES ('ada', 'My campaigns', 'tables-ada', ?)"
    )
      .bind(GM)
      .run()
    await env.DB.prepare(
      `INSERT INTO circle_settings (circle_id, key, value) VALUES ('ada', 'timezone', '"America/New_York"'),
         ('ada', 'discord.admin_user_id', '"${GM}"')`
    ).run()
    await env.DB.prepare("UPDATE campaigns SET circle_id = 'ada'").run()
    await standsFor(GM, 1)
    expect(await changed({ siteCampaignId: 'g1', gm: PLAYER })).toBe('changed')
    const circle = await env.DB.prepare(
      'SELECT ci.owner_user_id AS owner FROM campaigns c JOIN circles ci ON ci.id = c.circle_id'
    ).first()
    expect(circle).toEqual({ owner: PLAYER })
    const zone = await env.DB.prepare(
      "SELECT key, value FROM circle_settings WHERE circle_id != 'ada'"
    ).all()
    expect(zone.results).toEqual([{ key: 'timezone', value: '"America/New_York"' }])
    // Not where the campaigns they make themselves will go.
    expect(await myCampaigns(env, PLAYER, 'salvageunion')).not.toBe(
      await env.DB.prepare('SELECT circle_id FROM campaigns').first('circle_id')
    )
    expect(await changed({ siteCampaignId: 'g1', name: 'Mine still' })).toBe('none')
    expect(await changed({ siteCampaignId: 'g1', name: 'Theirs' }, PLAYER)).toBe('changed')
  })

  it('leaves the circle of somebody who is not the one handing it on', async () => {
    await env.DB.prepare(
      "INSERT INTO circles (id, name, slug, owner_user_id) VALUES ('bo', 'My campaigns', 'tables-bo', ?)"
    )
      .bind(PLAYER)
      .run()
    await env.DB.prepare("UPDATE campaigns SET circle_id = 'bo'").run()
    expect(await changed({ siteCampaignId: 'g9', campaignId: 'mine', gm: STRANGER })).toBe(
      'changed'
    )
    expect(await env.DB.prepare('SELECT circle_id FROM campaigns').first()).toEqual({
      circle_id: 'bo'
    })
  })

  it('gives it a circle of its own where theirs is set otherwise, its old GM a player of it', async () => {
    // Run by the owner of its circle alone: on no roster.
    await env.DB.prepare('DELETE FROM campaign_members WHERE user_id = ?').bind(GM).run()
    for (const [id, owner] of [
      ['ada', GM],
      ['bo', PLAYER]
    ])
      await env.DB.prepare(
        "INSERT INTO circles (id, name, slug, owner_user_id) VALUES (?1, 'My campaigns', 'tables-' || ?1, ?2)"
      )
        .bind(id, owner)
        .run()
    await addCampaign('theirs')
    await env.DB.batch([
      env.DB.prepare("UPDATE campaigns SET circle_id = iif(id = 'mine', 'ada', 'bo')"),
      env.DB.prepare(
        `INSERT INTO circle_settings (circle_id, key, value) VALUES ('ada', 'timezone', '"America/New_York"')`
      ),
      env.DB.prepare(
        "INSERT INTO games (id, circle_id, name, default_duration_minutes) VALUES ('lanterns', 'ada', 'Lanterns', 200)"
      ),
      env.DB.prepare("UPDATE campaigns SET game_id = 'lanterns' WHERE id = 'mine'")
    ])
    expect(await changed({ siteCampaignId: 'g9', campaignId: 'mine', gm: PLAYER })).toBe('changed')
    const circle = await env.DB.prepare(
      `SELECT ci.id, ci.owner_user_id AS owner, s.value AS zone FROM campaigns c
       JOIN circles ci ON ci.id = c.circle_id LEFT JOIN circle_settings s ON s.circle_id = ci.id
       WHERE c.id = 'mine'`
    ).first<{ id: string }>()
    expect(circle).toMatchObject({ owner: PLAYER, zone: '"America/New_York"' })
    expect(circle?.id).not.toBe('bo')
    // The game it plays is in the new circle too, for its new GM to change.
    expect(
      await env.DB.prepare(
        `SELECT g.name, g.default_duration_minutes AS minutes, g.circle_id = c.circle_id AS there
         FROM campaigns c JOIN games g ON g.id = c.game_id WHERE c.id = 'mine'`
      ).first()
    ).toEqual({ name: 'Lanterns', minutes: 200, there: 1 })

    // Another handed on after it joins it there, and shares the game.
    await addCampaign('next')
    await env.DB.prepare(
      "UPDATE campaigns SET circle_id = 'ada', game_id = 'lanterns' WHERE id = 'next'"
    ).run()
    expect(await changed({ siteCampaignId: 'g8', campaignId: 'next', gm: PLAYER })).toBe('changed')
    expect(
      await env.DB.prepare(
        `SELECT count(DISTINCT circle_id) AS circles, count(DISTINCT game_id) AS games
         FROM campaigns WHERE id IN ('mine', 'next')`
      ).first()
    ).toEqual({ circles: 1, games: 1 })
    expect(await roles()).toEqual({ [GM]: 'player', [PLAYER]: 'gm' })
  })

  it('changes nothing for one linked here before and since taken off, though made for it', async () => {
    const before = await nameOf()
    await standsFor(GM, 1)
    await env.DB.prepare("UPDATE site_backports SET state = 'linked'").run()
    expect(await changed({ siteCampaignId: 'g1', name: 'New', gm: PLAYER })).toBe('none')
    expect(await nameOf()).toBe(before)
  })

  it('refuses a new GM for one linked on another game site too, changing nothing', async () => {
    const before = await nameOf()
    other.mockResolvedValue({ seated: false, gm: GM })
    expect(
      await changed({ siteCampaignId: 'g9', campaignId: 'mine', name: 'New', gm: PLAYER })
    ).toBe('elsewhere')
    // Several there, so it can name no one GM.
    other.mockResolvedValue({ seated: false, gm: null, several: true })
    expect(await changed({ siteCampaignId: 'g9', campaignId: 'mine', gm: PLAYER })).toBe(
      'elsewhere'
    )
    other.mockRejectedValue(new Error('away'))
    expect(await changed({ siteCampaignId: 'g9', campaignId: 'mine', gm: PLAYER })).toBe('later')
    expect(await nameOf()).toBe(before)
    expect(await roles()).toEqual({ [GM]: 'gm', [PLAYER]: 'player' })
    expect(await changed({ siteCampaignId: 'g9', campaignId: 'mine', name: 'New' })).toBe('changed')
  })

  it('refuses one the other site is still to link, and a new GM who switched their account off', async () => {
    await env.DB.prepare(
      `INSERT INTO site_backports (site, site_campaign_id, campaign_id, gm_user_id, uncovered_at)
       VALUES ('duality-town', 'd1', 'mine', ?, 1)`
    )
      .bind(GM)
      .run()
    const hand = { siteCampaignId: 'g9', campaignId: 'mine', gm: PLAYER }
    expect(await changed(hand)).toBe('elsewhere')
    await env.DB.prepare('DELETE FROM site_backports').run()
    await env.DB.prepare('UPDATE users SET off_at = 1 WHERE discord_id = ?').bind(PLAYER).run()
    expect(await changed(hand)).toBe('unknown-gm')
    expect(await roles()).toEqual({ [GM]: 'gm', [PLAYER]: 'player' })
  })

  it('holds one not linked yet, so the site is not asked before it has the new GM', async () => {
    await standsFor(GM, 1)
    await changed({ siteCampaignId: 'g1', gm: PLAYER })
    const row = await env.DB.prepare('SELECT claimed_at FROM site_backports').first<{
      claimed_at: number | null
    }>()
    expect(row?.claimed_at).toBeGreaterThan(0)
  })

  it('takes a rename from a GM Kith has never met', async () => {
    await env.DB.prepare('DELETE FROM campaign_members').run()
    await standsFor(STRANGER, null)
    expect(await changed({ siteCampaignId: 'g1', name: 'New', gm: STRANGER }, STRANGER)).toBe(
      'changed'
    )
    expect(await nameOf()).toBe('New')
  })

  it('hands on one still hidden without seating anybody', async () => {
    await env.DB.prepare('DELETE FROM campaign_members').run()
    await standsFor(GM, null)
    expect(await changed({ siteCampaignId: 'g1', gm: STRANGER })).toBe('changed')
    expect(await roles()).toEqual({})
    const { gm_user_id } = (await env.DB.prepare('SELECT gm_user_id FROM site_backports').first<{
      gm_user_id: string
    }>())!
    const gm = await env.DB.prepare('SELECT discord_user_id FROM users WHERE discord_id = ?')
      .bind(gm_user_id)
      .first()
    expect(gm).toEqual({ discord_user_id: STRANGER })
  })

  it('is shown at once to a new GM who signs in to Kith, though its old one switched off', async () => {
    await env.DB.prepare('DELETE FROM campaign_members').run()
    await standsFor(GM, null)
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET off_at = 1 WHERE discord_id = ?').bind(GM),
      env.DB.prepare('UPDATE campaigns SET off_at = 1'),
      env.DB.prepare(
        `INSERT INTO sign_in_accounts (account_id, discord_id, name, created_at, updated_at) VALUES ('acc-bo', ?, 'Bo', 1, 1)`
      ).bind(PLAYER)
    ])
    expect(await changed({ siteCampaignId: 'g1', gm: PLAYER })).toBe('changed')
    expect(await env.DB.prepare('SELECT off_at FROM campaigns').first('off_at')).toBeNull()
    expect(await roles()).toEqual({ [PLAYER]: 'gm' })
    await env.DB.prepare("DELETE FROM sign_in_accounts WHERE account_id = 'acc-bo'").run()
  })

  it('does not hand on one another ask has handed on meanwhile, and asks to try again', async () => {
    // Bo is named first; the correction to somebody else lands while the other site is asked.
    other.mockImplementationOnce(async () => {
      expect(await changed({ siteCampaignId: 'g9', campaignId: 'mine', gm: STRANGER })).toBe(
        'changed'
      )
      return { seated: false, gm: null }
    })
    const before = await roles()
    expect(
      await changed({ siteCampaignId: 'g9', campaignId: 'mine', name: 'New', gm: PLAYER })
    ).toBe('later')
    const after = await roles()
    expect(before[PLAYER]).toBe('player')
    expect(after[PLAYER]).toBe('player')
    expect(Object.values(after).filter(role => role === 'gm')).toHaveLength(1)
  })

  it('changes nothing for a new GM Kith has no account for', async () => {
    const before = await nameOf()
    expect(
      await changed({
        siteCampaignId: 'g1',
        campaignId: 'mine',
        name: 'New',
        gm: 'account:nobody'
      })
    ).toBe('unknown-gm')
    expect(await nameOf()).toBe(before)
  })
})

describe('a campaign renamed here', () => {
  const waiting = async () => (await env.DB.prepare('SELECT * FROM site_renames').all()).results

  it('is told to the sites once', async () => {
    await updateCampaign(env, 'mine', { name: 'New' }, GM)
    await tellRenames(bindings(), NOW)
    expect(renamed.mock.calls).toEqual([[{ kithCampaignId: 'mine', name: 'New' }]])
    await tellRenames(bindings(), new Date(NOW.getTime() + 3_600_000))
    expect(renamed).toHaveBeenCalledTimes(1)
    // The site unbound here is still to be told.
    expect(await waiting()).toMatchObject([{ site: 'duality-town', name: 'New' }])
  })

  it('is told only once linked there', async () => {
    await standsFor(GM, 1)
    await updateCampaign(env, 'mine', { name: 'New' }, GM)
    await tellRenames(bindings(), NOW)
    expect(renamed).not.toHaveBeenCalled()
    await env.DB.prepare("UPDATE site_backports SET state = 'linked'").run()
    await tellRenames(bindings(), NOW)
    expect(renamed).toHaveBeenCalledTimes(1)
  })

  it('is told again until the site answers, but not at once', async () => {
    renamed.mockRejectedValueOnce(new Error('away'))
    await updateCampaign(env, 'mine', { name: 'New' }, GM)
    await tellRenames(bindings(), NOW)
    await tellRenames(bindings(), new Date(NOW.getTime() + 60_000))
    expect(renamed).toHaveBeenCalledTimes(1)
    await tellRenames(bindings(), new Date(NOW.getTime() + 600_000))
    expect(renamed).toHaveBeenCalledTimes(2)
  })

  it('renamed again while the site is told is told that name too', async () => {
    renamed.mockImplementationOnce(async () => {
      await updateCampaign(env, 'mine', { name: 'Newer' }, GM)
      return { ok: true }
    })
    await updateCampaign(env, 'mine', { name: 'New' }, GM)
    await tellRenames(bindings(), NOW)
    await tellRenames(bindings(), NOW)
    expect(renamed.mock.calls.at(-1)).toEqual([{ kithCampaignId: 'mine', name: 'Newer' }])
  })

  it('waits before telling a second name when the first may still be on its way', async () => {
    renamed.mockRejectedValueOnce(new Error('no answer yet'))
    await updateCampaign(env, 'mine', { name: 'New' }, GM)
    await tellRenames(bindings(), NOW)
    await updateCampaign(env, 'mine', { name: 'Newer' }, GM)
    await tellRenames(bindings(), NOW)
    expect(renamed).toHaveBeenCalledTimes(1)
    await tellRenames(bindings(), new Date(NOW.getTime() + 600_000))
    expect(renamed.mock.calls.at(-1)).toEqual([{ kithCampaignId: 'mine', name: 'Newer' }])
  })

  it('renames one whose date poll left it half a cadence', async () => {
    await env.DB.prepare('UPDATE campaigns SET recurrence_anchor = 1, interval_weeks = NULL').run()
    expect(await changed({ siteCampaignId: 'g1', campaignId: 'mine', name: 'New' })).toBe('changed')
  })

  it('is not told of an id too long for a site, nor of one gone since', async () => {
    const long = 'a'.repeat(80)
    await addCampaign(long)
    await updateCampaign(env, long, { name: 'New' }, GM)
    expect(await waiting()).toEqual([])
    await updateCampaign(env, 'mine', { name: 'New' }, GM)
    await env.DB.prepare("DELETE FROM campaigns WHERE id = 'mine'").run()
    await tellRenames(bindings(), NOW)
    expect(renamed).not.toHaveBeenCalled()
    expect(await waiting()).toEqual([])
  })

  it('tells nothing when the name stays', async () => {
    await updateCampaign(env, 'mine', { name: (await nameOf())!, capacity: 5 }, GM)
    expect(await waiting()).toEqual([])
  })
})
