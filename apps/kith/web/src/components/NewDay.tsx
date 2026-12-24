import { useEffect, useState } from 'react'
import { Dialog } from '@kithtown/ui/react/dialog'
import { anchorKept } from '../../../src/campaigns/anchor-kept.ts'
import { newSlot, type Moving } from '../../../src/campaigns/new-slot.ts'
import type { CampaignEdit, CampaignPlan } from '../api.ts'
import { cadence, comingDay, onDay, time, weekday } from '../format.ts'
import { knowsZone, shownZone, zoneName } from '../zone.ts'
import { SendButton } from './SendButton.tsx'
import { Failed } from './Notice.tsx'

/** What saving a new regular day would do to the sessions already made: null when it leaves none behind. */
export interface DayChange {
  made: CampaignPlan['regular']['made']
  /** Those the new day has somewhere else, and where. */
  moves: { sessionId: string; number: number; from: number; to: number }[]
  /** Whether the next one is among them, and so could be left where it is. */
  next: boolean
  /** Whether the table is told in Discord. */
  tells: boolean
  slot: (moving: Moving) => ReturnType<typeof newSlot<CampaignPlan['regular']['made'][number]>>
}

export function dayChange(plan: CampaignPlan, edit: CampaignEdit): DayChange | null {
  const { recurrenceAnchor, intervalWeeks } = edit
  if (!recurrenceAnchor || !intervalWeeks) return null
  if (recurrenceAnchor === plan.cadence.anchor && intervalWeeks === plan.cadence.intervalWeeks)
    return null
  const picked = edit.timezone === undefined ? plan.timezone : edit.timezone
  const zone = picked ?? plan.circleTimezone
  const anchor = inZone(plan, recurrenceAnchor, zone)
  const slot = (moving: Moving) =>
    newSlot(plan.regular, {
      anchor,
      intervalWeeks,
      // One this browser doesn't know can be an hour off here past a clock change. What is saved isn't.
      timezone: knowsZone(zone) ? zone : 'UTC',
      now: Math.floor(Date.now() / 1000),
      moving,
      wasEvery: plan.cadence.intervalWeeks ?? intervalWeeks
    })
  const moves = slot('all').moves.map(({ session, startsAt }) => ({
    sessionId: session.sessionId,
    number: session.number,
    from: session.startsAt,
    to: startsAt
  }))
  if (moves.length === 0) return null
  const next = moves[0]?.sessionId === plan.regular.made[0]?.sessionId
  return { made: plan.regular.made, moves, slot, next, tells: plan.discordChannelId !== null }
}

/** An anchor left as it was, in another time zone: moved so that the next evening isn't, as saving does. */
function inZone(
  { cadence, firstSessionNumber, ...plan }: CampaignPlan,
  anchor: number,
  zone: string
) {
  const was = plan.timezone ?? plan.circleTimezone
  if (anchor !== cadence.anchor || zone === was || !knowsZone(was) || !knowsZone(zone))
    return anchor
  const { intervalWeeks } = cadence
  try {
    return (
      anchorKept({ recurrenceAnchor: anchor, intervalWeeks, firstSessionNumber }, was, zone) ??
      anchor
    )
  } catch {
    // Its clocks skipped that time, which saving it says.
    return anchor
  }
}

/** The one weekday they are all on, or none. */
const sharedDay = (times: number[]) => {
  const days = new Set(times.map(at => weekday(at)))
  return days.size === 1 ? [...days][0] : undefined
}

/**
 * "Plays every Friday, 7:00 PM to 11:00 PM.", for the slot as it is picked, in the zone of its fields.
 * The day it starts is named while it is to come, or where it says which weeks are its own.
 */
export function regularLine(
  startsAt: number,
  endsAt: number,
  intervalWeeks: number,
  zone = shownZone()
): string {
  const every = cadence({ when: { startsAt, endsAt: null, intervalWeeks } }, zone).join(', ')
  const whose = zone === shownZone() ? '' : `, ${zoneName(zone)} time`
  const from =
    startsAt * 1000 > Date.now()
      ? `, starting ${onDay(startsAt, zone)}`
      : intervalWeeks > 1
        ? `, counting from ${onDay(startsAt, zone)}`
        : ''
  return `Plays ${every.charAt(0).toLowerCase()}${every.slice(1)} to ${time(endsAt, zone)}${whose}${from}.`
}

/**
 * The regular day changed, and sessions are already made for the old one: they
 * go with it or stay, and nothing is saved until the GM has said.
 */
export function NewDay({
  change,
  busy,
  refused,
  onPick,
  onClose
}: {
  change: DayChange | null
  busy: boolean
  /** Why it couldn't be saved, said here, where it was asked. */
  refused: string | null
  onPick: (made: NonNullable<CampaignEdit['sessionsMade']>) => void
  onClose: () => void
}) {
  const [keepNext, setKeepNext] = useState(false)
  // The next time it asks, nothing is ticked.
  useEffect(() => {
    if (change === null) setKeepNext(false)
  }, [change])
  // A refused save asks about them as they are now: with no box to tick, nothing is.
  const canLeave = change !== null && change.next && change.moves.length > 1
  const leaving = keepNext && canLeave
  const body = change ? words(change, leaving) : null
  return (
    <Dialog open={change !== null} heading={body?.heading ?? ''} onStClose={onClose}>
      {body && change ? (
        <div className="stack" style={{ gap: 12 }}>
          <ul className="plan-list">
            {body.moves.map(move => (
              <li key={move.number}>
                <strong>Session {move.number}</strong>
                <span className="muted">
                  {move.to === null
                    ? `Stays on ${comingDay(move.from)}, ${time(move.from)}`
                    : `${comingDay(move.from)} to ${comingDay(move.to)}, ${time(move.to)}`}
                </span>
              </li>
            ))}
          </ul>
          {canLeave ? (
            <label className="check">
              <input
                type="checkbox"
                checked={keepNext}
                onChange={e => setKeepNext(e.target.checked)}
              />{' '}
              Leave the next one where it is
            </label>
          ) : null}
          <p className="muted">
            If they move, whoever said they can’t make one is asked again
            {change.tells
              ? ', and the party gets one message in Discord'
              : ', and whoever turned email on gets one email'}
            . If you leave them, the new day starts {onDay(body.after)}.
          </p>
          {refused ? <Failed>{refused}</Failed> : null}
        </div>
      ) : null}
      <SendButton slot="actions" sending={busy} onClick={onClose}>
        Cancel
      </SendButton>
      <SendButton slot="actions" sending={busy} onClick={() => onPick('leave')}>
        Leave later sessions
      </SendButton>
      <SendButton
        slot="actions"
        variant="primary"
        sending={busy}
        onClick={() => onPick(leaving ? 'move-after-next' : 'move')}
      >
        Move later sessions
      </SendButton>
    </Dialog>
  )
}

function words({ made, moves, slot }: DayChange, keepNext: boolean) {
  const old = sharedDay(moves.map(move => move.from))
  const next = sharedDay(moves.map(move => move.to))
  const one = moves.length === 1
  const still = one ? `Session ${moves[0]?.number} is` : `${moves.length} sessions are`
  const them = one ? 'it' : 'them'
  const heading =
    old && next && old !== next
      ? `${still} still on ${one ? `a ${old}` : `${old}s`}. Move ${them} to ${next}s?`
      : `${still} still at the old time. Move ${them}?`
  const goes = new Map(
    slot(keepNext ? 'rest' : 'all').moves.map(({ session, startsAt }) => [
      session.sessionId,
      startsAt
    ])
  )
  // Leaving the next one can move one that had stayed where it is.
  const listed = made.filter(
    one => goes.has(one.sessionId) || moves.some(move => move.sessionId === one.sessionId)
  )
  return {
    heading,
    moves: listed.map(({ sessionId, number, startsAt }) => ({
      number,
      from: startsAt,
      to: goes.get(sessionId) ?? null
    })),
    after: slot('none').first
  }
}
