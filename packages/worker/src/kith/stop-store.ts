// The stop sign on a site without live rooms: kept in its database, pressed and taken down from a
// campaign's page, which asks for it while it is looked at (see ./index.ts). The rules are ./stop's.
import type { Sql } from '../d1/sql'
import type { StopHeard, StopRooms, StopStore } from './site'
import { forgetStopPresser, hearKithStop, NO_STOP, type StopState } from './stop'

/** {@link stopsInD1}'s table, as SQL a site copies into its own migrations. */
export const KITH_STOPS_SQL = `-- Each campaign's stop sign (kithtown/kith/worker): \`state\` is JSON, and \`version\` counts its changes.
create table if not exists kith_stops (
  id text primary key,
  state text not null,
  version integer not null
);
`

/** How often a change is worked out again because another landed first. */
const TRIES = 8

/** The stop sign of a site with no live rooms, kept over {@link KITH_STOPS_SQL}'s table. */
export function stopsInD1(sql: Sql): StopStore {
  const row = (id: string) =>
    sql.first<{ state: string; version: number }>(
      'select state, version from kith_stops where id = ?',
      id
    )
  const stateOf = (kept: { state: string } | null): StopState =>
    kept === null ? NO_STOP : (JSON.parse(kept.state) as StopState)
  return {
    read: async id => stateOf(await row(id)),
    async change(id, to) {
      for (let tries = 0; tries < TRIES; tries++) {
        const kept = await row(id)
        const before = stateOf(kept)
        const told = to(before)
        if (told.state === before) return told
        const version = kept?.version ?? 0
        const done = await sql.first(
          `insert into kith_stops (id, state, version) values (?1, ?2, ?3 + 1)
           on conflict (id) do update set state = excluded.state, version = excluded.version
           where kith_stops.version = ?3 returning version`,
          id,
          JSON.stringify(told.state),
          version
        )
        if (done !== null) return told
      }
      throw new Error('the stop sign kept changing: press it again')
    },
    drop: id => sql.run('delete from kith_stops where id = ?', id)
  }
}

/** Kith's word on campaign `id`'s sign, taken: what was taken down here that Kith still has up. */
export async function hearInStore(
  stops: StopStore,
  id: string,
  { rev, up }: StopHeard,
  /** The accounts in the campaign: somebody with two is known by the one they play with. */
  here: readonly string[]
): Promise<readonly string[]> {
  const one = (accounts: readonly string[]) =>
    accounts.find(account => here.includes(account)) ?? accounts[0] ?? null
  const presses = up.map(({ id: press, name, accounts, gms }) => ({
    id: press,
    name,
    account: one(accounts),
    gm: one(gms)
  }))
  const { lifted } = await stops.change(id, state =>
    hearKithStop(state, { rev, up: presses }, Date.now())
  )
  return lifted
}

/** Once they are off campaign `id`, nobody is told whose press of its stop sign was theirs. */
export async function unpressedIn(
  stops: StopRooms | StopStore,
  id: string,
  accounts: readonly string[]
): Promise<void> {
  // A room forgets its own as they leave it.
  if ('hear' in stops || accounts.length === 0) return
  await stops.change(id, state => ({
    state: state.presses.some(({ account }) => account !== null && accounts.includes(account))
      ? accounts.reduce(forgetStopPresser, state)
      : state
  }))
}
