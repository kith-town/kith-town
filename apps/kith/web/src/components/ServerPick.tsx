import { useEffect, useRef, useState } from 'react'
import type { Person } from '../api.ts'
import { useServerParts, useServerPeople } from '../places.ts'

/**
 * Pickers for a circle's Discord server, so nobody copies an id out of
 * Discord's developer mode: its channels and roles as a list, its people found
 * by name. When Kith can't read the server (none connected yet, or the bot
 * lacks a permission), each falls back to a box for the id, as before.
 */

const ID = /^\d{15,22}$/

export function ServerSelect({
  circleId,
  id,
  value,
  onChange,
  what,
  blank = 'Not set',
  describedBy
}: {
  circleId: string | undefined
  id: string
  value: string
  onChange: (value: string) => void
  what: 'channel' | 'voice' | 'role'
  blank?: string
  /** The id of what is said under it. */
  describedBy?: string | undefined
}) {
  const parts = useServerParts(circleId)
  const data = parts.data
  if (!data?.connected) {
    return (
      <input
        id={id}
        value={value}
        aria-describedby={describedBy}
        inputMode="numeric"
        placeholder={
          parts.isLoading
            ? ''
            : blank === 'Not set'
              ? `Discord ${what === 'role' ? 'role' : 'channel'} id`
              : blank
        }
        onChange={e => onChange(e.target.value)}
      />
    )
  }
  const options =
    what === 'role'
      ? data.roles.map(r => ({ id: r.id, label: `@${r.name}` }))
      : data.channels
          .filter(c => c.voice === (what === 'voice'))
          .map(c => ({ id: c.id, label: what === 'voice' ? c.name : `#${c.name}` }))
  const known = value === '' || options.some(o => o.id === value)
  return (
    <select
      id={id}
      value={value}
      aria-describedby={describedBy}
      onChange={e => onChange(e.target.value)}
    >
      <option value="">{blank}</option>
      {known ? null : (
        <option value={value}>
          {what === 'role' ? 'A role' : 'A channel'} not listed here ({value})
        </option>
      )}
      {options.map(o => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

/**
 * Find somebody by the name they go by in the server, and pick them. A
 * Discord id pasted in still works, for anybody the search can't see, but
 * nobody is asked for one: `otherwise` says what to do instead.
 * `suggestions` are offered before anything is typed (the people at a
 * circle's tables, say). `onPick` calls `done` once the pick is saved, and only
 * then is the box cleared, so a refused id is still there to fix.
 */
export function PersonPick({
  circleId,
  id,
  label,
  action,
  otherwise,
  busy = false,
  suggestions = [],
  onPick
}: {
  circleId: string | undefined
  id: string
  label: string
  action: string
  /** What to do about somebody the search doesn't find. */
  otherwise: string
  busy?: boolean
  suggestions?: Person[]
  onPick: (userId: string, done: () => void) => void
}) {
  const [q, setQ] = useState('')
  const typed = q.trim()
  // One search once typing pauses, not one per key: each asks Discord.
  const [asked, setAsked] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setAsked(typed), 300)
    return () => clearTimeout(timer)
  }, [typed])
  const people = useServerPeople(circleId, asked)
  // With no server the search still finds people from the circle's other campaigns.
  const server = useServerParts(circleId).data?.connected !== false
  const box = useRef<HTMLInputElement>(null)
  // The button that picked somebody goes with the search: the keyboard is back in the box.
  const pick = (who: string) =>
    onPick(who, () => {
      setQ('')
      box.current?.focus()
    })
  const waiting = typed !== asked || people.isFetching
  // Never the last search's people under a name they don't match.
  const found: Person[] = typed === '' ? suggestions : waiting ? [] : (people.data?.people ?? [])
  return (
    <div className="person-pick stack" style={{ gap: 6 }}>
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          ref={box}
          value={q}
          autoComplete="off"
          placeholder="Start typing a name"
          onChange={e => setQ(e.target.value)}
        />
      </div>
      <p className="visually-hidden" role="status">
        {typed.length >= 2 && !waiting && found.length
          ? found.length === 1
            ? `${found[0]?.name ?? 'One person'} found.`
            : `${found.length} people found.`
          : ''}
      </p>
      {ID.test(typed) ? (
        <div className="row">
          <button type="button" className="btn" disabled={busy} onClick={() => pick(typed)}>
            {action}: Discord id {typed}
          </button>
        </div>
      ) : found.length && (typed === '' || typed.length >= 2) ? (
        <ul
          className="person-pick-list"
          aria-label={typed === '' ? 'People in the circle’s campaigns' : 'People found'}
        >
          {found.map(p => (
            <li key={p.id}>
              <span className="person-pick-name">
                {p.avatarUrl ? <img src={p.avatarUrl} alt="" width="24" height="24" /> : null}
                {p.name}
              </span>
              <button
                type="button"
                className="btn"
                aria-disabled={busy || undefined}
                onClick={() => (busy ? undefined : pick(p.id))}
              >
                {action}
                <span className="visually-hidden"> {p.name}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : typed.length < 2 || waiting ? null : people.isError || !circleId ? (
        <p className="muted" role="status" style={{ fontSize: 13 }}>
          Kith.town can’t search for them just now. {otherwise}
        </p>
      ) : (
        <p className="muted" role="status" style={{ fontSize: 13 }}>
          Nobody by that name in {server ? 'the server' : 'your circle’s campaigns'}. {otherwise}
        </p>
      )}
    </div>
  )
}
