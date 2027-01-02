import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { Switch } from '@kithtown/ui/react/switch'
import { useListing, type Person } from '../api.ts'
import { ago } from '../format.ts'
import { useAskAnswer, useAskAnswers } from '../inbox.ts'
import { useInTurn } from '../in-turn.ts'
import { useAccepting, type RosterAsk, type RosterList, type RosterSignup } from '../roster.ts'
import { useListPlace } from '../said.ts'
import { Face } from './Face.tsx'
import { BlockPerson } from './BlockPerson.tsx'
import { DeclineAsk } from './DeclineAsk.tsx'
import { Character } from './Character.tsx'
import { Failed } from './Notice.tsx'

/**
 * How people come into a campaign, on its Party tab: whoever asks to join, each
 * with their answer, and the one switch for whether its page takes asks at all.
 */

function Named({
  person,
  as,
  away
}: {
  person: Person
  /** Who they play, or null for nobody yet. Left out, they have no seat to play one in. */
  as?: string | null
  /** The game site that couldn't say, by its name. */
  away?: string | undefined
}) {
  return (
    <span className="person">
      <Face person={person} />
      <span>
        {as === undefined ? (
          person.name
        ) : (
          <>
            <strong>
              <Character name={as} away={away} />
            </strong>
            <small className="muted">{person.name}</small>
          </>
        )}
      </span>
    </span>
  )
}

/** Whom its GM invited to play again, and who isn't in it. Nothing at all once everybody is. */
export function InvitedByName({ invited }: { invited: RosterList['invited'] }) {
  if (!invited.length) return null
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>Invited</h2>
        <span className="num">{invited.length}</span>
      </div>
      <div className="panel-body">
        <ul className="people-list">
          {invited.map(({ person, declined }) => (
            <li key={person.id}>
              <Named person={person} />
              <span className="muted small">{declined ? 'Not this time' : 'No answer yet'}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

/** Who asks to join. Nothing at all while nobody does. */
export function Asking({
  asks: all,
  full,
  forming
}: {
  asks: RosterAsk[]
  full: boolean
  forming: boolean
}) {
  const { change, refused } = useInTurn(useAskAnswer().mutateAsync)
  const answering = useAskAnswers()
  // One just answered goes at once, and is back if Kith.town won't have it.
  const asks = all.filter(ask => !answering.some(one => one.askId === ask.id))
  const [declining, setDeclining] = useState<RosterAsk | null>(null)
  const [blocking, setBlocking] = useState<RosterAsk | null>(null)
  const [said, setSaid] = useState('')
  const { list, going } = useListPlace<HTMLUListElement>(asks.length)
  const send = (ask: RosterAsk, how: 'let-in' | 'decline') => {
    going(asks.findIndex(one => one.id === ask.id))
    setSaid('')
    change({ id: ask.id, name: ask.person.name }, { askId: ask.id, answer: how }, ({ message }) =>
      setSaid(message)
    )
  }
  if (!all.length && !said && !refused.length) return null
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>Asking to join</h2>
        <span className="num">{asks.length}</span>
      </div>
      <div className="panel-body stack gap-8">
        {asks.length ? (
          <ul className="people-list asking" ref={list}>
            {asks.map(ask => (
              <li key={ask.id}>
                <span className="stack gap-4">
                  <Named person={ask.person} />
                  <span className="muted small">Asked {ago(ask.askedAt)}</span>
                  {ask.message ? <span className="ask-message">“{ask.message}”</span> : null}
                </span>
                <span className="row gap-8">
                  <Button
                    variant="primary"
                    label={`Let them in: ${ask.person.name}`}
                    onClick={() => send(ask, 'let-in')}
                  >
                    Let them in
                  </Button>
                  <Button
                    label={`Not this time: ${ask.person.name}`}
                    onClick={() => setDeclining(ask)}
                  >
                    Not this time
                  </Button>
                  <Button
                    variant="quiet"
                    label={`Block ${ask.person.name}`}
                    onClick={() => setBlocking(ask)}
                  >
                    Block
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {asks.length && full ? (
          <p className="muted small">
            {forming
              ? 'Full. Anyone you let in goes on the waitlist.'
              : 'Every seat is taken. Raise the most it seats on Settings to let somebody in.'}
          </p>
        ) : null}
        {refused.map(words => (
          <Failed key={words}>{words}</Failed>
        ))}
        <p className="muted" role="status">
          {said}
        </p>
      </div>
      <DeclineAsk
        name={declining?.person.name ?? null}
        onClose={() => setDeclining(null)}
        onDecline={() => {
          if (declining) send(declining, 'decline')
        }}
      />
      <BlockPerson
        person={blocking?.person ?? null}
        onClose={() => setBlocking(null)}
        onDone={setSaid}
      />
    </section>
  )
}

const GROUPS = [
  ['in', 'Signed up'],
  ['waitlisted', 'On the waitlist'],
  ['interested', 'Interested']
] as const

/**
 * The switch, and who has signed up while it forms. Its players on the roster count
 * as signed up, and are edited there; the others join it when it starts.
 */
export function SignUps({
  id,
  accepting,
  forming,
  players,
  signups,
  link,
  said,
  remove
}: {
  id: string
  accepting: boolean
  forming: boolean
  players: number
  signups: RosterSignup[]
  /** Whether it has an invite link. */
  link: boolean
  /** What came of the last time somebody was taken out here. */
  said: string
  /** Takes somebody out, once whoever runs it says yes. */
  remove: (signup: RosterSignup) => void
}) {
  const change = useAccepting(id)
  const listing = useListing('campaign', id).data?.listing
  const on = change.isPending ? change.variables : accepting
  const seated = signups.filter(s => s.state !== 'interested').length
  const place = useListPlace<HTMLDivElement>(seated)
  const placed = players + signups.filter(s => s.state === 'in').length
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>Signups</h2>
        {forming ? <span className="num">{placed}</span> : null}
      </div>
      <div className="panel-body stack gap-12">
        <Switch
          checked={on}
          disabled={change.isPending}
          onChange={event => {
            // Kept once it is saved: until then the switch shows what was asked for.
            event.preventDefault()
            change.mutate(!accepting)
          }}
        >
          {on ? 'Accepting signups' : 'Not accepting signups'}
        </Switch>
        {change.isError ? <Failed>{change.error.message}</Failed> : null}
        <p className="muted small">
          {!on ? (
            <>Nobody can ask to join.{link ? ' Your invite link still works.' : ''}</>
          ) : listing && listing.visibility !== 'public' ? (
            <>
              {link ? 'Only people with your invite link can join. ' : ''}To let anyone ask, change
              who can see it in{' '}
              <Link to="/campaigns/$slug/settings" params={{ slug: id }}>
                Settings
              </Link>
              .
            </>
          ) : (
            <>People ask to join from its page, and you say yes or no.</>
          )}
        </p>
        <div className="stack groups gap-12" ref={place.list}>
          {GROUPS.map(([state, words]) => {
            const people = signups.filter(s => s.state === state)
            return people.length ? (
              <div key={state} className="stack gap-8">
                <h3 className="label">{words}</h3>
                <ul className="people-list">
                  {people.map(s => (
                    <li key={s.person.id}>
                      <Named
                        person={s.person}
                        {...(state === 'interested'
                          ? {}
                          : { as: s.characterName, away: s.characterAway })}
                      />
                      {state === 'interested' ? null : (
                        <Button
                          size="sm"
                          onClick={() => {
                            place.going(0)
                            remove(s)
                          }}
                        >
                          Take out
                          <span className="visually-hidden"> {s.person.name}</span>
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null
          })}
        </div>
        <p className="muted" role="status">
          {said}
        </p>
        {signups.some(s => s.state === 'in') ? (
          <p className="muted small">
            Everyone signed up joins the party once the campaign has a regular time.
          </p>
        ) : null}
        {forming && !players && !signups.length ? (
          <p className="empty">
            Nobody’s signed up yet.{link ? ' Send them the invite link.' : ''}
          </p>
        ) : null}
      </div>
    </section>
  )
}
