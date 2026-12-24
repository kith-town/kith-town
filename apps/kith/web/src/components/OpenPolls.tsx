import { useState } from 'react'
import { Button } from '@kithtown/ui/react/button'
import type { CampaignRecord } from '../api.ts'
import { fullWhen, stamp } from '../format.ts'
import { useOpening } from '../opening.ts'
import { PollSettle } from './PollSettle.tsx'

const WAITING: Record<CampaignRecord['polls'][number]['waitingOn'], string> = {
  responses: 'Waiting for answers',
  gm: 'Enough have answered, but the GM hasn’t marked those dates',
  organiser: 'Ready to settle'
}

/** A campaign's open date polls, each for its GM to settle. Nothing at all while none is. */
export function OpenPolls({ polls }: { polls: CampaignRecord['polls'] }) {
  const [settling, setSettling] = useState<string | null>(null)
  const { opener, opened } = useOpening(settling)
  if (polls.length === 0) return null
  return (
    <section className="panel" id="polls">
      <div className="panel-head label">
        <h2>Open date polls</h2>
      </div>
      <div className="panel-body stack" style={{ gap: 12 }}>
        {polls.map(poll => (
          <div key={poll.pollId} className="stack" style={{ gap: 6 }}>
            <p>
              <strong>{WAITING[poll.waitingOn]}</strong>
              {poll.closesAt ? (
                <span className="muted"> · closes {stamp(poll.closesAt)}</span>
              ) : null}
              {poll.postUrl ? (
                <>
                  {' · '}
                  <a href={poll.postUrl}>Discord post</a>
                </>
              ) : null}
            </p>
            <ul className="plan-list">
              {poll.dates.map(date => (
                <li key={date.pollDateId}>
                  <span>
                    {fullWhen(date.startsAt)}
                    {date.proposed ? <span className="pill in"> Leading</span> : null}
                  </span>
                  <span className="muted num">
                    {date.yes} of {poll.rosterSize} can
                    {date.gmAvailable === true
                      ? ' · GM can'
                      : date.gmAvailable === false
                        ? ' · GM hasn’t said'
                        : ''}
                  </span>
                </li>
              ))}
            </ul>
            {settling === poll.pollId ? (
              <div ref={opened}>
                <PollSettle
                  pollId={poll.pollId}
                  movesSession={poll.targetSessionId !== null}
                  closeOnly={poll.closeOnly}
                  // A session can't move to an evening that has gone; a first day may be past.
                  dates={poll.dates
                    .filter(
                      date => poll.targetSessionId === null || date.startsAt * 1000 > Date.now()
                    )
                    .map(date => ({ ...date, id: date.pollDateId }))}
                  roster={poll.rosterSize}
                  onCancel={() => setSettling(null)}
                />
              </div>
            ) : (
              <div className="row">
                <Button ref={opener(poll.pollId)} onClick={() => setSettling(poll.pollId)}>
                  Choose date
                </Button>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}
