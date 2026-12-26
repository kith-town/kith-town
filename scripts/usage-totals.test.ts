import { Database } from 'bun:sqlite'
import { expect, test } from 'bun:test'
import { usageIn } from './usage-totals'

const DAY = 86_400_000
const AT = new Date('2026-12-28T09:41:00Z')
const NOW = AT.getTime()

/** A database of these tables, each row an object. */
function made(tables: Record<string, Record<string, string | number | null>[]>): Database {
  const db = new Database(':memory:')
  for (const [name, rows] of Object.entries(tables)) {
    const columns = Object.keys(rows[0] ?? {})
    db.run(`CREATE TABLE ${name} (${columns.join(', ')})`)
    for (const row of rows)
      db.query(`INSERT INTO ${name} VALUES (${columns.map(() => '?').join(', ')})`).run(
        ...Object.values(row)
      )
  }
  return db
}

/** Days ago an account was made, and its sign-in last made or renewed. */
const account = (id: string, joined: number) => ({
  account_id: id,
  created_at: NOW - joined * DAY
})
const signIn = (id: string, renewed: number) => ({
  account_id: id,
  expires_at: NOW + (30 - renewed) * DAY
})

test('SalvageUnion.io: every Pilot, who came back and campaigns of two', () => {
  const db = made({
    account_totals: [{ pilots: 2 }, { pilots: 0 }],
    games: [{ pilots: 3 }],
    accounts: [
      account('back', 60),
      account('gone', 60),
      account('new', 3),
      account('once', 20),
      // There before the move to account ids, back three days after it.
      { account_id: 'moved', created_at: 1797941550000 }
    ],
    sessions: [
      signIn('back', 5),
      signIn('back', 1),
      signIn('gone', 31),
      signIn('new', 3),
      signIn('once', 20),
      { account_id: 'moved', expires_at: 1797941550000 + 33 * DAY }
    ],
    memberships: [{ game_id: 'a' }, { game_id: 'a' }, { game_id: 'b' }]
  })
  expect(usageIn('su-shared', db, AT)).toEqual({ characters: 5, cameBack: 2, campaigns: 1 })
})

test('Duality.town: finished characters only', () => {
  const body = {
    class: 'bard',
    subclass: 'troubadour',
    ancestry: 'elf',
    community: 'loreborne',
    primary: 'rapier',
    armor: 'leather-armor',
    potion: 'health',
    classItem: 0,
    traits: { agility: 2, strength: 0 },
    experiences: ['Sailor', 'Liar']
  }
  const saved = (over: object, deleted_at: number | null = null) => ({
    body: JSON.stringify({ ...body, ...over }),
    deleted_at
  })
  const db = made({
    characters: [
      saved({}),
      saved({}, NOW),
      saved({ potion: null }),
      saved({ traits: { agility: 2, strength: null } }),
      saved({ experiences: ['Sailor', ''] }),
      { body: '', deleted_at: null }
    ],
    accounts: [account('back', 60)],
    sessions: [signIn('back', 1)],
    table_seats: [{ table_id: 'a' }, { table_id: 'a' }]
  })
  expect(usageIn('dh-shared', db, AT)).toEqual({ characters: 1, cameBack: 1, campaigns: 1 })
})

test('Kith.town: campaigns of two that are on, and the week’s sessions by site', () => {
  const session = (campaign_id: string, daysAgo: number, state = 'PLAYED') => ({
    id: `${campaign_id}-${daysAgo}`,
    campaign_id,
    state,
    ends_at: Math.floor((NOW - daysAgo * DAY) / 1000)
  })
  const campaign = (id: string, state: string, off_at: number | null = null) => ({
    id,
    state,
    off_at
  })
  const member = (campaign_id: string, user_id: string, ghost = 0) => ({
    campaign_id,
    user_id,
    ghost
  })
  const signup = (target_id: string, user_id: string) => ({
    target_type: 'campaign_forming',
    target_id,
    user_id,
    state: 'in'
  })
  const db = made({
    sign_in_accounts: [account('back', 60)],
    sign_in_sessions: [signIn('back', 1)],
    campaigns: [
      campaign('su', 'RUNNING'),
      campaign('forming', 'FORMING'),
      campaign('ghosts', 'RUNNING'),
      campaign('ended', 'CONCLUDED'),
      campaign('off', 'RUNNING', 1)
    ],
    campaign_members: [
      ...['su', 'ended', 'off'].flatMap(id => [member(id, 'gm'), member(id, 'p')]),
      member('forming', 'gm'),
      member('ghosts', 'gm'),
      member('ghosts', 'p', 1)
    ],
    signups: [signup('forming', 'p'), signup('ghosts', 'p')],
    sessions: [
      session('su', 1),
      session('su', 8),
      session('su', 2, 'CANCELLED'),
      session('forming', 3),
      session('forming', 4)
    ],
    attendance: [
      ...['su-1', 'su-8', 'forming-3'].map(session_id => ({ session_id, attended: 1 })),
      // Held up, and never went ahead.
      { session_id: 'forming-4', attended: 0 }
    ],
    site_links: [{ campaign_id: 'su', site: 'salvageunion' }]
  })
  expect(usageIn('orrey', db, AT)).toEqual({
    cameBack: 1,
    campaigns: 2,
    played: 2,
    playedSalvageUnion: 1,
    playedDualityTown: 0
  })
})
