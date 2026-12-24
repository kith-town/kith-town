import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { auditActors, auditPage, type AuditRow } from '../src/console/audit.ts'
import { changeLine, type Names } from '../src/console/change-words.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { resetSettings } from './reset-settings.ts'
import { addPerson } from './rows.ts'

/**
 * The audit log.
 *
 * Two things can be wrong with it and both are invisible from the page: the
 * pager can skip or repeat a row, and the gate can be re-decided per row. An
 * audit log grows at the head, so the pager is tested against a write landing
 * between two fetches — which is the ordinary case, not an edge one.
 */
const NOW = new Date('2026-09-14T18:51:00Z')
const seconds = Math.floor(NOW.getTime() / 1000)
const ORGANISER_ROLE = 'role-organiser'

let roles = [ORGANISER_ROLE]

/** One entry. `at` is seconds from NOW, so a whole page can share a second. */
async function entry(
  id: string,
  at: number,
  over: Partial<typeof schema.auditLog.$inferInsert> = {}
) {
  await db(env)
    .insert(schema.auditLog)
    .values({
      id,
      actorUserId: '1001',
      action: 'campaign.update',
      targetType: 'campaign',
      targetId: 'age-of-umbra',
      createdAt: seconds + at,
      ...over
    })
  return id
}

beforeEach(async () => {
  roles = [ORGANISER_ROLE]
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.includes('/members/')) return Response.json({ roles })
    return new Response('unexpected', { status: 500 })
  }) as typeof fetch

  for (const table of [
    'audit_log',
    'sign_in_sessions',
    'sign_in_accounts',
    'users',
    'settings',
    'circle_settings'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await addPerson('1001', 'alx')
})

describe('the pager', () => {
  it('neither skips nor repeats when something is written between two pages', async () => {
    for (let i = 0; i < 6; i++) await entry(`e${i}`, i)

    const first = await auditPage(env, { limit: 3 })
    expect(first.rows.map(row => row.id)).toEqual(['e5', 'e4', 'e3'])
    expect(first.cursor).not.toBeNull()

    // The log grows at the head while somebody is reading it. This is the
    // ordinary case for an audit log, not an edge one — and it is exactly what
    // `LIMIT 3 OFFSET 3` gets wrong, shifting every later row down by one and
    // showing `e3` twice.
    await entry('e6', 6)

    const second = await auditPage(env, {
      limit: 3,
      cursor: first.cursor ?? undefined
    })

    expect(second.rows.map(row => row.id)).toEqual(['e2', 'e1', 'e0'])
    expect(second.cursor).toBeNull()
  })

  it('pages through rows written in the same second', async () => {
    for (const id of ['a', 'b', 'c', 'd']) await entry(id, 0)

    const first = await auditPage(env, { limit: 2 })
    const second = await auditPage(env, {
      limit: 2,
      cursor: first.cursor ?? undefined
    })

    // The tie-break on id is the only thing making this pageable. Without it a
    // cursor of "older than this second" would skip the rest of the second.
    const seen = [...first.rows, ...second.rows].map(row => row.id)
    expect(new Set(seen).size).toBe(4)
    expect(seen).toEqual(['d', 'c', 'b', 'a'])
  })

  it('says there is no next page rather than returning an empty one', async () => {
    await entry('only', 0)
    expect((await auditPage(env, { limit: 3 })).cursor).toBeNull()
  })

  it('ignores a cursor it did not mint', async () => {
    await entry('e0', 0)
    expect((await auditPage(env, { cursor: 'nonsense' })).rows).toHaveLength(1)
  })
})

describe('filtering', () => {
  it("returns only that actor's rows", async () => {
    await addPerson('2002', 'bea')
    await entry('mine', 0)
    await entry('theirs', 1, { actorUserId: '2002' })
    await entry('the clock', 2, { actorUserId: null })

    const page = await auditPage(env, { actorUserId: '2002' })
    expect(page.rows.map(row => row.id)).toEqual(['theirs'])
  })

  it("returns only that target's rows", async () => {
    await entry('campaign', 0)
    await entry('game', 1, { targetType: 'game', targetId: 'blades' })

    expect((await auditPage(env, { targetType: 'game' })).rows.map(r => r.id)).toEqual(['game'])
  })

  it('lists the actors that appear, and never the clock', async () => {
    await addPerson('2002', 'bea')
    await entry('mine', 0)
    await entry('theirs', 1, { actorUserId: '2002' })
    await entry('clock', 2, { actorUserId: null })

    // Null is the clock. It acts on nobody's behalf, so it is not somebody you
    // can filter by.
    expect(await auditActors(env)).toEqual([
      { userId: '1001', name: 'alx' },
      { userId: '2002', name: 'bea' }
    ])
  })
})

describe('the line', () => {
  const base: AuditRow = {
    id: 'e',
    actorUserId: '1001' as AuditRow['actorUserId'],
    actorName: 'Morgan',
    action: 'campaign.transition',
    targetType: 'campaign',
    targetId: 'rust',
    detail: { before: 'RUNNING', after: 'HIATUS' },
    createdAt: seconds
  }
  const names: Names = {
    campaigns: new Map([['rust', 'The Rust Road']]),
    games: new Map(),
    sessions: new Map([['s5', { name: 'Session 5', campaignId: 'rust' }]]),
    people: new Map([
      ['1001', 'Morgan'],
      ['2002', 'Ada']
    ])
  }
  const says = (over: Partial<AuditRow>) => changeLine({ ...base, ...over }, names)
  const night = { targetType: 'session', targetId: 's5', detail: {} }

  it.each([
    [{}, 'Morgan put The Rust Road on a break.'],
    [
      { detail: { before: 'HIATUS', after: 'RUNNING' } },
      'Morgan put The Rust Road back on after a break.'
    ],
    [
      { ...night, action: 'session.veto', actorName: 'Ada' },
      'Ada can’t make The Rust Road, Session 5. It’s on hold.'
    ],
    [
      { ...night, action: 'session.unlock' },
      'Morgan unlocked the date of The Rust Road, Session 5.'
    ],
    [
      { action: 'member.remove', detail: { userId: '2002' } },
      'Morgan took Ada out of The Rust Road.'
    ],
    [{ action: 'member.remove', detail: { userId: '1001' } }, 'Morgan left The Rust Road.'],
    [
      {
        action: 'member.update',
        detail: {
          userId: '2002',
          before: { role: 'player', ghost: 0 },
          after: { role: 'player', ghost: 1 }
        }
      },
      'Morgan made Ada a ghost in The Rust Road.'
    ],
    [
      { action: 'campaign.update', detail: { after: { capacity: 5, recurrenceAnchor: 1 } } },
      'Morgan changed the seats and regular time of The Rust Road.'
    ],
    [
      {
        targetType: 'link',
        targetId: 'l',
        action: 'link.remove',
        detail: { before: { targetId: 'rust' } }
      },
      'Morgan took a link off The Rust Road.'
    ],
    [
      { targetType: 'setting', targetId: 'timezone', action: 'setting.update' },
      'Morgan changed time zone in this circle’s settings.'
    ]
  ] as [Partial<AuditRow>, string][])('says %j in a sentence', (over, line) => {
    expect(says(over)).toBe(line)
  })

  it('says Kith.town when the clock did it, and somebody for an account that has gone', () => {
    expect(says({ actorUserId: null, actorName: null })).toMatch(/^Kith\.town put /)
    expect(says({ actorName: null })).toMatch(/^Somebody put /)
  })

  it('still reads for an action it has no words for, or a target that has gone', () => {
    expect(says({ action: 'campaign.something-new' })).toBe('Morgan changed The Rust Road.')
    expect(says({ ...night, targetId: 'gone', action: 'session.lock' })).toBe(
      'Morgan locked the date of a session.'
    )
    expect(says({ targetType: 'moon', action: 'moon.phase' })).toBe(
      'Morgan changed something in this circle.'
    )
  })
})
