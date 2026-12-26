import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import type { Env } from '../src/env.ts'
import { as, caller, testEnv } from './helpers.ts'
import { addPerson } from './rows.ts'

/**
 * How often a list goes to the database. Each read crosses to its region and back, about 50 ms from
 * Boston and 280 from Johannesburg, so a list that reads row by row gets slower with every campaign
 * Kith has: the signed-in home took eight seconds at a hundred. These hold the number still.
 */
let reads = 0
const counted = (): Env => {
  const real = env.DB
  const DB = new Proxy(real, {
    get(target, key) {
      if (key === 'prepare') {
        return (query: string) => {
          reads += 1
          return target.prepare(query)
        }
      }
      const value: unknown = Reflect.get(target, key)
      return typeof value === 'function' ? value.bind(target) : value
    }
  })
  return testEnv({ DB })
}
const api = caller({ env: counted, base: '/api/v1' })

/**
 * How many times a page waits for the database, one after another. Trips asked for together are held
 * until nothing else asks, then made together, so they count as one: six at most, as in a Worker.
 */
function inRounds(): { env: () => Env; rounds: () => number } {
  let rounds = 0
  const held: (() => void)[] = []
  const go = () => {
    rounds += 1
    for (const trip of held.splice(0, 6)) trip()
    if (held.length > 0) setTimeout(go, 20)
  }
  const turn = () =>
    new Promise<void>(resolve => {
      if (held.length === 0) setTimeout(go, 20)
      held.push(resolve)
    })
  const RUNS = new Set<PropertyKey>(['all', 'raw', 'first', 'run'])
  const real = new WeakMap<object, D1PreparedStatement>()
  const statement = (of: D1PreparedStatement): D1PreparedStatement => {
    const held = new Proxy(of, {
      get(target, key) {
        if (key === 'bind') return (...to: unknown[]) => statement(target.bind(...to))
        const value: unknown = Reflect.get(target, key)
        if (typeof value !== 'function') return value
        if (!RUNS.has(key)) return value.bind(target)
        return async (...args: unknown[]) => {
          await turn()
          return value.apply(target, args) as unknown
        }
      }
    })
    real.set(held, of)
    return held
  }
  const DB = new Proxy(env.DB, {
    get(target, key) {
      if (key === 'prepare') return (query: string) => statement(target.prepare(query))
      if (key === 'batch')
        return async (all: D1PreparedStatement[]) => {
          await turn()
          return target.batch(all.map(one => real.get(one) ?? one))
        }
      const value: unknown = Reflect.get(target, key)
      return typeof value === 'function' ? value.bind(target) : value
    }
  })
  return { env: () => testEnv({ DB }), rounds: () => rounds }
}
const GM = '1001'
const PLAYER = '1002'

/** Circles of the GM's from `from` up to `to`, each with one campaign that the player plays in and somebody asks to join. */
async function campaigns(from: number, to: number) {
  for (let n = from; n < to; n += 1) {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO circles (id, name, slug, owner_user_id) VALUES ('c${n}', 'Circle ${n}', 'c-${n}', '${GM}')`
      ),
      env.DB.prepare(
        `INSERT INTO campaigns (id, name, kind, state, visibility, accepting_signups, interval_weeks, recurrence_anchor, circle_id)
         VALUES ('t${n}', 'Campaign ${n}', 'run', 'RUNNING', 'members', 1, 2, 1790000000, 'c${n}')`
      ),
      env.DB.prepare(
        `INSERT INTO campaign_members (campaign_id, user_id, role) VALUES ('t${n}', '${GM}', 'gm'), ('t${n}', '${PLAYER}', 'player')`
      )
    ])
  }
}

async function readsOf(path: string, cookie: string): Promise<{ reads: number; body: string }> {
  reads = 0
  const res = await api('GET', path, cookie)
  expect(res.status).toBe(200)
  return { reads, body: await res.text() }
}

beforeEach(async () => {
  for (const table of ['campaign_members', 'campaigns', 'circle_settings', 'sign_in_sessions']) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await env.DB.prepare("DELETE FROM circles WHERE id LIKE 'c%' AND slug LIKE 'c-%'").run()
  await addPerson(GM, 'Ada')
  await addPerson(PLAYER, 'Grace')
})

describe('a list reads the database as often for a hundred campaigns as for two', () => {
  it.each([
    ['/homes', GM],
    ['/homes', PLAYER],
    ['/directory/campaigns', PLAYER],
    ['/me/inbox', GM],
    ['/me/tables', GM]
  ])('%s, as %s', async (path, who) => {
    const cookie = await as(who)
    await campaigns(0, 2)
    const few = await readsOf(path, cookie)
    await campaigns(2, 30)
    const many = await readsOf(path, cookie)
    expect(many.reads).toBe(few.reads)
    if (path === '/homes') expect(JSON.parse(many.body).games).toHaveLength(30)
  })

  it('/homes shows every campaign when there are more than one query can name', async () => {
    await campaigns(0, 95)
    const { reads: asked, body } = await readsOf('/homes', await as(PLAYER))
    const { games } = JSON.parse(body) as { games: { mine: boolean; players: number }[] }
    expect(games).toHaveLength(95)
    expect(games.every(game => game.mine && game.players === 1)).toBe(true)
    expect(asked).toBeLessThan(30)
  })
})

describe('whose evenings on hold are, read for every circle at once', () => {
  const holds = async (who: string) =>
    (
      JSON.parse((await readsOf('/me/inbox', await as(who))).body) as { items: { kind: string }[] }
    ).items.filter(item => item.kind === 'on-hold').length

  it('are the named admin’s, or the owner’s when nobody is named or that admin is switched off', async () => {
    await campaigns(0, 1)
    await env.DB.batch([
      env.DB.prepare("DELETE FROM campaign_members WHERE role = 'gm'"),
      env.DB.prepare(
        `INSERT INTO sessions (id, kind, campaign_id, starts_at, ends_at, state)
         VALUES ('t0-s1', 'campaign_session', 't0', unixepoch() + 86400, unixepoch() + 90000, 'JEOPARDY')`
      ),
      env.DB.prepare(
        `INSERT INTO attendance (session_id, user_id, intent) VALUES ('t0-s1', '${PLAYER}', 'out')`
      )
    ])
    expect(await holds(GM)).toBe(1)
    await addPerson('1003', 'Rowan')
    await setSetting(env, SETTING_KEYS.adminUserId, '1003', 'c0')
    expect(await holds('1003')).toBe(1)
    expect(await holds(GM)).toBe(0)
    await env.DB.prepare("UPDATE users SET off_at = 1 WHERE discord_id = '1003'").run()
    expect(await holds(GM)).toBe(1)
  })
})

describe('a campaign’s page asks at once for what doesn’t wait on another answer', () => {
  it.each([
    ['signed out', undefined, 3],
    ['its player', PLAYER, 9],
    ['its GM', GM, 8]
  ])('%s', async (_, who, most) => {
    await campaigns(0, 1)
    await env.DB.batch([
      env.DB.prepare("UPDATE campaigns SET visibility = 'public'"),
      ...[-14, 1, 14].map(day =>
        env.DB.prepare(
          `INSERT INTO sessions (id, kind, campaign_id, starts_at, ends_at, state)
           VALUES ('t0-d${day}', 'campaign_session', 't0', unixepoch() + ${day * 86_400}, unixepoch() + ${day * 86_400 + 3600}, 'CONFIRMED')`
        )
      )
    ])
    const db = inRounds()
    const read = caller({ env: db.env, base: '/api/v1' })
    const res = await read('GET', '/homes/t0', who ? await as(who) : undefined)
    expect(res.status).toBe(200)
    const { home } = JSON.parse(await res.text()) as {
      home: { upcoming: unknown[]; roster: unknown[] }
    }
    expect(home.upcoming).toHaveLength(2)
    expect(home.roster).toHaveLength(2)
    expect(db.rounds()).toBeLessThanOrEqual(most)
  })
})
