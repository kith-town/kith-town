import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { putMember } from '../src/campaigns/roster-write.ts'
import { charactersFor } from '../src/cms/content.ts'
import { db, schema } from '../src/db/index.ts'
import type { Env } from '../src/env.ts'
import { gatewayFetch, VIEWER_HEADER } from '../src/gateway/index.ts'
import { putOwnCharacter } from '../src/hub/characters.ts'
import { followParty } from '../src/hub/wiki-characters.ts'
import type { Site } from '../src/sites.ts'
import { addCampaign, addMember, addPerson } from './rows.ts'
import { setWords } from './words-fixture.ts'

/**
 * An account deleted on a game site takes the characters that site put on the
 * person's seats here, never the seat, another player's, or another site's.
 */

const ME = '111111111111111111'
const OTHER = '222222222222222222'
const SU = 'https://salvageunion.io/sheets/pilot/wren/'
const DT = 'https://duality.town/build/c/wren/'

async function ask(names: unknown, { viewer = ME, method = 'POST', site = 'salvageunion' } = {}) {
  const ctx = createExecutionContext()
  const res = await gatewayFetch(
    new Request('https://kith/v1/forget-characters', {
      method,
      headers: { [VIEWER_HEADER]: viewer },
      ...(method === 'POST' ? { body: JSON.stringify({ names }) } : {})
    }),
    env as Env,
    ctx,
    { site }
  )
  await waitOnExecutionContext(ctx)
  return res
}

/** Each of a person's seats, and who they play there. */
async function seats(userId = ME): Promise<Record<string, string | null>> {
  const rows = await env.DB.prepare(
    'SELECT campaign_id, character_name FROM campaign_members WHERE user_id = ?'
  )
    .bind(userId)
    .all<{ campaign_id: string; character_name: string | null }>()
  return Object.fromEntries(rows.results.map(row => [row.campaign_id, row.character_name]))
}

async function play(campaignId: string, userId: string, name: string, sheetUrl: string | null) {
  await addMember(campaignId, userId)
  await save(campaignId, userId, name, sheetUrl)
}
const save = (
  campaignId: string,
  userId: string,
  name: string,
  sheetUrl: string | null,
  from?: Site
) => putOwnCharacter(env, campaignId, userId, { name, sheetUrl }, from)

/** What the record says of a person at a table, oldest first. */
async function record(campaignId: string, userId = ME): Promise<string> {
  const rows = await env.DB.prepare(
    'SELECT detail FROM audit_log WHERE target_id = ? AND actor_user_id = ? ORDER BY rowid'
  )
    .bind(campaignId, userId)
    .all<{ detail: string }>()
  return rows.results.map(row => row.detail).join('\n')
}

beforeEach(async () => {
  for (const table of ['audit_log', 'signups', 'campaign_members', 'campaigns', 'users'])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await addPerson(ME, 'Ada')
  await addPerson(OTHER)
  for (const id of ['private', 'shared', 'old-link', 'elsewhere', 'by-hand', 'third-party'])
    await addCampaign(id)
  await play('private', ME, 'Wren', null)
  await play('shared', ME, 'Renamed since', SU)
  await play('old-link', ME, 'Moss', 'https://www.intheunionnow.com/p/pilot/p-1')
  await play('elsewhere', ME, 'Wren', DT)
  await play('by-hand', ME, 'Ash', null)
  await play('third-party', ME, 'Wren', 'https://example.com/sheet')
  await play('private', OTHER, 'Wren', SU)
  // As they were saved before Kith kept where from.
  await env.DB.prepare('UPDATE campaign_members SET character_site = NULL').run()
  await env.DB.prepare(
    "UPDATE audit_log SET detail = json_remove(detail, '$.after.characterSite')"
  ).run()
})
afterEach(() => setWords(null))

describe('a site forgetting its characters', () => {
  it('clears those linking to it and private ones by name, keeping every seat', async () => {
    expect((await ask(['Wren'])).status).toBe(204)
    expect(await seats()).toEqual({
      private: null,
      shared: null,
      'old-link': null,
      elsewhere: 'Wren',
      'by-hand': 'Ash',
      'third-party': 'Wren'
    })
    expect(await seats(OTHER)).toEqual({ private: 'Wren' })
  })

  it('takes their pages out of each wiki, one of a character since replaced too', async () => {
    const tables = ['private', 'shared', 'old-link', 'elsewhere', 'by-hand', 'third-party']
    const pages = async () => {
      const wikis = await Promise.all(tables.map(async id => (await followParty(env, id)).rows))
      return wikis.flat().map(page => `${page.campaignId}: ${page.title} (${page.playerId})`)
    }
    expect(await pages()).toHaveLength(7)
    // Written on, so the next character's page is another.
    await env.DB.prepare("UPDATE wiki_pages SET changed_at = 1 WHERE campaign_id = 'shared'").run()
    await save('shared', ME, 'Ash', null)
    expect(await pages()).toHaveLength(8)
    await ask(['Wren'])
    expect((await pages()).sort()).toEqual([
      `by-hand: Ash (${ME})`,
      `elsewhere: Wren (${ME})`,
      // With no character there now, their pages have their own name.
      `old-link: Ada (${ME})`,
      `private: Ada (${ME})`,
      `private: Wren (${OTHER})`,
      `shared: Ash (${ME})`,
      `third-party: Wren (${ME})`
    ])
  })

  it('takes only its own when the other site asks', async () => {
    await ask([], { site: 'duality-town' })
    expect(await seats()).toMatchObject({
      private: 'Wren',
      shared: 'Renamed since',
      elsewhere: null
    })
  })

  it('leaves the record of the change, without its characters, even in a campaign they left', async () => {
    // Another site's character first, then this one's.
    await save('elsewhere', ME, 'Vex', SU)
    await env.DB.prepare("DELETE FROM campaign_members WHERE campaign_id = 'shared'").run()
    await ask(['Wren'])
    expect(await record('shared')).toContain('"userId"')
    expect(await record('shared')).not.toMatch(/Renamed|salvageunion/)
    const elsewhere = await record('elsewhere')
    expect(elsewhere).toContain('duality.town')
    expect(elsewhere).not.toMatch(/Vex|salvageunion/)
    expect(await record('private', OTHER)).toContain('Wren')
  })

  it('taken off by its site once the campaign concluded, it keeps its name as the record', async () => {
    const seat = () =>
      env.DB.prepare(
        "SELECT character_name AS name, character_sheet_url AS sheet FROM campaign_members WHERE campaign_id = 'shared' AND user_id = ?"
      )
        .bind(ME)
        .first()
    await save('shared', ME, 'Wren', SU, 'salvageunion')
    await env.DB.prepare("UPDATE campaigns SET state = 'CONCLUDED' WHERE id = 'shared'").run()
    await putOwnCharacter(env, 'shared', ME, null, 'salvageunion')
    expect(await seat()).toEqual({ name: 'Wren', sheet: null })
    // Put right by its player, the site changes nothing but its own sheet's link.
    await save('shared', ME, 'Wrenna', SU)
    await save('shared', ME, 'Moth', SU, 'salvageunion')
    await save('shared', ME, 'Moth', null, 'duality-town')
    expect(await seat()).toEqual({ name: 'Wrenna', sheet: SU })
    await save('shared', ME, 'Moth', null, 'salvageunion')
    expect(await seat()).toEqual({ name: 'Wrenna', sheet: null })
    await save('shared', ME, 'Wrenna', SU, 'salvageunion')
    expect(await seat()).toEqual({ name: 'Wrenna', sheet: null })
    await putOwnCharacter(env, 'shared', ME, null)
    expect(await seat()).toEqual({ name: null, sheet: null })
    await save('shared', ME, 'Moth', SU, 'salvageunion')
    expect(await seat()).toEqual({ name: null, sheet: null })
  })

  it('knows a private one by the site that saved it, whatever it is called since', async () => {
    await save('private', ME, 'Raven', null, 'salvageunion')
    await env.DB.prepare(
      "UPDATE campaign_members SET character_name = NULL WHERE campaign_id = 'private' AND user_id = ?"
    )
      .bind(ME)
      .run()
    await save('by-hand', ME, 'Wren', null, 'duality-town')
    await save('third-party', ME, 'Wren', null)
    await ask(['Wren'])
    const seat = await env.DB.prepare(
      "SELECT character_sheet_url AS sheet, character_site AS site FROM campaign_members WHERE campaign_id = 'private' AND user_id = ?"
    )
      .bind(ME)
      .first()
    expect(seat).toEqual({ sheet: null, site: null })
    expect(await record('private')).not.toContain('Raven')
    expect(await seats()).toMatchObject({ 'by-hand': 'Wren', 'third-party': 'Wren' })
  })

  it('keeps where one came from through a save here that changes nothing of it', async () => {
    await save('private', ME, 'Raven', null, 'salvageunion')
    await save('private', ME, 'Raven', null)
    await save('shared', ME, 'Raven', 'https://a-version.example.dev/p/1', 'salvageunion')
    await save('elsewhere', ME, 'Raven', DT, 'salvageunion')
    await ask([])
    expect(await seats()).toMatchObject({ private: null, shared: null, elsewhere: 'Raven' })
  })

  it('leaves a name the GM wrote over the one it saved', async () => {
    await save('private', ME, 'Raven', null, 'salvageunion')
    await putMember(env, 'private', { userId: ME, characterName: 'Ash' }, OTHER)
    await ask(['Raven'])
    expect((await seats()).private).toBe('Ash')
    expect(await record('private')).not.toContain('Raven')
  })

  it('goes by what a name linked to, where only the name was kept', async () => {
    const line = (campaignId: string, characterName: string) =>
      db(env)
        .insert(schema.auditLog)
        .values({
          id: crypto.randomUUID(),
          actorUserId: ME,
          action: 'member.remove',
          targetType: 'campaign',
          targetId: campaignId,
          detail: { userId: ME, before: { role: 'player', characterName } }
        })
    await line('shared', 'Renamed since')
    await line('elsewhere', 'Wren')
    await db(env).insert(schema.signups).values({
      targetType: 'campaign_forming',
      targetId: 'elsewhere',
      userId: ME,
      characterName: 'Wren'
    })
    await ask(['Wren'])
    expect(await record('shared')).not.toContain('Renamed since')
    expect(await record('shared')).toContain('"role":"player"')
    expect((await record('elsewhere')).match(/Wren/g)).toHaveLength(2)
    expect(await env.DB.prepare('SELECT character_name FROM signups').first()).toEqual({
      character_name: 'Wren'
    })
  })

  it('never brings back an older character kept in the words campaign', async () => {
    const saved = () =>
      env.DB.prepare(
        "SELECT character_set_at AS at FROM campaign_members WHERE campaign_id = 'shared'"
      ).first()
    const before = await saved()
    await ask([])
    expect(await saved()).toEqual(before)
  })

  it('takes a sign-up’s character, and those kept in the words campaign', async () => {
    const claim = (targetId: string, characterName: string) => ({
      targetType: 'campaign_forming' as const,
      targetId,
      userId: ME,
      characterName
    })
    await db(env)
      .insert(schema.signups)
      .values([claim('private', 'Wren'), claim('shared', 'Ash')])
    const entry = (slug: string, player: string, sheet?: string) => ({
      slug,
      data: { name: 'Wren', game: 'anywhere', player, ...(sheet ? { sheet } : {}) }
    })
    await setWords({
      characters: [
        entry('by-username', '@Ada'),
        entry('by-id', ME, SU),
        entry('other-player', OTHER, SU),
        entry('other-site', ME, DT)
      ]
    })
    expect((await charactersFor(env, 'anywhere')).size).toBeGreaterThan(0)
    await ask(['Wren'])
    const signups = await env.DB.prepare(
      'SELECT target_id, character_name FROM signups ORDER BY target_id'
    ).all()
    expect(signups.results).toEqual([
      { target_id: 'private', character_name: null },
      { target_id: 'shared', character_name: 'Ash' }
    ])
    // Read again at once, not from what was cached before.
    const shown = [...(await charactersFor(env, 'anywhere')).values()]
    expect(shown.map(c => c.sheetUrl).sort()).toEqual([DT, SU])
  })

  it('has nothing to do for a site’s own account, and takes only a POST with a list', async () => {
    expect((await ask(['Wren'], { viewer: 'account:only-there' })).status).toBe(204)
    expect((await ask([], { method: 'GET' })).status).toBe(404)
    expect((await ask('Wren')).status).toBe(400)
    expect((await ask([], { viewer: '' })).status).toBe(400)
    expect((await seats()).private).toBe('Wren')
  })
})
