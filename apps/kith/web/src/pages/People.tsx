import { useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { DataTable } from '@kithtown/ui/react/data-table'
import { Status } from '@kithtown/ui/react/status'
import { GhostMain, Ghosts } from '../components/Ghosts.tsx'
import { useTogether } from '../together.ts'
import { usePeople, type PersonAtYourTables } from '../people.ts'
import { useGhostEdit } from '../roster.ts'
import { initials, onDay } from '../format.ts'
import { SendButton } from '../components/SendButton.tsx'
import { Failed, Unloaded } from '../components/Notice.tsx'
import { SplitPage } from '../components/SplitPage.tsx'

const DMS: Record<
  PersonAtYourTables['dms'],
  { label: string; tone: 'success' | 'danger' | 'neutral' }
> = {
  open: { label: 'Open', tone: 'success' },
  closed: { label: 'Closed', tone: 'danger' },
  unknown: { label: 'Not tried', tone: 'neutral' }
}

/**
 * People: everybody in the campaigns you run, with how often they
 * came, when they last couldn't, whether the bot reaches them, and who they
 * play. Somebody signed up to a campaign still forming is here too. Information for whoever runs the table, never a consequence. A seat
 * can be made a ghost here (an old player still holding the role); ghosts are
 * listed under Ghosts, where they can be brought back. Its table takes the whole width.
 */
export function People() {
  const people = usePeople()
  const ghost = useGhostEdit()
  const [find, setFind] = useState('')
  const together = useTogether()
  const query = find.trim().toLowerCase()
  const found = (people.data ?? []).filter(
    p =>
      !query ||
      p.person.name.toLowerCase().includes(query) ||
      p.characters.some(c => c.toLowerCase().includes(query))
  )
  // Somebody who is a ghost everywhere you run is only under Ghosts.
  const rows = found.filter(p => p.tables.some(t => !t.ghost))
  const ghostSeats = found.flatMap(p =>
    p.tables.filter(t => t.ghost).map(table => ({ person: p, table }))
  )
  const setGhost = (userId: string, tableId: string, on: boolean) =>
    ghost.mutate({ userId, tableId, ghost: on })
  return (
    <PeopleFrame>
      <div className="stack halves-main" {...together}>
        <Ghosts when={together} />
        {people.data?.length ? (
          <div className="field" style={{ width: 260 }}>
            <input
              aria-label="Find someone"
              placeholder="Find someone"
              value={find}
              onChange={e => setFind(e.target.value)}
            />
          </div>
        ) : null}
        <Unloaded what="The people in your circles" query={people} />
        {ghost.isError ? <Failed>{ghost.error.message}</Failed> : null}
        {people.isSuccess && people.data.length === 0 ? (
          <p className="empty">Nobody is in a campaign you run yet.</p>
        ) : null}
        {people.data?.length ? (
          <DataTable>
            {/* Its columns are set, not fitted to the rows, so a search never moves them. */}
            <table className="people-table">
              <colgroup>
                {['17%', '20%', '11%', '12%', '12%', '13%', '15%'].map((width, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns are positions
                  <col key={i} style={{ width }} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Campaigns</th>
                  <th>Attendance</th>
                  <th>Last out</th>
                  <th>DMs</th>
                  <th>Characters</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map(row => (
                  <PersonRow
                    key={row.person.id}
                    row={row}
                    busy={ghost.isPending}
                    makeGhost={tableId => setGhost(row.person.id, tableId, true)}
                  />
                ))}
              </tbody>
            </table>
          </DataTable>
        ) : null}
        {people.data?.length && found.length === 0 ? (
          <p className="muted">Nobody here by that name.</p>
        ) : null}
        {ghostSeats.length ? (
          <section className="stack" style={{ gap: 12 }}>
            <h2>Ghosts</h2>
            <p className="muted">They keep their seat, but aren’t counted, asked or reminded.</p>
            <DataTable>
              <table style={{ tableLayout: 'fixed' }}>
                <thead>
                  <tr>
                    <th>Person</th>
                    <th>Campaign</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {ghostSeats.map(({ person, table }) => (
                    <tr key={`${person.person.id}:${table.id}`}>
                      <td>
                        <span className="row" style={{ gap: 10, flexWrap: 'nowrap' }}>
                          <strong>{person.person.name}</strong>
                          {person.bot ? <Status tone="neutral">Bot</Status> : null}
                        </span>
                      </td>
                      <td>
                        <Link to="/games/$slug" params={{ slug: table.id }}>
                          {table.name}
                        </Link>
                      </td>
                      <td>
                        <SendButton
                          size="sm"
                          type="button"
                          sending={ghost.isPending}
                          onClick={() => setGhost(person.person.id, table.id, false)}
                        >
                          Bring back
                        </SendButton>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTable>
          </section>
        ) : null}
      </div>
    </PeopleFrame>
  )
}

const PeopleFrame = ({ children }: { children: ReactNode }) => (
  <SplitPage
    over={
      <Link to="/games" className="halves-back">
        Campaigns
      </Link>
    }
    name="People"
  >
    {children}
  </SplitPage>
)

/** People before its answers. */
export const PeopleBlank = () => (
  <PeopleFrame>
    <GhostMain />
  </PeopleFrame>
)

function PersonRow({
  row,
  busy,
  makeGhost
}: {
  row: PersonAtYourTables
  busy: boolean
  makeGhost: (tableId: string) => void
}) {
  const dms = row.botDms ? DMS[row.dms] : { label: 'Turned off', tone: 'neutral' as const }
  const seats = row.tables.filter(table => !table.ghost)
  const playing = seats.filter(table => table.role === 'player' && !table.signedUp)
  return (
    <tr>
      <td>
        <span className="row" style={{ gap: 10, flexWrap: 'nowrap' }}>
          <span className="avatar" style={{ width: 28, height: 28, fontSize: 11 }}>
            {row.person.avatarUrl ? (
              <img src={row.person.avatarUrl} alt="" />
            ) : (
              initials(row.person.name)
            )}
          </span>
          <strong>{row.person.name}</strong>
        </span>
      </td>
      <td>
        {seats.map((table, i) => (
          <span key={table.id}>
            {i ? ', ' : ''}
            <Link to="/games/$slug" params={{ slug: table.id }}>
              {table.name}
            </Link>
            {table.role === 'gm' ? ' (GM)' : table.signedUp ? ' (signed up)' : ''}
          </span>
        ))}
      </td>
      <td className="num">
        {row.played ? (
          `${row.attended} of ${row.played}`
        ) : (
          <span className="muted">Nothing played yet</span>
        )}
      </td>
      <td className="muted">
        {row.lastOut
          ? `${onDay(row.lastOut.startsAt)}${row.lastOut.note ? `, “${row.lastOut.note}”` : ''}`
          : 'Never'}
      </td>
      <td>
        <Status tone={dms.tone}>{dms.label}</Status>
      </td>
      <td className="muted">{row.characters.length ? row.characters.join(', ') : '–'}</td>
      <td>
        {playing.length ? (
          <select
            className="ghost-pick"
            aria-label={`Make ${row.person.name} a ghost`}
            value=""
            disabled={busy}
            onChange={e => (e.target.value ? makeGhost(e.target.value) : undefined)}
          >
            <option value="">Ghost at…</option>
            {playing.map(table => (
              <option key={table.id} value={table.id}>
                {table.name}
              </option>
            ))}
          </select>
        ) : null}
      </td>
    </tr>
  )
}
