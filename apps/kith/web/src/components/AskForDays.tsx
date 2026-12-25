import { type FormEvent, useState } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { useMissing } from '../missing.tsx'
import { type Day, DayRows, daysMissing, MAX_DAYS, nextKey } from './DayRows.tsx'
import { type Hours, spanOf } from './HoursFields.tsx'
import { Failed } from './Notice.tsx'
import { PartyDays, PartyNote } from './PartyDays.tsx'
import { SendButton } from './SendButton.tsx'
import { SubmitButton } from './SubmitButton.tsx'

/** The days that might work, for the party to answer. Each starts at the hours given, or at the last one's. */
export function AskForDays({
  id,
  campaignId,
  name,
  label,
  hours,
  usualMinutes,
  busy,
  refused,
  open,
  onCancel
}: {
  /** Starts each field's id. */
  id: string
  /** Whose party is asked. */
  campaignId: string | null
  /** The form's own name, the same as the button that opens it. */
  name: string
  label: string
  hours: Hours
  usualMinutes: number
  busy: boolean
  refused: string | null
  open: (slots: { startsAt: number; endsAt: number }[]) => void
  onCancel?: () => void
}) {
  const blank = (key: number, like = hours): Day => ({ ...like, day: '', key })
  const [days, setDays] = useState(() => [blank(0)])
  const slots = days.map(spanOf).filter(span => span !== null)
  const needs = useMissing(daysMissing(id, days))
  /** On the first row with no day yet, or one of its own; off, the row goes too unless it is the last. */
  const pick = (day: string) =>
    setDays(all => {
      if (all.some(one => one.day === day)) {
        const left = all.filter(one => one.day !== day)
        return left.length ? left : [{ ...all[0]!, day: '' }]
      }
      const empty = all.find(one => !one.day)
      if (empty) return all.map(one => (one === empty ? { ...one, day } : one))
      return [...all, { ...blank(nextKey(all), hours.starts ? hours : all.at(-1)), day }]
    })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (needs.ready()) open(slots)
  }
  return (
    <form className="stack gap-8" aria-label={name} onSubmit={submit}>
      <p className="muted">{label}</p>
      <PartyDays
        campaignId={campaignId}
        starts={days.find(day => day.starts)?.starts ?? ''}
        picked={days.map(day => day.day)}
        full={days.length >= MAX_DAYS && days.every(day => day.day)}
        onPick={pick}
      />
      <DayRows
        id={id}
        days={days}
        usualMinutes={usualMinutes}
        few={1}
        needs={needs}
        note={day => <PartyNote campaignId={campaignId} startsAt={spanOf(day)?.startsAt} />}
        onChange={setDays}
      />
      <div className="row">
        {days.length < MAX_DAYS ? (
          <Button
            type="button"
            onClick={() =>
              setDays(all => [...all, blank(nextKey(all), hours.starts ? hours : all.at(-1))])
            }
          >
            Add another day
          </Button>
        ) : null}
        <SubmitButton sending={busy}>Ask the party</SubmitButton>
        {onCancel ? (
          <SendButton type="button" sending={busy} onClick={onCancel}>
            Cancel
          </SendButton>
        ) : null}
      </div>
      {refused ? <Failed>{refused}</Failed> : null}
    </form>
  )
}
