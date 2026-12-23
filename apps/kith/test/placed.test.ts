import { env } from 'cloudflare:test'
import { beforeEach, expect, it } from 'vitest'
import { isPlaced } from '../src/api/v1/placed.ts'
import type { PersonId } from '../src/people.ts'
import { addCampaign, addMember, addPerson } from './rows.ts'

const ADA = '1001' as PersonId
const run = (sql: string) => env.DB.prepare(sql).run()

beforeEach(async () => {
  for (const table of ['signups', 'join_requests', 'campaigns', 'users'])
    await run(`DELETE FROM ${table}`)
  await addPerson(ADA, 'Ada')
  await addCampaign('lantern', { state: 'FORMING', visibility: 'organisers' })
})

it('counts a seat, even in a campaign no list shows', async () => {
  expect(await isPlaced(env, ADA)).toBe(false)
  await addMember('lantern', ADA)
  expect(await isPlaced(env, ADA)).toBe(true)
})

it('counts Interested until it starts without them', async () => {
  await run(
    "INSERT INTO signups (target_type, target_id, user_id, state) VALUES ('campaign_forming', 'lantern', '1001', 'interested')"
  )
  expect(await isPlaced(env, ADA)).toBe(true)
  await run("UPDATE campaigns SET state = 'RUNNING'")
  expect(await isPlaced(env, ADA)).toBe(false)
})

it('counts an ask until it is turned down', async () => {
  await run("INSERT INTO join_requests (id, campaign_id, user_id) VALUES ('r1', 'lantern', '1001')")
  expect(await isPlaced(env, ADA)).toBe(true)
  await run("UPDATE join_requests SET state = 'declined'")
  expect(await isPlaced(env, ADA)).toBe(false)
})
