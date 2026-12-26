import { useState } from 'react'
import { Button } from '@kithtown/ui/react/button'
import type { CampaignRecord } from '../api.ts'
import { stamp } from '../format.ts'
import { useOpening } from '../opening.ts'
import { PollSettle } from './PollSettle.tsx'

const WAITING: Record<CampaignRecord['polls'][number]['waitingOn'], string> = {
  responses: 'Waiting for answers.',
  gm: 'Enough of your players answered. Pick a date.',
  organiser: 'Pick a date.'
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
      <div className="panel-body stack gap-12">
        {polls.map(poll => (
          <div key={poll.pollId} className="stack gap-8">
            <p>
              <strong>{WAITING[poll.waitingOn]}</strong>
              {poll.closesAt ? (
                <span className="muted"> Closes {stamp(poll.closesAt)}.</span>
              ) : null}
              {poll.postUrl ? (
                <>
                  {' '}
                  <a href={poll.postUrl}>Discord post</a>
                </>
              ) : null}
            </p>
            <ul className="plan-list">
              {poll.dates.map(date => (
                <li key={date.pollDateId}>
                  <span className="row gap-8">
                    {stamp(date.startsAt)}
                    {date.proposed ? <span className="pill in">Leading</span> : null}
                  </span>
                  <strong className="num">
                    {date.yes} of {poll.rosterSize} can
                  </strong>
                </li>
              ))}
            </ul>
            {settling === poll.pollId ? (
              <div ref={opened}>
                <PollSettle
                  pollId={poll.pollId}
                  movesSession={poll.targetSessionId !== null}
                  closeOnly={poll.closeOnly}
                  // Nothing is played on an evening that has gone.
                  dates={poll.dates
                    .filter(date => date.startsAt * 1000 > Date.now())
                    .map(date => ({ ...date, id: date.pollDateId }))}
                  roster={poll.rosterSize}
                  onCancel={() => setSettling(null)}
                />
              </div>
            ) : (
              <div className="row">
                <Button
                  ref={opener(poll.pollId)}
                  variant="primary"
                  onClick={() => setSettling(poll.pollId)}
                >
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
