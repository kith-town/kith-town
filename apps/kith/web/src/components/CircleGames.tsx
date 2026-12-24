import { useState, type FormEvent } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { Confirm } from '@kithtown/ui/react/confirm'
import { useCircleGameEdit, useCircleGames, type CircleGame, type CircleGameInput } from '../api.ts'
import { useMissing } from '../missing.tsx'
import { SubmitButton } from './SubmitButton.tsx'
import { SendButton } from './SendButton.tsx'
import { Failed, Unloaded } from './Notice.tsx'

/**
 * A circle's games, on its page: what its tables can play. Whoever runs the
 * circle adds them, changes them, and deletes one no table plays.
 */
export function CircleGames({ circleId }: { circleId: string }) {
  const games = useCircleGames(circleId)
  const edit = useCircleGameEdit(circleId)
  const [editing, setEditing] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<CircleGame | null>(null)
  const rows = games.data ?? []

  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>Game systems</h2>
      </div>
      <div className="panel-body stack" style={{ gap: 16 }}>
        <p className="muted">
          Rulebooks, like D&amp;D or Daggerheart. A campaign plays one of them.
        </p>
        <Unloaded what="This circle’s game systems" query={games} />
        {edit.isError ? <Failed>{edit.error.message}</Failed> : null}
        {games.isSuccess && rows.length === 0 ? (
          <p className="empty">None yet. Add the first below.</p>
        ) : null}
        {rows.length ? (
          <ul className="people-list roster-list">
            {rows.map(game =>
              editing === game.id ? (
                <li key={game.id}>
                  <GameForm
                    game={game}
                    busy={edit.isPending}
                    label="Save"
                    onCancel={() => setEditing(null)}
                    save={(input, done) =>
                      edit.mutate(
                        { gameId: game.id, input },
                        {
                          onSuccess: () => {
                            done()
                            setEditing(null)
                          }
                        }
                      )
                    }
                  />
                </li>
              ) : (
                <li key={game.id}>
                  <span className="stack" style={{ gap: 2, flex: '1 1 auto' }}>
                    <strong>
                      {game.name}
                      {game.staging ? <span className="muted"> · test game</span> : null}
                    </strong>
                    <span className="muted" style={{ fontSize: 13 }}>
                      {describe(game)}
                    </span>
                  </span>
                  <span className="row">
                    <SendButton
                      type="button"
                      variant="quiet"
                      sending={edit.isPending}
                      label={`Edit ${game.name}`}
                      onClick={() => setEditing(game.id)}
                    >
                      Edit
                    </SendButton>
                    {game.tables.length ? null : (
                      <SendButton
                        type="button"
                        variant="quiet"
                        sending={edit.isPending}
                        label={`Delete ${game.name}`}
                        onClick={() => setDeleting(game)}
                      >
                        Delete
                      </SendButton>
                    )}
                  </span>
                </li>
              )
            )}
          </ul>
        ) : null}
        {editing === null ? (
          <GameForm
            busy={edit.isPending}
            label="Add game system"
            save={(input, done) => edit.mutate({ input }, { onSuccess: done })}
          />
        ) : null}
      </div>
      <Confirm
        open={deleting !== null}
        heading={deleting ? `Delete ${deleting.name}?` : ''}
        message="No campaign plays it, so nothing else changes."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        danger
        onStConfirm={() => {
          const game = deleting
          setDeleting(null)
          if (game) edit.mutate({ gameId: game.id, remove: true })
        }}
        onStCancel={() => setDeleting(null)}
      />
    </section>
  )
}

function describe(game: CircleGame): string {
  const parts: string[] = []
  if (game.minPlayers && game.maxPlayers)
    parts.push(`${game.minPlayers}–${game.maxPlayers} players`)
  else if (game.maxPlayers) parts.push(`up to ${game.maxPlayers} players`)
  else if (game.minPlayers) parts.push(`${game.minPlayers}+ players`)
  if (game.defaultDurationMinutes)
    parts.push(`${Math.round((game.defaultDurationMinutes / 60) * 10) / 10} hours`)
  parts.push(game.tables.length ? game.tables.map(t => t.name).join(', ') : 'No campaign plays it')
  return parts.join(' · ')
}

const number = (text: string): number | null => (text.trim() === '' ? null : Number(text))

/** A new game, or one being changed. Cleared only once it is saved, so a refusal leaves it there to fix. */
function GameForm({
  game,
  busy,
  label,
  save,
  onCancel
}: {
  game?: CircleGame
  busy: boolean
  label: string
  save: (input: CircleGameInput, done: () => void) => void
  onCancel?: () => void
}) {
  const [name, setName] = useState(game?.name ?? '')
  const [min, setMin] = useState(game?.minPlayers?.toString() ?? '')
  const [max, setMax] = useState(game?.maxPlayers?.toString() ?? '')
  const [hours, setHours] = useState(
    game?.defaultDurationMinutes ? String(game.defaultDurationMinutes / 60) : ''
  )
  const id = game?.id ?? 'new'
  const needs = useMissing({ [`game-name-${id}`]: !name.trim() && 'Give it a name.' })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!needs.ready()) return
    const length = number(hours)
    save(
      {
        name: name.trim(),
        minPlayers: number(min),
        maxPlayers: number(max),
        defaultDurationMinutes: length === null ? null : Math.round(length * 60)
      },
      () => {
        if (game) return
        setName('')
        setMin('')
        setMax('')
        setHours('')
      }
    )
  }
  return (
    <form className="row" style={{ alignItems: 'flex-end', flex: '1 1 auto' }} onSubmit={submit}>
      <div className="field" style={{ flex: '2 1 200px' }}>
        <label htmlFor={`game-name-${id}`}>Name</label>
        <input
          id={`game-name-${id}`}
          value={name}
          maxLength={100}
          {...needs.mark(`game-name-${id}`)}
          onChange={e => setName(e.target.value)}
        />
        {needs.say(`game-name-${id}`)}
      </div>
      <div className="field" style={{ flex: '1 1 80px' }}>
        <label htmlFor={`game-min-${id}`}>Fewest</label>
        <input
          id={`game-min-${id}`}
          type="number"
          min={1}
          max={100}
          value={min}
          onChange={e => setMin(e.target.value)}
        />
      </div>
      <div className="field" style={{ flex: '1 1 80px' }}>
        <label htmlFor={`game-max-${id}`}>Most</label>
        <input
          id={`game-max-${id}`}
          type="number"
          min={1}
          max={100}
          value={max}
          onChange={e => setMax(e.target.value)}
        />
      </div>
      <div className="field" style={{ flex: '1 1 80px' }}>
        <label htmlFor={`game-hours-${id}`}>Hours</label>
        <input
          id={`game-hours-${id}`}
          type="number"
          min={0.5}
          max={24}
          step={0.5}
          value={hours}
          onChange={e => setHours(e.target.value)}
        />
      </div>
      <SubmitButton sending={busy}>{label}</SubmitButton>
      {onCancel ? (
        <Button type="button" variant="quiet" onClick={onCancel}>
          Cancel
        </Button>
      ) : null}
    </form>
  )
}
