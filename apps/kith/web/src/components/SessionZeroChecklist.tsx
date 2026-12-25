import { useState, type ReactNode } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { Switch } from '@kithtown/ui/react/switch'
import {
  useCampaignRecord,
  useListing,
  useTableSurveys,
  type CampaignHome,
  type CampaignPlan
} from '../api.ts'
import { dayAndTime, onDay, stamp } from '../format.ts'
import { useFindDate } from '../inbox.ts'
import { useOpening } from '../opening.ts'
import {
  playersOf,
  useAccepting,
  useInviteLink,
  useRosterMembers,
  type RosterList
} from '../roster.ts'
import { useCopy } from '../said.ts'
import { sessionZeros } from '../session-zero.ts'
import { AskForDays } from './AskForDays.tsx'
import { NO_HOURS } from './HoursFields.tsx'
import { Failed, Unloaded } from './Notice.tsx'

const SEEN_BY = {
  public: 'Anyone can see it and ask to join.',
  members: 'Only its party can see it, so people join with your invite link.',
  organisers: 'Only you can see it, so people join with your invite link.'
} as const

/** Who has signed up: "2 signed up, 1 on the waitlist". The first are its players, on its roster already or not yet. */
function signupCount({ members, signups }: RosterList): string {
  const said = (
    [
      ['in', 'signed up'],
      ['waitlisted', 'on the waitlist'],
      ['interested', 'interested']
    ] as const
  ).flatMap(([state, words]) => {
    const n =
      signups.filter(s => s.state === state).length +
      (state === 'in' ? playersOf(members).length : 0)
    return n ? [`${n} ${words}`] : []
  })
  return said.join(', ') || 'Nobody’s signed up yet'
}

/** Where the Inbox links to (`NoDateYet`). */
const FIND_A_DATE = 'find-a-date'

/** One line of the list: whether it is done, what it is, how it stands, and what to do about it. */
function Item({
  id,
  name,
  done,
  action,
  children
}: {
  id?: string
  name: string
  done: boolean
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <li className="step" id={id}>
      <span className={done ? 'tick done' : 'tick'} aria-hidden="true">
        {done ? '✓' : ''}
      </span>
      <div className="stack gap-8">
        <h3>
          {name}
          <span className="visually-hidden">{done ? ' (done)' : ' (to do)'}</span>
        </h3>
        {children}
      </div>
      {action}
    </li>
  )
}

/**
 * On a campaign's Overview for its GM, until its regular sessions begin: what there is to do
 * around Session 0, ticked off by what is there already. Nobody starts it: a regular time does
 * (src/campaigns/begin.ts).
 */
export function SessionZeroChecklist({ plan, home }: { plan: CampaignPlan; home: CampaignHome }) {
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>Session 0 checklist</h2>
      </div>
      <ul className="steps">
        <Players plan={plan} />
        <SessionZeros home={home} />
        <FindDate plan={plan} home={home} />
        <Survey id={plan.id} />
        <RegularTime plan={plan} />
      </ul>
      <div className="panel-foot">
        {plan.staging ? (
          <p className="muted">A test campaign: it posts only to the test channel.</p>
        ) : null}
      </div>
    </section>
  )
}

function Players({ plan }: { plan: CampaignPlan }) {
  const { id } = plan
  const people = useRosterMembers(id).data
  const listing = useListing('campaign', id).data?.listing
  const link = useInviteLink(id).data
  const change = useAccepting(id)
  const [copied, copy] = useCopy()
  const taken = people
    ? playersOf(people.members).length + people.signups.filter(s => s.state === 'in').length
    : 0
  const free = plan.capacity === null ? null : Math.max(0, plan.capacity - taken)
  const seats =
    free === null
      ? ''
      : free === 0
        ? ' Every seat is taken.'
        : ` ${free} seat${free === 1 ? '' : 's'} open.`
  const on = change.isPending ? change.variables : people?.acceptingSignups
  return (
    <Item
      name="Players"
      done={taken > 0}
      action={
        link ? (
          <Button className="copy-invite" onClick={() => copy(link.url)}>
            <span aria-live="polite">{copied ? 'Copied' : 'Copy the invite link'}</span>
          </Button>
        ) : undefined
      }
    >
      <p className="muted">{people ? `${signupCount(people)}.${seats}` : '\u00a0'}</p>
      {on === undefined ? null : (
        <Switch
          checked={on}
          disabled={change.isPending}
          onChange={event => {
            // Kept once it is saved: until then the switch shows what was asked for.
            event.preventDefault()
            change.mutate(!on)
          }}
        >
          {on ? 'Accepting sign-ups' : 'Not accepting sign-ups'}
        </Switch>
      )}
      {change.isError ? <Failed>{change.error.message}</Failed> : null}
      {on && listing ? (
        <p className="muted">
          {SEEN_BY[listing.visibility as keyof typeof SEEN_BY] ?? SEEN_BY.members}{' '}
          <Link to="/games/$slug/settings" params={{ slug: id }} hash="campaign">
            Change who can see it
          </Link>
        </p>
      ) : null}
    </Item>
  )
}

function SessionZeros({ home }: { home: CampaignHome }) {
  const zeros = sessionZeros(home)
  const slug = home.listing.id
  return (
    <Item
      name="Session 0"
      done={zeros.length > 0}
      action={
        <Link to="/games/$slug/sessions" params={{ slug }} hash="add-session" className="btn">
          {zeros.length ? 'Add another' : 'Add a Session 0'}
        </Link>
      }
    >
      {zeros.length ? (
        <ul className="zeros">
          {zeros.map(one => (
            <li key={one.sessionId}>
              <Link
                to="/games/$slug/sessions/$sessionId"
                params={{ slug, sessionId: one.sessionId }}
              >
                {one.name}
              </Link>{' '}
              <span className="muted">
                {one.played
                  ? `Played ${onDay(one.startsAt)}`
                  : `${one.onHold ? 'On hold' : 'Already scheduled'}, ${dayAndTime(one.startsAt)}`}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">
          Everybody signed up is asked to it. If one evening isn’t enough, add more.
        </p>
      )}
    </Item>
  )
}

/** Asks the party which days work. The one that wins goes on the calendar as a Session 0. */
function FindDate({ plan, home }: { plan: CampaignPlan; home: CampaignHome }) {
  const slug = plan.id
  const record = useCampaignRecord(slug)
  const ask = useFindDate(slug)
  // The Inbox links straight to it.
  const linked = useRouterState({ select: state => state.location.hash === FIND_A_DATE })
  const [open, setOpen] = useState(linked)
  const { opener, opened } = useOpening(open)
  const poll = record.data?.polls.find(one => one.targetSessionId === null)
  const asking = open && record.data !== undefined && !poll
  return (
    <Item
      id={FIND_A_DATE}
      name="Find a date"
      done={!poll && sessionZeros(home).length > 0}
      action={
        poll ? (
          <Link to="/games/$slug/sessions" params={{ slug }} hash="polls" className="btn">
            See the answers
          </Link>
        ) : record.data && !asking ? (
          <Button ref={opener()} onClick={() => setOpen(true)}>
            Find a date
          </Button>
        ) : undefined
      }
    >
      <p className="muted">
        {poll
          ? `You’ve asked the party about ${poll.dates.length === 1 ? '1 day' : `${poll.dates.length} days`}.${poll.closesAt && poll.closesAt * 1000 > Date.now() ? ` They can answer until ${stamp(poll.closesAt)}.` : ''}`
          : 'Don’t know when everybody’s free? Offer some days and let them say. The one you pick becomes a Session 0.'}
      </p>
      <Unloaded what="Whether a date poll is open" query={record} />
      {asking ? (
        <div ref={opened}>
          <AskForDays
            id="find"
            campaignId={slug}
            name="Find a date"
            label="The days that might work"
            hours={NO_HOURS}
            usualMinutes={plan.usualMinutes}
            busy={ask.isPending}
            refused={ask.error?.message ?? null}
            open={slots =>
              ask.mutate(slots, {
                onSuccess: () => setOpen(false)
              })
            }
            onCancel={() => setOpen(false)}
          />
        </div>
      ) : null}
    </Item>
  )
}

function Survey({ id }: { id: string }) {
  const surveys = useTableSurveys(id).data
  const last = surveys?.surveys[0]
  return (
    <Item
      name="Survey"
      done={last !== undefined}
      action={
        last ? (
          <Link
            to="/games/$slug/surveys/$surveyId"
            params={{ slug: id, surveyId: last.id }}
            className="btn"
          >
            Read the answers
          </Link>
        ) : (
          <Link to="/games/$slug/surveys" params={{ slug: id }} className="btn">
            Send a survey
          </Link>
        )
      }
    >
      <p className="muted">
        {last && surveys
          ? `${last.title}: ${last.answered} of ${surveys.players} answered.`
          : 'Optional. Ask your players what they want from the campaign, and what to leave out.'}
      </p>
    </Item>
  )
}

function RegularTime({ plan }: { plan: CampaignPlan }) {
  const { anchor, stated } = plan.cadence
  return (
    <Item
      name="Regular time"
      done={stated}
      action={
        <Link to="/games/$slug/settings" params={{ slug: plan.id }} hash="when" className="btn">
          Set a time
        </Link>
      }
    >
      <p className="muted">
        {anchor !== null && !stated
          ? `The first day is ${onDay(anchor)}. Say how often it repeats, and the sessions go on everybody’s agenda.`
          : 'Set it when you’re ready, and the sessions go on everybody’s agenda.'}
      </p>
    </Item>
  )
}
