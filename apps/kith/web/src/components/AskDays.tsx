import { useState } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { clashOf } from '../../../src/availability/fits.ts'
import { type Party, useClashes, useParty } from '../availability.ts'
import { dayOf, fullWhen } from '../format.ts'
import { type DaysToOffer, useDaysToOffer } from '../inbox.ts'
import { useMissing } from '../missing.tsx'
import { type Day, DayRows, daysMissing, MAX_DAYS, nextKey } from './DayRows.tsx'
import { hoursAt, spanOf } from './HoursFields.tsx'
import { SubmitButton } from './SubmitButton.tsx'
import { SendButton } from './SendButton.tsx'
import { Unloaded } from './Notice.tsx'

interface Slot {
  startsAt: number
  endsAt: number
}

/** What else they have on that night, if anything. */
function clash({ startsAt, endsAt }: Slot, busy: DaysToOffer['busy']): string | null {
  const on = busy.find(
    other =>
      dayOf(other.startsAt) === dayOf(startsAt) ||
      (other.startsAt < endsAt && startsAt < other.endsAt)
  )
  return on ? `You ${on.runs ? 'run' : 'play'} ${on.name} that night` : null
}

/**
 * Another date for an evening on hold: the next few evenings, ticked, and any
 * other day its GM adds. Nobody is asked until they press.
 */
export function AskDays({
  session,
  campaignId,
  busy,
  onAsk,
  onClose
}: {
  session: { id: string; startsAt: number }
  campaignId: string | null
  busy: boolean
  onAsk: (slots: Slot[]) => void
  onClose: () => void
}) {
  const offer = useDaysToOffer(session.id, session.startsAt)
  // Which days start ticked depends on it, so it comes first, unless it won't come.
  const party = useParty(campaignId)
  return (
    <div className="panel inbox-form stack gap-8">
      {offer.data && !party.isLoading ? (
        <Days
          offer={offer.data}
          party={party.data}
          session={session}
          busy={busy}
          onAsk={onAsk}
          onClose={onClose}
        />
      ) : (
        <>
          {offer.errorUpdateCount > 0 ? (
            <Unloaded what="The next few evenings" query={offer} />
          ) : (
            <p className="muted" role="status">
              Looking for the next few evenings.
            </p>
          )}
          <div className="row">
            <Button onClick={onClose}>Cancel</Button>
          </div>
        </>
      )}
    </div>
  )
}

function Days({
  offer: { suggested, busy: others, minutes },
  party,
  session: { id, startsAt },
  busy,
  onAsk,
  onClose
}: {
  offer: DaysToOffer
  party: Party | undefined
  session: { id: string; startsAt: number }
  busy: boolean
  onAsk: (slots: Slot[]) => void
  onClose: () => void
}) {
  const clashes = useClashes(party)
  // A day somebody is away can't suit everybody, so it is theirs to tick.
  const [off, setOff] = useState<readonly number[]>(() =>
    suggested
      .map(day => day.startsAt)
      .filter(at => party?.said.some(who => clashOf(who, at) === 'away'))
  )
  const blank = (key: number): Day => ({ ...hoursAt(startsAt, minutes), day: '', key })
  const [added, setAdded] = useState<Day[]>(() => (suggested.length === 0 ? [blank(0)] : []))
  const spans = added.map(day => spanOf(day))
  const slots = [
    ...suggested.filter(day => !off.includes(day.startsAt)),
    ...spans.filter(span => span !== null)
  ].filter(
    // One added again is one to answer.
    (slot, i, all) =>
      i === all.findIndex(o => o.startsAt === slot.startsAt && o.endsAt === slot.endsAt)
  )
  // By the row, not by the day: two alike count once, until one of them changes.
  const rows = suggested.filter(day => !off.includes(day.startsAt)).length + added.length
  // Under the suggested days, on the first of them: with none suggested there is always a row to fill.
  const ticks = `ask-${id}-ticks`
  const needs = useMissing({
    [ticks]:
      slots.length > MAX_DAYS
        ? `Ask about ${MAX_DAYS} days at most.`
        : suggested.length > 0 &&
          slots.length + added.length === 0 &&
          'Tick a day, or add one of your own.',
    ...daysMissing(`ask-${id}`, added)
  })
  const note = (slot: Slot | null) => {
    if (!slot) return null
    const mine = clash(slot, others)
    const said = [mine && `${mine}.`, clashes(slot.startsAt)].filter(Boolean).join(' ')
    return said ? <span className="muted">{said}</span> : null
  }
  return (
    <form
      className="stack gap-8"
      onSubmit={event => {
        event.preventDefault()
        if (needs.ready()) onAsk(slots)
      }}
    >
      {suggested.length > 0 ? (
        <fieldset className="poll-dates">
          <legend>Which days might work?</legend>
          {suggested.map((day, i) => (
            <label key={day.startsAt} className="check">
              <input
                type="checkbox"
                {...(i === 0 ? { id: ticks, ...needs.mark(ticks) } : {})}
                checked={!off.includes(day.startsAt)}
                onChange={event =>
                  setOff(
                    event.target.checked
                      ? off.filter(other => other !== day.startsAt)
                      : [...off, day.startsAt]
                  )
                }
              />
              <span className="stack gap-0">
                <span>{fullWhen(day.startsAt)}</span>
                {note(day)}
              </span>
            </label>
          ))}
          {needs.say(ticks)}
        </fieldset>
      ) : (
        <p className="label">Which days might work?</p>
      )}
      <DayRows
        id={`ask-${id}`}
        days={added}
        usualMinutes={minutes}
        few={suggested.length === 0 ? 1 : 0}
        needs={needs}
        note={day => note(spanOf(day))}
        onChange={setAdded}
      />
      <div className="row">
        <SubmitButton variant="primary" sending={busy}>
          Ask the party
        </SubmitButton>
        {rows < MAX_DAYS ? (
          <SendButton
            type="button"
            sending={busy}
            onClick={() => setAdded(all => [...all, blank(nextKey(all))])}
          >
            Add a day
          </SendButton>
        ) : null}
        <SendButton type="button" sending={busy} onClick={onClose}>
          Cancel
        </SendButton>
      </div>
    </form>
  )
}
