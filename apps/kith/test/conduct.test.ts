import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { deleteUserData } from '../src/privacy/delete.ts'
import { exportUserData } from '../src/privacy/export.ts'
import type { PersonId } from '../src/people.ts'
import migration from '../drizzle/0073_codes_of_conduct.sql?raw'
import { as, caller, onTodaysTables, testEnv } from './helpers.ts'
import { resetSettings } from './reset-settings.ts'
import { addCampaign, addMember, addPerson } from './rows.ts'

/** Codes of conduct: each GM's own, on every campaign they run, and a campaign's own beside it. */
const call = caller({ env: () => testEnv() })
const GM = '1004'
const ADA = '1001'
const ZED = '1009'
const read = async (path: string, who: string) =>
  (await call('GET', `/api/v1${path}`, await as(who))).json()
const write = async (path: string, who: string, body: string | null) =>
  call('PUT', `/api/v1${path}`, await as(who), { body })

beforeEach(async () => {
  for (const table of ['audit_log', 'campaigns', 'sign_in_sessions', 'users'])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await resetSettings()
  await addPerson(ADA, 'Ada')
  await addPerson(GM, 'Morgan')
  await addPerson(ZED, 'Zed')
  for (const id of ['umbra', 'coast']) {
    await addCampaign(id, { name: id, visibility: 'public' })
    await addMember(id, GM, { role: 'gm' })
  }
  await addMember('umbra', ADA)
})

describe('codes of conduct', () => {
  it('show a GM’s on every campaign they run, and a player’s on none', async () => {
    expect((await write('/me/conduct', GM, ' Be kind. ')).status).toBe(200)
    await write('/me/conduct', ADA, 'Bring snacks.')
    const gms = [{ id: GM, name: 'Morgan', body: 'Be kind.' }]
    expect(await read('/homes/umbra/conduct', ADA)).toEqual({ campaign: null, gms })
    // Anybody signed in who can see the page, before they join.
    expect(await read('/homes/coast/conduct', ZED)).toEqual({ campaign: null, gms })
    expect((await call('GET', '/api/v1/homes/coast/conduct')).status).toBe(401)
  })

  it('give a campaign its own, written by whoever runs it', async () => {
    expect((await write('/campaigns/umbra/conduct', ADA, 'No.')).status).toBe(404)
    expect((await write('/campaigns/umbra/conduct', GM, 'No spoilers.')).status).toBe(200)
    expect(await read('/homes/umbra/conduct', ADA)).toEqual({ campaign: 'No spoilers.', gms: [] })
    expect(await read('/homes/coast/conduct', ADA)).toEqual({ campaign: null, gms: [] })
    await write('/campaigns/umbra/conduct', GM, '  ')
    expect(await read('/homes/umbra/conduct', ADA)).toEqual({ campaign: null, gms: [] })
  })

  it('list yours, and those of the campaigns you play in', async () => {
    await write('/me/conduct', GM, 'Be kind.')
    await write('/me/conduct', ADA, 'Bring snacks.')
    expect(await read('/me/conduct', ADA)).toEqual({
      yours: 'Bring snacks.',
      playing: [
        {
          slug: 'umbra',
          name: 'umbra',
          campaign: null,
          gms: [{ id: GM, name: 'Morgan', body: 'Be kind.' }]
        }
      ]
    })
    // Your own isn't said twice.
    expect(await read('/me/conduct', GM)).toEqual({ yours: 'Be kind.', playing: [] })
  })

  it('stay hidden with a campaign its reader can’t see', async () => {
    await addCampaign('secret', { visibility: 'members' })
    expect((await call('GET', '/api/v1/homes/secret/conduct', await as(ZED))).status).toBe(404)
  })

  it('are its GM’s to read and write, and no player’s, while it is hidden', async () => {
    await addCampaign('test', { visibility: 'organisers' })
    await addMember('test', GM, { role: 'gm' })
    await addMember('test', ADA)
    expect((await write('/campaigns/test/conduct', GM, 'Shh.')).status).toBe(200)
    expect(await read('/homes/test/conduct', GM)).toEqual({ campaign: 'Shh.', gms: [] })
    expect((await call('GET', '/api/v1/homes/test/conduct', await as(ADA))).status).toBe(404)
    expect(await read('/me/conduct', ADA)).toEqual({ yours: null, playing: [] })
    expect(await read('/me/conduct', GM)).toEqual({
      yours: null,
      playing: [{ slug: 'test', name: 'Age of Umbra', campaign: 'Shh.', gms: [] }]
    })
  })

  it('are in their writer’s data, and go with it', async () => {
    await write('/me/conduct', GM, 'Be kind.')
    const data = await exportUserData(env, GM as PersonId, new Date())
    expect(data?.codeOfConduct).toBe('Be kind.')
    const { removed } = await deleteUserData(env, GM as PersonId)
    expect(removed.person_conduct).toBe(1)
  })

  it('make the site-wide one the first circle’s GM’s', async () => {
    const seed = onTodaysTables(migration.split('--> statement-breakpoint').at(-1)!)
    await env.DB.prepare("UPDATE circles SET owner_user_id = ? WHERE id = 'kith'").bind(GM).run()
    await env.DB.prepare(seed).run()
    const { gms } = (await read('/homes/umbra/conduct', ADA)) as { gms: { body: string }[] }
    expect(gms[0]!.body.match(/^## .+$/gm)).toHaveLength(6)
  })
})
