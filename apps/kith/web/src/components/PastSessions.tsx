import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import type { CampaignRecord } from '../api.ts'
import { onDay, span } from '../format.ts'
import { useNameSession, type PastSession } from '../past.ts'
import { Button } from '@kithtown/ui/react/button'
import { SubmitButton } from './SubmitButton.tsx'
import { useOpening } from '../opening.ts'
import { Failed } from './Notice.tsx'

/** How many evenings show before "Show all". */
const FIRST = 8

/**
 * A campaign's past sessions, newest first, each with its episode name when it
 * has one. The GM or an organiser can name one, or rename it, after the fact, and has its `record`:
 * who came to each, which opens the session itself.
 */
export function PastSessions({
  id,
  past,
  canName,
  record
}: {
  id: string
  past: PastSession[]
  canName: boolean
  record?: CampaignRecord | undefined
}) {
  const [all, setAll] = useState(false)
  if (past.length === 0) return record?.note ? <p className="muted">{record.note}</p> : null
  const came = new Map(record?.sessions.map(session => [session.sessionId, session]))
  const shown = all ? past : past.slice(0, FIRST)
  return (
    <section className="panel" id="past">
      <div className="panel-head label">
        <h2>Past sessions</h2>
        <span className="num">{past.length}</span>
      </div>
      <ol className="past-sessions">
        {shown.map(session => (
          <PastRow
            key={session.sessionId}
            id={id}
            session={session}
            canName={canName}
            played={came.get(session.sessionId)}
          />
        ))}
      </ol>
      {past.length > FIRST ? (
        <div className="panel-body">
          <Button onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : `Show all ${past.length}`}
          </Button>
        </div>
      ) : null}
      {record ? <p className="panel-body muted">{scheduleLine(record.schedule)}</p> : null}
    </section>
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

function PastRow({
  id,
  session,
  canName,
  played
}: {
  id: string
  session: PastSession
  canName: boolean
  played: CampaignRecord['sessions'][number] | undefined
}) {
  const [editing, setEditing] = useState(false)
  const { opener, opened } = useOpening(editing)
  const [draft, setDraft] = useState(session.title ?? '')
  const [reading, setReading] = useState(false)
  const name = useNameSession()

  if (editing) {
    return (
      <li className="past-session">
        <span className="num muted past-date">{onDay(session.startsAt)}</span>
        <form
          ref={opened}
          className="row past-edit"
          onSubmit={e => {
            e.preventDefault()
            name.mutate(
              { sessionId: session.sessionId, title: draft },
              { onSuccess: () => setEditing(false) }
            )
          }}
        >
          <div className="field">
            <label htmlFor={`title-${session.sessionId}`}>What was this one called?</label>
            <input
              id={`title-${session.sessionId}`}
              value={draft}
              maxLength={200}
              onChange={e => setDraft(e.target.value)}
            />
          </div>
          <div className="row" style={{ gap: 8 }}>
            <SubmitButton variant="primary" sending={name.isPending}>
              Save
            </SubmitButton>
            <Button
              onClick={() => {
                setDraft(session.title ?? '')
                setEditing(false)
              }}
            >
              Cancel
            </Button>
          </div>
          {name.isError ? <Failed>{name.error.message}</Failed> : null}
        </form>
      </li>
    )
  }

  const title =
    session.title ?? (session.number === null ? 'A session' : `Session ${session.number}`)
  // Rows repeat these buttons, so each says which session it is for.
  const called = `${title}, ${onDay(session.startsAt)}`
  return (
    <li className="past-session">
      <span className="num muted past-date">{onDay(session.startsAt)}</span>
      <span className="past-title">
        {played ? (
          <>
            <Link
              to="/games/$slug/sessions/$sessionId"
              params={{ slug: id, sessionId: session.sessionId }}
            >
              {title}
            </Link>
            <span className="muted num">
              {' '}
              · {played.came} came{played.missed ? `, ${played.missed} didn’t` : ''}
              {played.unrecorded ? `, ${played.unrecorded} not written down` : ''}
            </span>
          </>
        ) : (
          title
        )}
      </span>
      {session.recaps.length ? (
        <Button
          className="past-name"
          expanded={reading}
          label={`${reading ? 'Close the recap' : 'Read the recap'}: ${called}`}
          onClick={() => setReading(open => !open)}
        >
          {reading ? 'Close the recap' : 'Read the recap'}
        </Button>
      ) : null}
      {canName ? (
        <Button
          ref={opener()}
          className="past-name"
          label={`${session.title ? 'Rename' : 'Name it'}: ${called}`}
          onClick={() => {
            name.reset()
            setDraft(session.title ?? '')
            setEditing(true)
          }}
        >
          {session.title ? 'Rename' : 'Name it'}
        </Button>
      ) : null}
      {reading ? (
        <div className="past-recap stack">
          {session.recaps.map(recap => (
            <div key={`${recap.writtenAt}-${recap.body}`} className="stack" style={{ gap: 2 }}>
              <span className="muted" style={{ fontSize: 13 }}>
                {recap.author.name}, {onDay(recap.writtenAt)}
              </span>
              <p style={{ whiteSpace: 'pre-wrap' }}>{recap.body}</p>
            </div>
          ))}
        </div>
      ) : null}
    </li>
  )
}
