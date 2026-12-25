import { Button } from '@kithtown/ui/react/button'
import { daysThatSuit } from '../../../src/availability/fits.ts'
import { useClashes, useParty } from '../availability.ts'
import { comingDay, dayOf, listed } from '../format.ts'
import { shownZone } from '../zone.ts'
import { Unloaded } from './Notice.tsx'

/** What the party said that is in the way of a start then, under where it is picked. */
export function PartyNote({
  campaignId,
  startsAt
}: {
  campaignId: string | null
  startsAt: number | null | undefined
}) {
  const clashes = useClashes(useParty(campaignId).data)
  const said = startsAt ? clashes(startsAt) : null
  return said ? <p className="muted">{said}</p> : null
}

/** An evening, until a start is picked. */
const EVENING = '19:00'

/**
 * The days that suit the most of the party, from what they said on their accounts, each to press
 * on or off. Nothing where nobody said anything.
 */
export function PartyDays({
  campaignId,
  starts,
  picked,
  full,
  onPick
}: {
  campaignId: string | null
  /** The start they are asked about, or empty. */
  starts: string
  /** The days picked so far, `YYYY-MM-DD`. */
  picked: readonly string[]
  /** No more can be picked. */
  full: boolean
  onPick: (day: string) => void
}) {
  const query = useParty(campaignId)
  const party = query.data
  if (!party) return <Unloaded what="When your party can play" query={query} />
  if (party.said.length === 0) return null
  const days = daysThatSuit(party.said, {
    clock: starts || EVENING,
    timezone: shownZone(),
    now: Math.floor(Date.now() / 1000)
  })
  const can = (clashes: number) =>
    clashes ? `${party.said.length - clashes} of ${party.said.length} can` : 'suits everybody'
  return (
    <div className="stack gap-4">
      {days.length ? (
        <>
          <p className="label">Days that suit the party</p>
          <div className="row gap-8">
            {days.map(({ startsAt, clashes }) => {
              const day = dayOf(startsAt)
              const on = picked.includes(day)
              return (
                <Button
                  key={day}
                  type="button"
                  size="sm"
                  pressed={on}
                  disabled={full && !on}
                  onClick={() => onPick(day)}
                >
                  {comingDay(startsAt)}, {can(clashes)}
                </Button>
              )
            })}
          </div>
        </>
      ) : (
        <p className="muted">No day in the next four weeks suits anybody who has said.</p>
      )}
      {party.quiet.length ? (
        <p className="muted small">
          {listed(party.quiet)} {party.quiet.length === 1 ? 'hasn’t' : 'haven’t'} said when they can
          play.
        </p>
      ) : null}
    </div>
  )
}
