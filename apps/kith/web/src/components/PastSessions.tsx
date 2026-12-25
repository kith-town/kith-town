import { useState } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import type { CampaignRecord } from '../api.ts'
import { onDay } from '../format.ts'
import { useNameSession, type PastSession } from '../past.ts'
import { Button } from '@kithtown/ui/react/button'
import { SubmitButton } from './SubmitButton.tsx'
import { useOpening } from '../opening.ts'
import { Linked } from './WikiLink.tsx'
import { RecapForm } from './RecapForm.tsx'
import { Failed } from './Notice.tsx'

/** How many evenings show before "Show all". */
const FIRST = 8

/** Where one is on the page. */
const anchor = (sessionId: string) => `past-${sessionId}`

/**
 * A campaign's past sessions, newest first, each with its episode name when it
 * has one. The GM or an organiser can name one, or rename it, after the fact, and has its `record`:
 * who came to each, which opens the session itself. Whoever played one can add their own recap under the GM's.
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
  // A page of the wiki leads to the recap it is mentioned in.
  const at = useRouterState({ select: state => state.location.hash })
  const [all, setAll] = useState(
    () => past.findIndex(session => anchor(session.sessionId) === at) >= FIRST
  )
  if (past.length === 0)
    return record ? (
      <p className="muted">Who came and what happened show here after your first session.</p>
    ) : null
  const moved = record && movedMost(record.schedule)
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
            linkedTo={anchor(session.sessionId) === at}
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
      {moved ? <p className="panel-body muted">{moved}</p> : null}
    </section>
  )
}

/** Which session moved most, once one has. */
function movedMost({ mostRescheduled: most }: CampaignRecord['schedule']): string | null {
  if (!most) return null
  const which = most.number === null ? 'one session' : `Session ${most.number}`
  return `Moved most: ${which}, ${most.moves} ${most.moves === 1 ? 'time' : 'times'}.`
}

function PastRow({
  id,
  session,
  canName,
  linkedTo,
  played
}: {
  id: string
  session: PastSession
  canName: boolean
  /** The address is of this one's recap. */
  linkedTo: boolean
  played: CampaignRecord['sessions'][number] | undefined
}) {
  const [editing, setEditing] = useState(false)
  const { opener, opened } = useOpening(editing)
  const [draft, setDraft] = useState(session.title ?? '')
  const [reading, setReading] = useState(linkedTo)
  const [writing, setWriting] = useState<number | 'new' | null>(null)
  const own = useOpening(writing)
  const name = useNameSession()

  if (editing) {
    return (
      <li className="past-session">
        <strong className="num past-date">{onDay(session.startsAt)}</strong>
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
          <div className="row gap-8">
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
  // A name of its own leaves its number to the line under it, with who came.
  const under = [
    session.title && session.number !== null ? `Session ${session.number}` : null,
    played ? `${played.came} came` : null,
    played?.missed ? `${played.missed} didn’t` : null,
    played?.unrecorded ? `${played.unrecorded} not written down` : null
  ].filter(Boolean)
  return (
    <li className="past-session" id={anchor(session.sessionId)}>
      <strong className="num past-date">{onDay(session.startsAt)}</strong>
      <div className="past-title">
        {played ? (
          <Link
            className="title-link to-session"
            to="/games/$slug/sessions/$sessionId"
            params={{ slug: id, sessionId: session.sessionId }}
          >
            {title}
          </Link>
        ) : (
          <strong>{title}</strong>
        )}
        {under.length ? <p className="muted num">{under.join(', ')}</p> : null}
      </div>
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
          label={`${session.title ? 'Rename' : 'Add title'}: ${called}`}
          onClick={() => {
            name.reset()
            setDraft(session.title ?? '')
            setEditing(true)
          }}
        >
          {session.title ? 'Rename' : 'Add title'}
        </Button>
      ) : null}
      {session.mayRecap && writing !== 'new' ? (
        <Button
          ref={own.opener('new')}
          className="past-name"
          label={`Add your recap: ${called}`}
          onClick={() => setWriting('new')}
        >
          Add your recap
        </Button>
      ) : null}
      {writing === 'new' ? (
        <div className="past-recap" ref={own.opened}>
          <RecapForm
            sessionId={session.sessionId}
            onSaved={() => {
              setWriting(null)
              setReading(true)
            }}
            onClose={() => setWriting(null)}
          />
        </div>
      ) : null}
      {reading ? (
        <div className="past-recap stack">
          {session.recaps.map(recap => (
            <div key={recap.id} className="stack gap-4">
              <span className="muted small">
                {recap.author.name}, {onDay(recap.writtenAt)}
              </span>
              {writing === recap.id ? (
                <div ref={own.opened}>
                  <RecapForm
                    sessionId={session.sessionId}
                    written={recap}
                    onSaved={() => setWriting(null)}
                    onClose={() => setWriting(null)}
                  />
                </div>
              ) : (
                <p style={{ whiteSpace: 'pre-wrap' }}>
                  <Linked text={recap.body} />
                </p>
              )}
              {recap.mine && recap.byPlayer && writing !== recap.id ? (
                <div className="row">
                  <Button
                    ref={own.opener(recap.id)}
                    label={`Edit your recap: ${called}`}
                    onClick={() => setWriting(recap.id)}
                  >
                    Edit your recap
                  </Button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </li>
  )
}
