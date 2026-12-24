import { useCampaign } from '../campaign.ts'
import { Attendance } from '../components/Attendance.tsx'
import { LeaveCampaign } from '../components/LeaveCampaign.tsx'
import { RosterEdit } from '../components/RosterEdit.tsx'
import { RosterRows } from '../components/Roster.tsx'
import { YourCharacter } from '../components/YourCharacter.tsx'

/**
 * A campaign's Party tab: who is in it and who they play, your own character, and the way out.
 * Whoever runs it changes the roster here and lets people in; how often each comes is theirs alone.
 */
export function PartyTab() {
  const { slug, home, runs } = useCampaign()
  const seats = home?.roster ?? []
  const mine = seats.find(seat => seat.mine)
  const yours =
    home && mine ? (
      <YourCharacter
        slug={slug}
        seat={mine}
        links={home.links}
        over={home.listing.state === 'CONCLUDED'}
      />
    ) : null
  if (runs)
    return (
      <>
        <RosterEdit id={slug} />
        <Attendance id={slug} />
        {home && mine ? (
          <section className="panel">
            <h2 className="panel-head label">Your seat</h2>
            {yours}
            <LeaveCampaign home={home} />
          </section>
        ) : null}
      </>
    )
  return home ? (
    <section className="panel">
      <h2 className="panel-head label">Party</h2>
      <RosterRows
        seats={seats}
        empty={
          home.listing.open
            ? 'Nobody’s in the party yet. Be the first.'
            : 'Nobody’s in the party yet.'
        }
      />
      {yours}
      <LeaveCampaign home={home} />
    </section>
  ) : null
}
