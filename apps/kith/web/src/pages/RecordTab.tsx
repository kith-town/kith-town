import { useState } from 'react'
import { Link, useParams } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { useCampaignEdit, useCampaignRecord, type CampaignRecord } from '../api.ts'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { PollSettle } from '../components/PollSettle.tsx'
import { onDay, span, stamp } from '../format.ts'
import { useOpening } from '../opening.ts'

const WAITING: Record<CampaignRecord['polls'][number]['waitingOn'], string> = {
  responses: 'Waiting for answers',
  gm: 'Enough have answered, but the GM hasn’t marked those dates',
  organiser: 'Ready to settle'
}

/**
 * A table's Record tab: what it has played and who came, each member's
 * attendance once there is enough of it to mean something, and its open date
 * polls, each to settle here or with the switch that lets them settle on their own.
 */
export function RecordTab() {
  const { id } = useParams({ from: '/shell/dashboard/campaign/tables/$id/record' })
  const record = useCampaignRecord(id)
  const edit = useCampaignEdit(id)
  const data = record.data
  const [settling, setSettling] = useState<string | null>(null)
  const { opener, opened } = useOpening(settling)
  return (
    <>
      {record.isError ? (
        <div className="notice error">
          <p>{record.error.message}</p>
          <GetJarvis />
        </div>
      ) : null}
      {data ? (
        <>
          <section className="panel">
            <div className="panel-head label">
              <h2>Open date polls</h2>
            </div>
            <div className="panel-body stack" style={{ gap: 12 }}>
              <label className="check">
                <input
                  type="checkbox"
                  checked={data.autoResolvePolls}
                  disabled={edit.isPending}
                  onChange={e => edit.mutate({ autoResolvePolls: e.target.checked })}
                />{' '}
                Settle them on their own, on a date the GM has marked
              </label>
              {edit.error ? <p className="notice error">{edit.error.message}</p> : null}
              {data.polls.length === 0 ? <p className="muted">No date poll is open.</p> : null}
              {data.polls.map(poll => (
                <div key={poll.pollId} className="stack" style={{ gap: 6 }}>
                  <p>
                    <strong>{WAITING[poll.waitingOn]}</strong>
                    {poll.closesAt ? (
                      <span className="muted"> · closes {stamp(poll.closesAt)}</span>
                    ) : null}
                    {poll.postUrl ? (
                      <>
                        {' · '}
                        <a href={poll.postUrl}>Its post</a>
                      </>
                    ) : null}
                  </p>
                  <ul className="plan-list">
                    {poll.dates.map(date => (
                      <li key={date.pollDateId}>
                        <span>
                          {stamp(date.startsAt)}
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
                            date =>
                              poll.targetSessionId === null || date.startsAt * 1000 > Date.now()
                          )
                          .map(date => ({ ...date, id: date.pollDateId }))}
                        roster={poll.rosterSize}
                        onCancel={() => setSettling(null)}
                      />
                    </div>
                  ) : (
                    <div className="row">
                      <Button ref={opener(poll.pollId)} onClick={() => setSettling(poll.pollId)}>
                        Settle it
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
          <section className="panel">
            <div className="panel-head label">
              <h2>Who comes</h2>
            </div>
            <div className="panel-body">
              {data.members.length ? (
                <ul className="plan-list">
                  {data.members.map(m => (
                    <li key={m.userId}>
                      <strong>{m.name}</strong>
                      <span className="muted num">
                        Came to {m.attended} of {m.played}
                        {m.rate !== null ? ` (${Math.round(m.rate * 100)}%)` : ''}
                        {m.noShowStreak > 1
                          ? ` · said in and didn’t come the last ${m.noShowStreak}`
                          : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">Nobody’s on it yet.</p>
              )}
            </div>
          </section>
          <section className="panel">
            <div className="panel-head label">
              <h2>What it has played</h2>
            </div>
            <div className="panel-body">
              {data.sessions.length ? (
                <ul className="plan-list">
                  {data.sessions.map(s => (
                    <li key={s.sessionId}>
                      <Link
                        to="/tables/$id/sessions/$sessionId"
                        params={{ id, sessionId: s.sessionId }}
                      >
                        <strong>
                          {s.number !== null ? `Session ${s.number}` : (s.title ?? 'A session')}
                        </strong>
                      </Link>
                      <span className="muted num">
                        {onDay(s.startsAt)} · {s.came} came{s.missed ? `, ${s.missed} didn’t` : ''}
                        {s.unrecorded ? `, ${s.unrecorded} not written down` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">{data.note ?? 'Nothing played yet.'}</p>
              )}
              <p className="muted">{scheduleLine(data.schedule)}</p>
            </div>
          </section>
        </>
      ) : null}
    </>
  )
}

/** How its sessions have moved and confirmed, each number beside what it counts. */
function scheduleLine(schedule: CampaignRecord['schedule']): string {
  const most = schedule.mostRescheduled
  const moved = most
    ? `Moved most: ${most.number === null ? 'one session' : `session ${most.number}`}, ${most.moves} ${most.moves === 1 ? 'time' : 'times'}.`
    : 'Nothing’s been moved.'
  const lead =
    schedule.averageLeadSeconds === null
      ? 'No session has confirmed yet.'
      : `Sessions confirm about ${span(schedule.averageLeadSeconds)} after they’re made, over ${schedule.confirmed} ${schedule.confirmed === 1 ? 'session' : 'sessions'}.`
  return `${moved} ${lead}`
}
