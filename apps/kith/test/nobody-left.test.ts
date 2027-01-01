import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Env } from '../src/env.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import type { PersonId } from '../src/people.ts'
import { deleteUserData } from '../src/privacy/delete.ts'
import { addCampaign, addMember, addPerson, addSession } from './rows.ts'

/** What becomes of a campaign when the last person in it deletes their account. */

const GM = '111111111111111111'
const PLAYER = '222222222222222222'
const OWNER = '333333333333333333'
const NOW = Math.floor(Date.now() / 1000)

const state = (id = 'mine') =>
  env.DB.prepare('SELECT state FROM campaigns WHERE id = ?').bind(id).first<string>('state')
const count = (from: string) => env.DB.prepare(`SELECT count(*) AS n FROM ${from}`).first('n')

/** Who the site says plays whom; away when undefined. */
let characters: { person: string; name: string; sheetUrl: string | null }[] | undefined
const bindings = () =>
  ({
    ...env,
    OUTBOX: { send: async () => {} },
    SALVAGEUNION: {
      characters: async () => {
        if (characters === undefined) throw new Error('away')
        return { ok: true, characters }
      }
    }
  }) as unknown as Env

const leave = async (person = GM) => {
  await deleteUserData(env, person as PersonId)
  await drainJobs(bindings())
}

beforeEach(async () => {
  characters = []
  for (const table of [
    'site_links',
    'site_backports',
    'jobs',
    'audit_log',
    'signups',
    'links',
    'words',
    'sessions',
    'campaign_members',
    'campaigns',
    'users'
  ])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await env.DB.prepare("DELETE FROM circles WHERE id = 'own1'").run()
  await addPerson(GM, 'Ada')
  await env.DB.prepare(
    "INSERT INTO circles (id, name, slug, owner_user_id) VALUES ('own1', 'My campaigns', 'tables-own1', ?)"
  )
    .bind(GM)
    .run()
  await addCampaign('mine', { circleId: 'own1', state: 'FORMING' })
  await addMember('mine', GM, { role: 'gm' })
})

describe('the last person in a campaign deletes their account', () => {
  it('takes an empty one with them, and the circle made for it', async () => {
    await env.DB.prepare(
      `INSERT INTO site_links (id, campaign_id, site, site_campaign_id, gm_user_id, number)
       VALUES ('l', 'mine', 'salvageunion', 'x1', ?, 1)`
    )
      .bind(GM)
      .run()
    await leave()
    expect(await state()).toBeNull()
    expect(await count('site_links')).toBe(0)
    expect(await count("circles WHERE id = 'own1'")).toBe(0)
    expect(await count("audit_log WHERE action = 'campaign.remove'")).toBe(1)
  })

  it('concludes one that was played, calls its dates off and lets its game site’s go', async () => {
    await addSession('played', 'mine', NOW - 86_400, { state: 'PLAYED' })
    await addSession('next', 'mine', NOW + 5 * 86_400)
    await env.DB.prepare(
      `INSERT INTO site_links (id, campaign_id, site, site_campaign_id, gm_user_id, number)
       VALUES ('l', 'mine', 'salvageunion', 'x1', ?, 1)`
    )
      .bind(GM)
      .run()
    await leave()
    expect(await state()).toBe('CONCLUDED')
    expect(await count('site_links')).toBe(0)
    expect(
      await env.DB.prepare("SELECT state FROM sessions WHERE id = 'next'").first('state')
    ).toBe('CANCELLED')
    expect(await count("sessions WHERE state = 'PLAYED'")).toBe(1)
  })

  it('concludes one with only a ghost or a bot left, never removes it', async () => {
    await addMember('mine', PLAYER, { ghost: 1 })
    await leave()
    expect(await state()).toBe('CONCLUDED')
  })

  it('is no less left for a ghost who once signed up, whose character stays its record', async () => {
    await addMember('mine', PLAYER, { ghost: 1 })
    await env.DB.prepare(
      "INSERT INTO signups (target_type, target_id, user_id, state) VALUES ('campaign_forming', 'mine', ?, 'in')"
    )
      .bind(PLAYER)
      .run()
    await env.DB.prepare(
      `INSERT INTO site_links (id, campaign_id, site, site_campaign_id, gm_user_id, number)
       VALUES ('l', 'mine', 'salvageunion', 'x1', ?, 1)`
    )
      .bind(GM)
      .run()
    characters = undefined
    await leave()
    // Its site can't say who they played: it waits.
    expect(await state()).toBe('FORMING')
    characters = [{ person: PLAYER, name: 'Brick', sheetUrl: 'https://salvageunion.io/b' }]
    await env.DB.prepare('UPDATE jobs SET run_at = 0').run()
    await drainJobs(bindings())
    expect(await state()).toBe('CONCLUDED')
    expect(await count('site_links')).toBe(0)
    const seat = await env.DB.prepare(
      'SELECT character_name AS name, character_sheet_url AS sheet FROM campaign_members'
    ).first()
    expect(seat).toEqual({ name: 'Brick', sheet: null })
  })

  it('ends without a word from its site after a day', async () => {
    await addSession('played', 'mine', NOW - 86_400, { state: 'PLAYED' })
    await env.DB.prepare(
      `INSERT INTO site_links (id, campaign_id, site, site_campaign_id, gm_user_id, number)
       VALUES ('l', 'mine', 'salvageunion', 'x1', ?, 1)`
    )
      .bind(GM)
      .run()
    characters = undefined
    await leave()
    expect(await state()).toBe('FORMING')
    await env.DB.prepare(
      "UPDATE jobs SET run_at = 0, payload = json_set(payload, '$.since', unixepoch() - 90000)"
    ).run()
    await drainJobs(bindings())
    expect(await state()).toBe('CONCLUDED')
    expect(await count('site_links')).toBe(0)
  })

  it('is still looked at when the deletion failed after their seat went', async () => {
    await env.DB.prepare("UPDATE circles SET owner_user_id = 'gone' WHERE id = 'own1'").run()
    await addMember('mine', PLAYER)
    await leave()
    const broken = new Proxy(env.DB, {
      get: (d, key) => {
        if (key === 'batch') return () => Promise.reject(new Error('down'))
        const value = Reflect.get(d, key)
        return typeof value === 'function' ? value.bind(d) : value
      }
    })
    const deleting = deleteUserData({ ...env, DB: broken } as Env, PLAYER as PersonId)
    await expect(deleting).rejects.toThrow('down')
    await deleteUserData(env, PLAYER as PersonId)
    await env.DB.prepare('UPDATE jobs SET run_at = 0').run()
    await drainJobs(bindings())
    expect(await state()).toBeNull()
  })

  it('leaves one with a player, a signup or an account switched off as it is', async () => {
    await addMember('mine', PLAYER)
    await addPerson(OWNER)
    await env.DB.prepare('UPDATE users SET off_at = 1 WHERE person_id = ?').bind(OWNER).run()
    await addCampaign('asked', { circleId: 'own1', state: 'FORMING' })
    await env.DB.prepare(
      "INSERT INTO signups (target_type, target_id, user_id, state) VALUES ('campaign_forming', 'asked', ?, 'in')"
    )
      .bind(PLAYER)
      .run()
    await addCampaign('off', { circleId: 'own1' })
    await addMember('off', OWNER, { role: 'gm' })
    await leave()
    expect([await state(), await state('asked'), await state('off')]).toEqual([
      'FORMING',
      'FORMING',
      'RUNNING'
    ])
  })

  it('goes with the last player too, but not from a circle somebody still runs', async () => {
    await addMember('mine', PLAYER)
    await leave()
    expect(await state()).toBe('FORMING')
    await leave(PLAYER)
    expect(await state()).toBeNull()

    await addPerson(GM, 'Ada')
    await addPerson(OWNER)
    await env.DB.prepare(
      "INSERT INTO circles (id, name, slug, owner_user_id) VALUES ('own1', 'Crew', 'crew', ?)"
    )
      .bind(OWNER)
      .run()
    await addCampaign('theirs', { circleId: 'own1' })
    await addMember('theirs', GM, { role: 'gm' })
    await leave()
    expect(await state('theirs')).toBe('RUNNING')
  })

  it('touches no other campaign nobody is in', async () => {
    await addCampaign('waiting', { visibility: 'organisers' })
    await addCampaign('bare')
    await leave()
    expect([await state('waiting'), await state('bare')]).toEqual(['RUNNING', 'RUNNING'])
  })
})
