import { useState } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { stamp } from '../format.ts'
import { type SessionPlan, useCame } from '../session.ts'
import { RecapForm } from './RecapForm.tsx'
import { useOpening } from '../opening.ts'
import { Failed } from './Notice.tsx'

/** Who came to a session that has been played: a tick for each person, saved as it is pressed. */
export function WhoCame({ plan }: { plan: SessionPlan }) {
  const came = useCame(plan.sessionId, plan.campaignId)
  // As pressed, until the answer has it: a tick never springs back meanwhile.
  const [pressed, setPressed] = useState<Record<string, boolean | null>>({})
  // Each press's own: a later one that went through doesn't hide it.
  const [refused, setRefused] = useState<Record<string, string>>({})
  // Nothing was written about them: what is pressed here can be taken back.
  const [blank] = useState(() => plan.roster.filter(r => r.attended === null).map(r => r.userId))
  const press = (userId: string, yes: boolean | null) => {
    setPressed(all => ({ ...all, [userId]: yes }))
    const done = () =>
      setPressed(({ [userId]: last, ...rest }) =>
        last === undefined || last === yes ? rest : { ...rest, [userId]: last }
      )
    setRefused(({ [userId]: _, ...rest }) => rest)
    came.mutateAsync({ userId, came: yes }).then(done, (error: Error) => {
      done()
      setRefused(all => ({ ...all, [userId]: error.message }))
    })
  }
  // A ghost was never down to come, unless somebody wrote that they did.
  const asked = plan.roster.filter(r => r.attended !== null || (r.onRoster && !r.ghost))
  const guessed = asked.some(r => r.attended !== null && !r.corrected)
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>Who came</h2>
      </div>
      <div className="panel-body stack" style={{ gap: 12 }}>
        {guessed ? (
          <p className="muted">
            Kith.town guessed this from what people said. Change anybody it got wrong.
          </p>
        ) : null}
        {asked.map(r =>
          refused[r.userId] ? (
            <Failed key={r.userId}>
              {r.name}: {refused[r.userId]}
            </Failed>
          ) : null
        )}
        {asked.length ? (
          <ul className="people-list">
            {asked.map(r => (
              <li key={r.userId}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={(r.userId in pressed ? pressed[r.userId] : r.attended) === true}
                    onChange={event => press(r.userId, event.target.checked)}
                  />
                  <span>{r.name}</span>
                </label>
                {r.intent === 'out' || r.note || r.attended === null ? (
                  <span className="muted">
                    {[
                      r.attended === null ? 'Not written down' : null,
                      r.intent === 'out' ? 'Said they couldn’t' : null,
                      r.note
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                ) : null}
                {r.attended === null ? (
                  <Button type="button" onClick={() => press(r.userId, false)}>
                    Didn’t come
                  </Button>
                ) : blank.includes(r.userId) ? (
                  <Button type="button" onClick={() => press(r.userId, null)}>
                    Take it back
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">Nobody’s on its roster.</p>
        )}
      </div>
    </section>
  )
}

/** What was written about it, by whom, and the box to write it in. */
export function Recaps({ plan }: { plan: SessionPlan }) {
  const [writing, setWriting] = useState<number | 'new' | null>(null)
  const { opener, opened } = useOpening(writing)
  const close = () => setWriting(null)
  if (plan.logs.length === 0 && !plan.can.recap) return null
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>Recap</h2>
      </div>
      <div className="panel-body stack" style={{ gap: 12 }}>
        {plan.logs.length === 0 && writing === null ? (
          <p className="muted">
            Nobody’s written it up. Your players read it on the campaign’s page.
          </p>
        ) : null}
        {plan.logs.map(log =>
          writing === log.id ? (
            <div key={log.id} ref={opened}>
              <RecapForm
                sessionId={plan.sessionId}
                written={log}
                tellsDiscord={plan.tellsDiscord}
                onSaved={close}
                onClose={close}
              />
            </div>
          ) : (
            <div key={log.id} className="stack" style={{ gap: 2 }}>
              <span className="muted" style={{ fontSize: 13 }}>
                {log.authorName}, {stamp(log.createdAt)}
              </span>
              <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{log.body}</p>
              {plan.can.recap && log.mine ? (
                <div className="row">
                  <Button ref={opener(log.id)} type="button" onClick={() => setWriting(log.id)}>
                    Change it
                  </Button>
                </div>
              ) : null}
            </div>
          )
        )}
        {writing === 'new' ? (
          <div ref={opened}>
            <RecapForm sessionId={plan.sessionId} onSaved={close} onClose={close} />
          </div>
        ) : plan.can.recap ? (
          <div className="row">
            <Button
              ref={opener('new')}
              type="button"
              {...(plan.logs.length === 0 ? { variant: 'primary' as const } : {})}
              onClick={() => setWriting('new')}
            >
              {plan.logs.length === 0 ? 'Write the recap' : 'Add another recap'}
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  )
}
