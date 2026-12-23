import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { keptOff, lastSeatChange } from '../src/campaigns/seat-record.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { isMemberOf } from '../src/hub/membership.ts'
import { mergePeople } from '../src/people-move.ts'
import type { DiscordId, PersonId } from '../src/people.ts'

/** What stands about a seat once two people are one: `stays` goes on, `goes` is folded into them. */

const stays = 'stays' as PersonId
const goes = '555000000000000001' as PersonId

const run = (sql: string, ...args: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...args)
    .run()

let at = 1000
/** Taken off the campaign: by themselves, or by its GM. */
const off = (who: PersonId, by: PersonId | 'gm', via?: string) =>
  run(
    `INSERT INTO audit_log (id, actor_user_id, action, target_type, target_id, detail, created_at)
     VALUES (?, ?, 'member.remove', 'campaign', 'c', ?, ?)`,
    crypto.randomUUID(),
    by,
    JSON.stringify({
      userId: who,
      before: {},
      ...(by === who ? { self: true } : {}),
      ...(via ? { via } : {})
    }),
    at++
  )
const signup = (who: PersonId, state: string) =>
  run(
    "INSERT INTO signups (target_type, target_id, user_id, state) VALUES ('campaign_forming', 'c', ?, ?)",
    who,
    state
  )
const campaign = (state: string) =>
  run(
    "INSERT INTO campaigns (id, name, kind, circle_id, state, created_at) VALUES ('c', 'C', 'run', ?, ?, 1)",
    FIRST_CIRCLE_ID,
    state
  )
const merge = () => mergePeople(env, goes, stays, goes as string as DiscordId)
const last = async () => (await lastSeatChange(env, 'c', stays))?.action

beforeEach(async () => {
  for (const table of [
    'stop_signs',
    'audit_log',
    'server_requests',
    'signups',
    'campaign_members',
    'campaigns',
    'users'
  ])
    await run(`DELETE FROM ${table}`)
  for (const id of ['gm', stays])
    await run("INSERT INTO users (discord_id, username, feed_token) VALUES (?1, ?1, 't' || ?1)", id)
  await run(
    "INSERT INTO users (discord_id, discord_user_id, username, feed_token) VALUES (?1, ?1, ?1, 't' || ?1)",
    goes
  )
})

describe('two people become one', () => {
  it('a queue for a campaign that has started is no way back onto it', async () => {
    await campaign('RUNNING')
    await signup(stays, 'out')
    await off(stays, 'gm')
    await signup(goes, 'waitlisted')
    await merge()
    expect(await isMemberOf(env, 'campaign', 'c', stays)).toBe(false)
    expect(await keptOff(env, 'c', stays)).toBe(true)
  })

  it('a GM’s removal of one stands over the other leaving later', async () => {
    await campaign('FORMING')
    await off(stays, 'gm')
    await signup(goes, 'out')
    await off(goes, goes)
    await merge()
    expect(await keptOff(env, 'c', stays)).toBe(true)
  })

  it('a GM’s removal of the one who goes stands too', async () => {
    await campaign('RUNNING')
    await off(goes, 'gm')
    await off(stays, stays)
    await merge()
    expect(await keptOff(env, 'c', stays)).toBe(true)
  })

  it('of two removals, the one made on Kith stands: no site’s invite undoes it', async () => {
    await campaign('RUNNING')
    await off(goes, 'gm')
    await off(stays, 'gm', 'salvageunion')
    await merge()
    expect(await lastSeatChange(env, 'c', stays)).toMatchObject({
      action: 'member.remove',
      via: null
    })
  })

  it('who signed up as one is still coming, though they left as the other', async () => {
    await campaign('RUNNING')
    await off(stays, stays)
    await signup(goes, 'in')
    await merge()
    expect(await last()).toBe('member.add')
  })

  it('nor does a leftover signup of the one who was removed, though the other had one too', async () => {
    await campaign('RUNNING')
    await signup(goes, 'in')
    await off(goes, 'gm')
    await signup(stays, 'waitlisted')
    await merge()
    expect(await keptOff(env, 'c', stays)).toBe(true)
  })

  it('their own leaving is no removal: a place they hold as the other counts', async () => {
    await campaign('FORMING')
    await off(stays, stays)
    await signup(goes, 'in')
    await merge()
    expect(await last()).toBe('member.add')
  })

  it('a place they hold as one stands, whatever the other lost', async () => {
    await campaign('FORMING')
    await off(stays, 'gm')
    await signup(goes, 'in')
    await merge()
    expect(await keptOff(env, 'c', stays)).toBe(false)
  })

  it('a signup that outlived their own removal changes nothing', async () => {
    await campaign('RUNNING')
    await signup(stays, 'in')
    await off(stays, 'gm')
    await merge()
    expect(await keptOff(env, 'c', stays)).toBe(true)
  })
})

describe('a stop sign', () => {
  it('a visitor put up as both stays up once', async () => {
    await campaign('RUNNING')
    for (const who of [stays, goes])
      await run(
        "INSERT INTO stop_signs (id, game_kind, game_id, user_id, visitor) VALUES ('of-' || ?1, 'campaign', 'c', ?1, 1)",
        who
      )
    await merge()
    const { results } = await env.DB.prepare(
      'SELECT id FROM stop_signs WHERE user_id = ? AND lifted_at IS NULL'
    )
      .bind(stays)
      .all()
    expect(results).toEqual([{ id: 'of-stays' }])
  })
})
