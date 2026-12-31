import { env } from 'cloudflare:test'
import { beforeEach, expect, it } from 'vitest'
import migration from '../drizzle/0076_a_gm_for_each.sql?raw'
import { onTodaysTables } from './helpers.ts'
import { resetSettings } from './reset-settings.ts'
import { addCampaign, addMember, addPerson } from './rows.ts'

/** Migration 0076: a campaign with no GM gets its circle's owner. */
const OWNER = '1004'
const gms = async () =>
  (
    await env.DB.prepare(
      "SELECT campaign_id || ':' || user_id AS seat FROM campaign_members WHERE role = 'gm' ORDER BY seat"
    ).all<{ seat: string }>()
  ).results.map(row => row.seat)

beforeEach(async () => {
  for (const table of ['campaigns', 'signups', 'site_backports', 'users'])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await resetSettings()
  await addPerson(OWNER, 'Morgan')
  await env.DB.prepare("UPDATE circles SET owner_user_id = ? WHERE id = 'kith'").bind(OWNER).run()
})

it('seats the circle’s owner where nobody is the GM, and nowhere else', async () => {
  await addCampaign('empty', { circleId: 'kith' })
  await addCampaign('old', { circleId: null })
  await addCampaign('ghost')
  await addMember('ghost', '1001', { role: 'gm', ghost: 1 })
  // Its GM deleted their account: nobody is there to ask.
  await addCampaign('left')
  await addPerson('1003', { offAt: 1 })
  await addMember('left', '1003', { role: 'gm' })
  await addCampaign('run')
  await addMember('run', '1001', { role: 'gm' })
  await addCampaign('plays')
  await addMember('plays', OWNER)
  await addCampaign('signed', { state: 'FORMING' })
  await env.DB.prepare(
    "INSERT INTO signups (target_type, target_id, user_id, state) VALUES ('campaign_forming', 'signed', ?, 'in')"
  )
    .bind(OWNER)
    .run()
  await addCampaign('done', { state: 'CONCLUDED' })
  await addCampaign('watched', { kind: 'tracked' })
  await addCampaign('waiting')
  await env.DB.prepare(
    "INSERT INTO site_backports (site, site_campaign_id, campaign_id, gm_user_id) VALUES ('duality', 'x', 'waiting', '1002')"
  ).run()
  await env.DB.prepare(onTodaysTables(migration)).run()
  expect(await gms()).toEqual([
    'empty:1004',
    'ghost:1001',
    'ghost:1004',
    'left:1003',
    'left:1004',
    'old:1004',
    'run:1001'
  ])
})

it('seats nobody whose account is switched off', async () => {
  await addCampaign('empty')
  await env.DB.prepare('UPDATE users SET off_at = 1 WHERE person_id = ?').bind(OWNER).run()
  await env.DB.prepare(onTodaysTables(migration)).run()
  expect(await gms()).toEqual([])
})

it('leaves a circle whose Settings name somebody else to ask', async () => {
  await addCampaign('empty')
  await addPerson('1005', 'Rowan')
  const admin = (who: string) =>
    env.DB.prepare(
      "INSERT OR REPLACE INTO circle_settings (circle_id, key, value) VALUES ('kith', 'discord.admin_user_id', ?)"
    )
      .bind(JSON.stringify(who))
      .run()
  await admin('1005')
  await env.DB.prepare(onTodaysTables(migration)).run()
  expect(await gms()).toEqual([])
  await admin(OWNER)
  await env.DB.prepare(onTodaysTables(migration)).run()
  expect(await gms()).toEqual(['empty:1004'])
})
