import { useState, type FormEvent } from 'react'
import { Link } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { type AwayDates, clashOf } from '../../../src/availability/fits.ts'
import { useAgenda } from '../api.ts'
import { type Own, useAvailability, useSetAvailability } from '../availability.ts'
import { isoDay, stamp } from '../format.ts'
import { useMissing } from '../missing.tsx'
import { shownZone } from '../zone.ts'
import { silenceIsYes } from './AgendaRow.tsx'
import { Failed, Unloaded } from './Notice.tsx'
import { SubmitButton } from './SubmitButton.tsx'

/** Monday first, so a weekend stays together. */
const WEEK = [1, 2, 3, 4, 5, 6, 0]
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'long', timeZone: 'UTC' })
/** January 7, 2024 was a Sunday. */
const dayName = (day: number) => weekday.format(new Date(Date.UTC(2024, 0, 7 + day)))

const plainDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' })
const at = (day: string) => new Date(`${day}T00:00:00Z`)
const between = ({ from, until }: AwayDates) => plainDate.formatRange(at(from), at(until))

/** On Account: the days of the week you can usually play, and the dates you are away. */
export function WhenYouCanPlay() {
  const own = useAvailability()
  const { say, refused } = useSetAvailability()
  if (!own.data) return <Unloaded what="When you can play" query={own} />
  const { days, away } = own.data
  return (
    <section className="panel" id="can-play">
      <h2 className="panel-head label">When you can play</h2>
      <div className="panel-body stack gap-12">
        <p className="muted">
          The GMs of campaigns you’re in see this when they pick a date. Other players don’t.
        </p>
        <fieldset>
          <legend>Days you can usually play</legend>
          <div className="row gap-16" style={{ rowGap: 0 }}>
            {WEEK.map(day => (
              <label key={day} className="check">
                <input
                  type="checkbox"
                  checked={days.includes(day)}
                  onChange={event =>
                    void say({
                      days: event.target.checked
                        ? [...days, day]
                        : days.filter(other => other !== day)
                    })
                  }
                />{' '}
                {dayName(day)}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="stack gap-8">
          <h3>Dates you’re away</h3>
          {away.length ? (
            <ul className="plan-list">
              {away.map(dates => (
                <li key={`${dates.from} ${dates.until}`}>
                  <span>{between(dates)}</span>
                  <Button
                    size="sm"
                    label={`Take off ${between(dates)}`}
                    onClick={() => void say({ away: away.filter(other => other !== dates) })}
                  >
                    Take off
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          <AddAway
            add={dates => {
              const others = away.filter(
                one => one.from !== dates.from || one.until !== dates.until
              )
              return say({
                away: [...others, dates].sort((a, b) => a.from.localeCompare(b.from))
              })
            }}
          />
          <StillDown own={own.data} />
        </div>
        {refused ? <Failed>{refused}</Failed> : null}
      </div>
    </section>
  )
}

const NONE: AwayDates = { from: '', until: '' }

/** `add` says whether they were kept. */
function AddAway({ add }: { add: (dates: AwayDates) => Promise<boolean> }) {
  const [sending, setSending] = useState(false)
  const [dates, setDates] = useState(NONE)
  const today = isoDay(new Date())
  const { from, until } = dates
  const needs = useMissing({
    'away-from': !from && 'Pick the first day.',
    'away-until': !until
      ? 'Pick the last day.'
      : until < from
        ? 'Pick a last day after the first.'
        : until < today && 'That’s over already. Pick a later day.'
  })
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!needs.ready()) return
    setSending(true)
    const kept = await add(dates)
    setSending(false)
    if (!kept) return
    setDates(NONE)
    needs.reset()
  }
  const field = (which: 'from' | 'until', label: string) => (
    <div className="field" style={{ flex: '0 1 180px' }}>
      <label htmlFor={`away-${which}`}>{label}</label>
      <input
        id={`away-${which}`}
        type="date"
        min={which === 'until' && from > today ? from : today}
        value={dates[which]}
        {...needs.mark(`away-${which}`)}
        onChange={event => setDates({ ...dates, [which]: event.target.value })}
      />
      {needs.say(`away-${which}`)}
    </div>
  )
  return (
    // Its own words say what is missing, not the browser's.
    <form className="stack gap-8" aria-label="Add dates you’re away" noValidate onSubmit={submit}>
      <div className="row">
        {field('from', 'First day away')}
        {field('until', 'Last day away')}
      </div>
      <div className="row">
        <SubmitButton sending={sending}>Add dates</SubmitButton>
      </div>
    </form>
  )
}

/** Being away answers no session, so those you still count as coming to are said here. */
function StillDown({ own }: { own: Own }) {
  const rows = useAgenda('mine').data?.rows ?? []
  const down = rows.filter(
    row =>
      row.canAnswer &&
      row.state !== 'CANCELLED' &&
      row.myIntent !== 'out' &&
      (row.myIntent === 'in' || silenceIsYes(row)) &&
      clashOf({ ...own, timezone: own.timezone ?? shownZone() }, row.startsAt) === 'away'
  )
  if (down.length === 0) return null
  return (
    <div className="stack gap-4" role="status">
      <p>
        You’re still down as coming to {down.length === 1 ? 'this session' : 'these sessions'} while
        you’re away.{' '}
        <Link to="/agenda">Say you can’t make {down.length === 1 ? 'it' : 'them'}</Link>
      </p>
      <ul className="plan-list">
        {down.map(row => (
          <li key={row.sessionId}>
            <span>
              {row.title}, {stamp(row.startsAt)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
