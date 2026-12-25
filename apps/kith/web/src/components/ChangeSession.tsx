import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useCampaignPlan, type CampaignPlan } from '../api.ts'
import { comingDay, listed, time } from '../format.ts'
import { hoursMissing, useMissing } from '../missing.tsx'
import { outOf, type SessionChange, type SessionPlan } from '../session.ts'
import { HoursFields, hoursAt, lengthOf, spanOf, type Hours } from './HoursFields.tsx'
import { OverlapAsk, overlapping } from './Overlap.tsx'
import { usePlaceFields } from './PlaceFields.tsx'
import { PartyNote } from './PartyDays.tsx'
import { SubmitButton } from './SubmitButton.tsx'
import { SendButton } from './SendButton.tsx'
import { Failed, Unloaded } from './Notice.tsx'

interface Props {
  session: SessionPlan
  busy: boolean
  refused: string | null
  send: (change: SessionChange, said: string) => void
  close: () => void
}

/** Another time or place, for a GM who knows it already: nothing to ask the table, only to tell it. */
export function ChangeSession(props: Props) {
  const campaign = useCampaignPlan(props.session.campaignId ?? '')
  if (campaign.data === undefined && campaign.errorUpdateCount > 0)
    return <Unloaded what="This campaign’s hours" query={campaign} />
  const { startsAt, endsAt } = props.session
  // Keyed by its times: moved by somebody else meanwhile, the form starts again from there.
  return campaign.data ? (
    <ChangeForm key={`${startsAt}-${endsAt}`} {...props} plan={campaign.data} />
  ) : null
}

function ChangeForm({ session, busy, refused, send, close, plan }: Props & { plan: CampaignPlan }) {
  const usualMinutes = Math.round((session.endsAt - session.startsAt) / 60)
  // Each as the clock on the wall has it, also on a night the clocks change.
  const [first] = useState(() => ({
    ...hoursAt(session.startsAt, usualMinutes),
    ends: hoursAt(session.endsAt, 0).starts
  }))
  const [hours, setHours] = useState<Hours>(first)
  const [touched, setTouched] = useState(false)
  // Opened below its button, so the keyboard goes to the first field, once there is one.
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    form.current?.querySelector<HTMLElement>('input, select')?.focus()
  }, [])
  const [asking, setAsking] = useState<ReturnType<typeof overlapping>>(null)
  const where = usePlaceFields({
    plan,
    id: 'ch',
    now: {
      voiceChannelId: session.voiceChannelId,
      location: session.location,
      own: session.placeSaid
    }
  })
  // Left alone, its times are its own to the second, whatever the clocks do that night.
  const locked = session.state === 'LOCKED'
  const picked = touched ? spanOf(hours) : session
  // A calendar can make one longer than a day, which these fields can't say: it stays that long until somebody picks another end.
  const long = usualMinutes > 24 * 60
  const typed =
    picked && long && lengthOf(hours) === lengthOf(first)
      ? { ...picked, endsAt: picked.startsAt + session.endsAt - session.startsAt }
      : picked
  // Its start is only another once it reads as one: the hour the clocks repeat reads the same twice.
  const sameStart = locked || (hours.day === first.day && hours.starts === first.starts)
  const span = typed && sameStart ? { startsAt: session.startsAt, endsAt: typed.endsAt } : typed
  const redated = span !== null && span.startsAt !== session.startsAt
  const changed = redated || (span !== null && span.endsAt !== session.endsAt) || where.changed
  // Emptied is something to put right, not nothing to save.
  const unsaved = changed || span === null || Object.values(where.missing).some(Boolean)
  const needs = useMissing({
    ...hoursMissing('ch', hours),
    ...where.missing,
    // Its day stays as it is once locked, so there it is said beside the first that can change.
    ...(unsaved
      ? {}
      : { [locked ? 'ch-ends' : 'ch-day']: 'Nothing to change yet. Pick another time or place.' })
  })
  const out = listed(outOf(session))
  const go = () => {
    if (!span) return
    const { startsAt, endsAt } = span
    send(
      {
        seen: { startsAt: session.startsAt, endsAt: session.endsAt },
        startsAt,
        endsAt,
        ...(where.changed ? { place: where.place } : {})
      },
      `${session.name} is ${redated ? 'now ' : ''}${comingDay(startsAt)}, ${time(startsAt)} to ${time(endsAt)}${
        where.changed ? ', at its new place' : ''
      }.`
    )
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!needs.ready() || !span) return
    const other = overlapping(plan, span, session.sessionId)
    // One it already overlapped isn't news when only its place changes.
    if (other && (redated || span.endsAt !== session.endsAt)) setAsking(other)
    else go()
  }
  return (
    <form ref={form} className="stack gap-8" aria-label="Change time or place" onSubmit={submit}>
      <div className="row">
        <HoursFields
          id="ch"
          value={hours}
          usualMinutes={usualMinutes}
          startStays={locked}
          needs={needs}
          onChange={to => {
            setTouched(true)
            setHours(to)
          }}
        />
        {where.fields(needs)}
      </div>
      {locked ? (
        <p className="muted">It’s locked in, so its day and start stay as they are.</p>
      ) : null}
      {long ? (
        <p className="muted">
          It runs for more than a day, and stays that long unless you pick another closing time.
        </p>
      ) : null}
      {redated && out ? (
        <p className="muted">
          {out} can’t make the old time.{' '}
          {session.quorum.rule === 'unanimous'
            ? 'At the new one, they count as coming unless they say they can’t.'
            : 'For the new one, they’re asked again.'}
        </p>
      ) : null}
      <PartyNote campaignId={plan.id} startsAt={redated ? span.startsAt : null} />
      {redated && session.openPollIds.length ? (
        <p className="muted">The date poll closes.</p>
      ) : null}
      {refused ? <Failed>{refused}</Failed> : null}
      <div className="row">
        <SubmitButton sending={busy}>
          {session.tellsDiscord ? 'Change session and tell the party' : 'Change session'}
        </SubmitButton>
        <SendButton type="button" sending={busy} onClick={close}>
          Cancel
        </SendButton>
      </div>
      <OverlapAsk
        plan={plan}
        other={asking}
        question="Have this one then as well?"
        yes="Change session"
        onYes={() => {
          setAsking(null)
          go()
        }}
        onNo={() => setAsking(null)}
      />
    </form>
  )
}
