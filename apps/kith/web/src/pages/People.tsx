import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { Dialog } from '@kithtown/ui/react/dialog'
import { Menu } from '@kithtown/ui/react/menu'
import { Status } from '@kithtown/ui/react/status'
import { CampaignsSide } from '../components/CampaignsSide.tsx'
import { Face } from '../components/Face.tsx'
import { GhostMain, Ghosts } from '../components/Ghosts.tsx'
import { useTogether } from '../together.ts'
import { usePeople, type PersonAtYourTables } from '../people.ts'
import { useGhostEdit } from '../roster.ts'
import { useListPlace } from '../said.ts'
import { SendButton } from '../components/SendButton.tsx'
import { Failed, Unloaded } from '../components/Notice.tsx'
import { SplitPage } from '../components/SplitPage.tsx'

type Table = PersonAtYourTables['tables'][number]

const people = (n: number) => (n === 1 ? '1 person' : `${n} people`)

/**
 * People: everybody in the campaigns you run, a short row each: which campaigns, who they play and
 * how often they came. Somebody signed up to a campaign still forming is here too. Information for
 * whoever runs the campaign, never a consequence. A seat can be made a ghost here (an old player
 * still holding the role); ghosts are listed under Ghosts, where they can be brought back.
 */
export function People() {
  const everybody = usePeople()
  const ghost = useGhostEdit()
  const [find, setFind] = useState('')
  const [said, setSaid] = useState<{ words: string; undo?: () => void } | null>(null)
  const together = useTogether()
  const query = find.trim().toLowerCase()
  const found = (everybody.data ?? []).filter(
    p =>
      !query ||
      p.person.name.toLowerCase().includes(query) ||
      p.characters.some(c => c.toLowerCase().includes(query))
  )
  // Somebody who is a ghost everywhere you run is only under Ghosts.
  const rows = found.filter(p => p.tables.some(t => !t.ghost))
  const ghostSeats = found.flatMap(p =>
    p.tables.filter(t => t.ghost).map(table => ({ person: p.person, bot: p.bot, table }))
  )
  const list = useListPlace<HTMLUListElement>(rows.length)
  const ghosts = useListPlace<HTMLUListElement>(ghostSeats.length)
  // Said once the typing stops, not at every key.
  const [heard, setHeard] = useState('')
  const outcome = !query ? '' : found.length ? `${people(found.length)} found.` : ''
  useEffect(() => {
    const timer = setTimeout(() => setHeard(outcome), 500)
    return () => clearTimeout(timer)
  }, [outcome])
  const setGhost = (person: PersonAtYourTables['person'], table: Table, on: boolean) => {
    setSaid(null)
    if (on) list.going(rows.findIndex(row => row.person.id === person.id))
    else
      ghosts.going(
        ghostSeats.findIndex(seat => seat.person.id === person.id && seat.table.id === table.id)
      )
    ghost.mutate(
      { userId: person.id, tableId: table.id, ghost: on },
      {
        onSuccess: () =>
          setSaid(
            on
              ? {
                  words: `${person.name} is a ghost in ${table.name} now. They keep their seat.`,
                  undo: () => setGhost(person, table, false)
                }
              : { words: `${person.name} is back in ${table.name}.` }
          )
      }
    )
  }
  return (
    <PeopleFrame>
      <div className="stack halves-main" {...together}>
        <Ghosts when={together} />
        {everybody.data?.length ? (
          <div className="people-find">
            <input
              aria-label="Find someone"
              placeholder="Find someone"
              value={find}
              onChange={e => setFind(e.target.value)}
            />
            <span className="muted">{people(everybody.data.length)} in your campaigns</span>
            <span className="visually-hidden" role="status">
              {heard}
            </span>
          </div>
        ) : null}
        <Unloaded what="The people you play with" query={everybody} />
        {ghost.isError ? <Failed>{ghost.error.message}</Failed> : null}
        <div className="said-line">
          <p role="status">{said?.words ?? ''}</p>
          {said?.undo ? (
            <SendButton size="sm" sending={ghost.isPending} onClick={said.undo}>
              Undo
            </SendButton>
          ) : null}
        </div>
        {everybody.isSuccess && everybody.data.length === 0 ? (
          <p className="empty">Nobody is in a campaign you run yet.</p>
        ) : null}
        {rows.length ? (
          <section className="panel" aria-label="People">
            <ul className="short-rows people-rows" ref={list.list}>
              {rows.map(row => (
                <PersonRow
                  key={row.person.id}
                  row={row}
                  makeGhost={table => {
                    if (!ghost.isPending) setGhost(row.person, table, true)
                  }}
                />
              ))}
            </ul>
          </section>
        ) : null}
        {everybody.data?.length && found.length === 0 ? (
          <p className="muted" role="status">
            Nobody here by that name.
          </p>
        ) : null}
        {ghostSeats.length ? (
          <section className="panel">
            <div className="panel-head label">
              <h2>Ghosts</h2>
              <span className="head-note">
                They keep their seat, but aren’t counted, asked or reminded
              </span>
            </div>
            <ul className="short-rows" ref={ghosts.list}>
              {ghostSeats.map(({ person, bot, table }) => (
                <li key={`${person.id}:${table.id}`}>
                  <Face person={person} />
                  <div className="short-row-words">
                    <strong>{person.name}</strong>
                    {bot ? (
                      <>
                        {' '}
                        <Status tone="neutral">Bot</Status>
                      </>
                    ) : null}
                    <p className="muted">{table.name}</p>
                  </div>
                  <div className="short-row-acts">
                    <SendButton
                      size="sm"
                      label={`Bring back ${person.name} to ${table.name}`}
                      sending={ghost.isPending}
                      onClick={() => setGhost(person, table, false)}
                    >
                      Bring back
                    </SendButton>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </PeopleFrame>
  )
}

const PeopleFrame = ({ children }: { children: ReactNode }) => (
  <SplitPage name="People" sideLabel="Which campaigns" side={<CampaignsSide current="people" />}>
    {children}
  </SplitPage>
)

/** People before its answers. */
export const PeopleBlank = () => (
  <PeopleFrame>
    <GhostMain />
  </PeopleFrame>
)

/** Who they are there, where it isn't a player with a seat. */
const as = (table: Table) => (table.role === 'gm' ? ' (GM)' : table.signedUp ? ' (signed up)' : '')

function playing({ characters, charactersAway }: PersonAtYourTables, seats: Table[]): string {
  const [first, ...rest] = characters
  if (!first && charactersAway.length)
    return `Couldn’t load their character from ${charactersAway.join(' or ')}`
  if (!first) return seats.every(table => table.role === 'gm') ? '' : 'No character yet'
  return `Plays ${first}${rest.length ? ` and ${rest.length} more` : ''}`
}

function PersonRow({
  row,
  makeGhost
}: {
  row: PersonAtYourTables
  makeGhost: (table: Table) => void
}) {
  const [asking, setAsking] = useState(false)
  const seats = row.tables.filter(table => !table.ghost)
  const players = seats.filter(table => table.role === 'player' && !table.signedUp)
  const beneath = [
    playing(row, seats),
    row.botDms && row.dms === 'closed' ? 'Bot DMs don’t reach them' : ''
  ].filter(Boolean)
  return (
    <li>
      <Face person={row.person} />
      <strong className="people-name">{row.person.name}</strong>
      <div className="short-row-words">
        <p>
          {seats.map((table, at) => (
            <Fragment key={table.id}>
              {at === 0 ? '' : at === seats.length - 1 ? ' and ' : ', '}
              <Link to="/games/$slug" params={{ slug: table.id }}>
                {table.name}
              </Link>
              {as(table)}
            </Fragment>
          ))}
        </p>
        {beneath.length ? <p className="muted">{beneath.join('. ')}</p> : null}
      </div>
      <span className="people-played muted num">
        {row.played ? `Came to ${row.attended} of ${row.played}` : 'Nothing played yet'}
      </span>
      <div className="short-row-acts">
        {players.length ? (
          <Menu label={`More for ${row.person.name}`}>
            <button
              type="button"
              className="explained"
              onClick={() => (players.length === 1 ? makeGhost(players[0]!) : setAsking(true))}
            >
              <span>
                Make a ghost
                <small>Keeps the seat. Not counted, asked or reminded.</small>
              </span>
            </button>
          </Menu>
        ) : null}
        <Dialog
          open={asking}
          heading={`Make ${row.person.name} a ghost in which campaign?`}
          onStClose={() => setAsking(false)}
        >
          <div className="stack gap-8">
            {players.map(table => (
              <Button
                key={table.id}
                onClick={() => {
                  setAsking(false)
                  makeGhost(table)
                }}
              >
                {table.name}
              </Button>
            ))}
          </div>
          <Button slot="actions" onClick={() => setAsking(false)}>
            Cancel
          </Button>
        </Dialog>
      </div>
    </li>
  )
}
