import { env } from 'cloudflare:test'
import { expect, it } from 'vitest'
import migration from '../drizzle/0081_site_game_systems.sql?raw'
import { resetSettings } from './reset-settings.ts'
import { addCampaign, addPerson } from './rows.ts'

/** Migration 0081: a campaign on a game site plays that site's game, unless its GM said another. */
it('names the game of campaigns on a site, and changes nobody’s words', async () => {
  for (const table of ['site_links', 'campaigns', 'words', 'users'])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await resetSettings()
  await addPerson('1001', 'Ada')
  const link = (id: string, site: string) =>
    env.DB.prepare(
      `INSERT INTO site_links (id, campaign_id, site, site_campaign_id, gm_user_id, takes, number)
       VALUES (?1, ?2, ?3, ?1, '1001', NULL, 1)`
    )
      .bind(`${id}-${site}`, id, site)
      .run()
  const says = (id: string, data: object) =>
    env.DB.prepare(
      "INSERT INTO words (collection, slug, circle_id, data) VALUES ('games', ?, 'kith', ?)"
    )
      .bind(id, JSON.stringify({ title: id, ...data }))
      .run()
  for (const id of ['wordless', 'quiet', 'named', 'both', 'unlinked', 'catalog'])
    await addCampaign(id)
  for (const id of ['wordless', 'quiet', 'named', 'both', 'catalog']) await link(id, 'duality-town')
  await link('both', 'salvageunion')
  await says('quiet', { kith: 'table', system: null, pitch: 'Fog.' })
  await says('named', { kith: 'table', system: 'Our own hack' })
  await says('catalog', {})

  // The column it also looked at was empty, and is gone since 0088.
  await env.DB.prepare(migration.replace('WHERE c.`game_id` IS NULL', '')).run()
  const { results } = await env.DB.prepare(
    "SELECT slug, json_extract(data, '$.system') AS system, json_extract(data, '$.pitch') AS pitch FROM words ORDER BY slug"
  ).all()
  expect(results).toEqual([
    { slug: 'catalog', system: null, pitch: null },
    { slug: 'named', system: 'Our own hack', pitch: null },
    { slug: 'quiet', system: 'Daggerheart', pitch: 'Fog.' },
    { slug: 'wordless', system: 'Daggerheart', pitch: null }
  ])
})
