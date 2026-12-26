import { useState } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { stamp } from '../format.ts'
import { type SessionPlan, useCame } from '../session.ts'
import { Linked } from './WikiLink.tsx'
import { RecapForm } from './RecapForm.tsx'
import { useOpening } from '../opening.ts'
import { Failed } from './Notice.tsx'
import { usePartyOf } from './TheirAnswer.tsx'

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
  const party = usePartyOf(asked)
  const cameOf = (r: (typeof asked)[number]) =>
    r.userId in pressed ? (pressed[r.userId] ?? null) : r.attended
  // Its players: whoever runs it was there.
  const players = party.filter(one => !one.gm).map(one => cameOf(one.who))
  const n = (yes: boolean) => players.filter(one => one === yes).length
  const count = [
    n(true) || n(false) ? `${n(true)} came` : null,
    n(false) ? `${n(false)} didn’t` : null
  ]
    .filter(Boolean)
    .join(', ')
  // Whoever runs it was there, unless there are several: then each can be put right.
  const several = party.filter(one => one.gm).length > 1
  const ticked = party.filter(one => several || !one.gm).map(one => one.who)
  const guessed = ticked.some(r => r.attended !== null && !r.corrected)
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>Who came</h2>
        {count ? <strong className="num head-count">{count}</strong> : null}
      </div>
      {guessed || Object.keys(refused).length ? (
        <div className="panel-body">
          {guessed ? (
            <p className="muted">Based on what people answered. Change anyone who’s wrong.</p>
          ) : null}
          {asked.map(r =>
            refused[r.userId] ? (
              <Failed key={r.userId}>
                {r.name}: {refused[r.userId]}
              </Failed>
            ) : null
          )}
        </div>
      ) : null}
      {party.length ? (
        <ul className="short-rows ruled who-came">
          {party.map(({ who: r, gm, face, names }) =>
            gm && !several ? (
              <li key={r.userId} className="gm">
                {face}
                <div className="short-row-words">{names}</div>
              </li>
            ) : (
              <li key={r.userId} className={gm ? 'gm' : undefined}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={cameOf(r) === true}
                    onChange={event => press(r.userId, event.target.checked)}
                  />
                  {face}
                  <span className="short-row-words">
                    {names}
                    {r.intent === 'out' || r.note ? (
                      <span className="muted">
                        {[r.intent === 'out' ? 'Said they couldn’t' : null, r.note]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    ) : null}
                  </span>
                </label>
                {cameOf(r) === null ? (
                  <>
                    <span className="muted">Not written down</span>
                    <Button
                      type="button"
                      label={`Didn’t come: ${r.name}`}
                      onClick={() => press(r.userId, false)}
                    >
                      Didn’t come
                    </Button>
                  </>
                ) : (
                  <>
                    <span className={`answer ${cameOf(r) ? 'in' : 'out'}`}>
                      {cameOf(r) ? 'Came' : 'Didn’t come'}
                    </span>
                    {blank.includes(r.userId) ? (
                      <Button
                        type="button"
                        variant="quiet"
                        label={`Clear mark: ${r.name}`}
                        onClick={() => press(r.userId, null)}
                      >
                        Clear mark
                      </Button>
                    ) : null}
                  </>
                )}
              </li>
            )
          )}
        </ul>
      ) : (
        <p className="panel-body muted">Nobody’s on its roster.</p>
      )}
    </section>
  )
}

/** What was written about it, by whom, and the box to write it in. */
export function Recaps({ plan }: { plan: SessionPlan }) {
  const [writing, setWriting] = useState<number | 'new' | null>(null)
  const { opener, opened } = useOpening(writing)
  const close = () => setWriting(null)
  // A player's own is not the GM's, who still has theirs to write.
  const written = plan.logs.filter(log => !log.byPlayer)
  const logs = [...written, ...plan.logs.filter(log => log.byPlayer)]
  const add = (
    <Button
      ref={opener('new')}
      type="button"
      {...(written.length === 0 ? { variant: 'primary' as const } : {})}
      onClick={() => setWriting('new')}
    >
      {written.length === 0 ? 'Write the recap' : 'Add another recap'}
    </Button>
  )
  // The last one's own button and the one for another stand side by side.
  const last = logs.at(-1)
  const beside = plan.can.recap && writing === null && last?.mine ? last.id : null
  if (plan.logs.length === 0 && !plan.can.recap) return null
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>Recap</h2>
      </div>
      <div className="panel-body stack gap-12">
        {logs.length === 0 && writing === null ? <p className="muted">No recap yet.</p> : null}
        {logs.map(log =>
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
            <div key={log.id} className="stack gap-4">
              <span className="muted small">
                {log.authorName}, {stamp(log.createdAt)}
              </span>
              <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                <Linked text={log.body} />
              </p>
              {plan.can.recap && log.mine ? (
                <div className="row">
                  <Button ref={opener(log.id)} type="button" onClick={() => setWriting(log.id)}>
                    Edit recap
                  </Button>
                  {beside === log.id ? add : null}
                </div>
              ) : null}
            </div>
          )
        )}
        {writing === 'new' ? (
          <div ref={opened}>
            <RecapForm sessionId={plan.sessionId} onSaved={close} onClose={close} />
          </div>
        ) : plan.can.recap && beside === null ? (
          <div className="row">{add}</div>
        ) : null}
      </div>
    </section>
  )
}
