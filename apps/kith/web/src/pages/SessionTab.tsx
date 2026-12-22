import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useParams } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { Confirm } from '@kithtown/ui/react/confirm'
import {
  outOf,
  useSessionAct,
  useSessionPlan,
  type SessionAct,
  type SessionPlan
} from '../session.ts'
import { ChangeSession } from '../components/ChangeSession.tsx'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { HoursFields, hoursAt, spanOf, type Hours } from '../components/HoursFields.tsx'
import { SubmitButton } from '../components/SubmitButton.tsx'
import { comingDay, listed, onDay, stamp, time } from '../format.ts'

const STATE: Record<string, string> = {
  SCHEDULED: 'Scheduled',
  CONFIRMED: 'On',
  JEOPARDY: 'On hold',
  LOCKED: 'On',
  PLAYED: 'Played',
  CANCELLED: 'Called off'
}

const INTENT = { in: 'In', out: 'Can’t make it', maybe: 'Maybe' } as const

type Asked = 'lock' | 'play' | 'cancel' | 'restore' | 'never'

/** Those of them the GM hasn't already decided to play without. */
const holdingUp = (plan: SessionPlan) =>
  outOf({ ...plan, roster: plan.roster.filter(r => !r.excused) })

/** What going ahead is called: once whoever was out is back in, it's without nobody. */
const playLabel = (plan: SessionPlan) =>
  holdingUp(plan).length ? 'Play without them' : 'Play as planned'

/** The asks before an action the table hears about. */
const asks = (
  plan: SessionPlan
): Record<Asked, { heading: string; message: string; label: string; danger?: true }> => {
  const out = outOf(plan)
  const held = listed(holdingUp(plan))
  return {
    lock: {
      heading: 'Lock it?',
      message: 'Answers stop moving it, and nothing unlocks it.',
      label: 'Lock it'
    },
    play: {
      heading: held ? `Play without ${held}?` : 'Play it as planned?',
      message: `${plan.openPollIds.length ? 'The date poll closes. ' : ''}${
        plan.tellsDiscord && plan.startsAt * 1000 > Date.now()
          ? `The table is told ${plan.name} is on.`
          : `${plan.name} shows as on for the whole table.`
      }`,
      label: playLabel(plan)
    },
    cancel: {
      heading: `Call off ${plan.name}, ${comingDay(plan.startsAt)}?`,
      message: plan.tellsDiscord
        ? 'Kith.town posts that it’s off and takes it off everyone’s calendar. You can put it back on until it was due to start.'
        : 'It comes off everyone’s calendar. You can put it back on until it was due to start.',
      label: 'Call it off',
      danger: true
    },
    restore: {
      heading: `Put ${plan.name} back on?`,
      message: `${plan.tellsDiscord ? 'If the table was told it was off, it’s told it’s on again.' : 'It goes back on everyone’s calendar.'} ${plan.quorum.rule === 'unanimous' && out.length ? `${listed(out)} still can’t make it, so it’s on without them.` : 'What everybody said about it still stands.'}`,
      label: 'Put it back on'
    },
    never: {
      heading: 'It never happened?',
      message:
        'It was marked played but didn’t happen. No notice goes out, and its register is wiped.',
      label: 'It never happened',
      danger: true
    }
  }
}

/** Where it stands, in words. */
function standing(plan: SessionPlan): string {
  const q = plan.quorum
  const out = listed(outOf(plan))
  if (plan.state === 'CANCELLED') return 'It’s called off.'
  if (plan.state === 'PLAYED') return `${plan.roster.filter(r => r.attended).length} came.`
  if (plan.openPollIds.length)
    return plan.state === 'JEOPARDY'
      ? 'It’s on hold while the table picks another date.'
      : 'A date poll is open to move it.'
  if (plan.state === 'LOCKED') return 'It’s on, whoever is out.'
  if (q.rule !== 'unanimous')
    return `${q.saidIn} in${q.required ? ` of the ${q.required} it needs` : ''}.`
  if (!q.met)
    return `${listed(holdingUp(plan)) || 'Somebody'} can’t make it, so it’s on hold until you decide.`
  return out ? `It’s on without ${out}.` : 'Nobody’s said they can’t make it.'
}

/**
 * One session of a table you run: who has said what, and what you can do with
 * it (change its time or place, ask the table for a day, play without somebody, lock it, call it off, put
 * it back on, or say a played one never happened).
 */
export function SessionTab() {
  const { id, sessionId } = useParams({
    from: '/shell/dashboard/campaign/tables/$id/sessions/$sessionId'
  })
  const plan = useSessionPlan(sessionId)
  const [last, setSaid] = useState<Said | null>(null)
  return (
    <>
      <SaidNotice said={last?.plan.sessionId === sessionId ? last : null} />
      {plan.isError ? (
        <div className="notice error">
          <p>{plan.error.message}</p>
          <GetJarvis />
        </div>
      ) : null}
      {plan.data ? (
        <SessionBody plan={plan.data} onChanged={setSaid} onCalledOff={() => setSaid(null)} />
      ) : null}
    </>
  )
}

/** What was just done to a session, said outside its panel, which may be another's by then. */
export interface Said {
  plan: SessionPlan
  words: string
}

export function SaidNotice({ said, after = '' }: { said: Said | null; after?: string }) {
  const ref = useRef<HTMLParagraphElement>(null)
  // What was pressed is gone, so the reader is put where the outcome is.
  useEffect(() => {
    if (said) ref.current?.focus()
  }, [said])
  return said ? (
    <p className="notice" role="status" tabIndex={-1} ref={ref}>
      {said.words}
      {said.plan.tellsDiscord ? ' The table will be told in Discord.' : ''}
      {after}
    </p>
  ) : null
}

export function SessionBody({
  plan,
  onCalledOff,
  onChanged
}: {
  plan: SessionPlan
  /** It was just called off here, so whoever shows the next one can say so. */
  onCalledOff?: (plan: SessionPlan) => void
  onChanged: (said: Said) => void
}) {
  const act = useSessionAct(plan.sessionId, plan.campaignId)
  const [asking, setAsking] = useState<Asked | null>(null)
  const [changing, setChanging] = useState(false)
  const ask = asking ? asks(plan)[asking] : null
  const run = (action: SessionAct, done?: () => void) =>
    act.mutate(action, done ? { onSuccess: done } : {})
  const q = plan.quorum
  // Somebody who no longer plays keeps their old answer, which counts for nothing: last, and without it.
  const roster = [...plan.roster.filter(r => !r.ghost), ...plan.roster.filter(r => r.ghost)]
  // Once it's over, silence is no answer: they may have joined since.
  const over = plan.state === 'CANCELLED' || plan.state === 'PLAYED'
  const silent = q.rule === 'unanimous' && !over ? 'Counted as coming' : 'Not heard from'
  const changes = plan.can.change && plan.campaignId !== null
  // A refused form says so under its own button; anything else, or a form it no longer has, above the buttons.
  const refusal = (which: SessionAct['act']) =>
    act.isError && act.variables.act === which ? act.error.message : null
  const pollRefused = plan.can.poll && !(changes && changing) ? refusal('poll') : null
  const changeRefused = changes && changing ? refusal('change') : null
  return (
    <>
      <section className="panel">
        <div className="panel-head label">
          <span>{plan.title}</span>
          <span className="muted">{STATE[plan.state] ?? plan.state}</span>
        </div>
        <div className="panel-body stack" style={{ gap: 12 }}>
          <div>
            <p className="when">{onDay(plan.startsAt)}</p>
            <p className="num">
              {time(plan.startsAt)} to {time(plan.endsAt)}
              {plan.location ? ` at ${plan.location}` : ''}
            </p>
          </div>
          <p className="muted" style={{ fontSize: 13 }}>
            {standing(plan)}
            {plan.threadUrl ? (
              <>
                {' '}
                <a href={plan.threadUrl}>Its thread</a>
              </>
            ) : null}
            {plan.eventUrl ? (
              <>
                {' · '}
                <a href={plan.eventUrl}>Its event</a>
              </>
            ) : null}
            {plan.sync.state === 'failing'
              ? ` · Calendar sync failing: ${plan.sync.lastError ?? 'no reason given'}`
              : ''}
          </p>
          {act.isError && !pollRefused && !changeRefused ? (
            <p className="notice error" role="alert">
              {act.error.message}
            </p>
          ) : null}
          <div className="row">
            {plan.can.playWithout ? (
              <Button
                type="button"
                variant="primary"
                disabled={act.isPending}
                onClick={() => setAsking('play')}
              >
                {playLabel(plan)}
              </Button>
            ) : null}
            {plan.can.restore ? (
              <Button
                type="button"
                variant="primary"
                disabled={act.isPending}
                onClick={() => setAsking('restore')}
              >
                Put it back on
              </Button>
            ) : null}
            {changes ? (
              <Button
                type="button"
                aria-expanded={changing}
                disabled={act.isPending}
                onClick={() => setChanging(open => !open)}
              >
                Change time or place
              </Button>
            ) : null}
            {plan.can.lock ? (
              <Button type="button" disabled={act.isPending} onClick={() => setAsking('lock')}>
                Lock it
              </Button>
            ) : null}
            {plan.can.cancel ? (
              <Button
                type="button"
                variant="danger"
                disabled={act.isPending}
                onClick={() => setAsking('cancel')}
              >
                Call it off
              </Button>
            ) : null}
            {plan.can.neverHappened ? (
              <Button
                type="button"
                variant="danger"
                disabled={act.isPending}
                onClick={() => setAsking('never')}
              >
                It never happened
              </Button>
            ) : null}
          </div>
          {changes && changing ? (
            <ChangeSession
              session={plan}
              busy={act.isPending}
              refused={changeRefused}
              send={(change, words) =>
                run({ act: 'change', ...change }, () => {
                  setChanging(false)
                  onChanged({ plan, words })
                })
              }
              close={() => setChanging(false)}
            />
          ) : null}
          {plan.openPollIds.length ? (
            <p className="muted">
              Everybody answers the date poll in their Inbox, and you settle it on the Record tab.
            </p>
          ) : null}
          {plan.can.poll && !(changes && changing) ? (
            <PollForm
              busy={act.isPending}
              refused={pollRefused}
              session={plan}
              open={(slots, done) => act.mutate({ act: 'poll', slots }, { onSuccess: done })}
            />
          ) : null}
        </div>
      </section>
      <section className="panel">
        <div className="panel-head label">
          <span>Who’s coming</span>
        </div>
        <div className="panel-body">
          {roster.length ? (
            <ul className="people-list">
              {roster.map(r => (
                <li key={r.userId}>
                  <span>{r.name}</span>
                  <span
                    className={
                      r.attended === null && r.intent && !r.ghost ? `answer ${r.intent}` : 'muted'
                    }
                  >
                    {r.attended !== null
                      ? r.attended
                        ? 'Came'
                        : 'Didn’t come'
                      : r.ghost
                        ? 'Ghost'
                        : r.intent
                          ? INTENT[r.intent]
                          : r.onRoster
                            ? silent
                            : 'Not heard from'}
                    {r.note && !r.ghost ? ` · ${r.note}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">Nobody’s on its roster.</p>
          )}
        </div>
      </section>
      {plan.logs.length ? (
        <section className="panel">
          <div className="panel-head label">
            <span>Written down</span>
          </div>
          <div className="panel-body stack" style={{ gap: 12 }}>
            {plan.logs.map(log => (
              <div key={log.id} className="stack" style={{ gap: 2 }}>
                <span className="muted" style={{ fontSize: 13 }}>
                  {log.authorName}, {stamp(log.createdAt)}
                </span>
                <p style={{ whiteSpace: 'pre-wrap' }}>{log.body}</p>
              </div>
            ))}
          </div>
        </section>
      ) : null}
      <Confirm
        open={ask !== null}
        heading={ask?.heading ?? ''}
        message={ask?.message ?? ''}
        confirmLabel={ask?.label ?? ''}
        cancelLabel="Not yet"
        {...(ask?.danger ? { danger: true } : {})}
        onStConfirm={() => {
          const which = asking
          setAsking(null)
          if (which === 'lock') run({ act: 'lock' })
          if (which === 'play') run({ act: 'play', out: plan.outKey })
          if (which === 'restore') run({ act: 'restore' })
          if (which === 'cancel') run({ act: 'cancel' }, () => onCalledOff?.(plan))
          if (which === 'never') run({ act: 'cancel', played: true })
        }}
        onStCancel={() => setAsking(null)}
      />
    </>
  )
}

/** The most days one poll takes (`MAX_DATES` in src/polls/parse-dates.ts). */
const MAX_DAYS = 10

/** Another date: the days that might work, each at the session's own hours until somebody changes them. */
function PollForm({
  busy,
  refused,
  session,
  open
}: {
  busy: boolean
  refused: string | null
  session: { startsAt: number; endsAt: number }
  open: (slots: { startsAt: number; endsAt: number }[], done: () => void) => void
}) {
  const usualMinutes = Math.round((session.endsAt - session.startsAt) / 60)
  const blank = (key: number): Hours & { key: number } => ({
    ...hoursAt(session.startsAt, usualMinutes),
    day: '',
    key
  })
  const [days, setDays] = useState(() => [blank(0)])
  const slots = days.map(spanOf).filter(span => span !== null)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (slots.length === days.length) open(slots, () => setDays([blank(0)]))
  }
  return (
    <form className="stack" style={{ gap: 8 }} onSubmit={submit}>
      <p className="label">Ask the table for a day: the ones that might work</p>
      {days.map((day, i) => (
        <fieldset
          key={day.key}
          className="row"
          style={{ padding: 0, border: 0 }}
          aria-label={days.length > 1 ? `Day ${i + 1}` : 'The day'}
        >
          <HoursFields
            id={`poll-${day.key}`}
            value={day}
            usualMinutes={usualMinutes}
            onChange={hours =>
              setDays(all => all.map(one => (one.key === day.key ? { ...one, ...hours } : one)))
            }
          />
          {days.length > 1 ? (
            <Button
              type="button"
              aria-label={`Take off day ${i + 1}`}
              onClick={() => setDays(all => all.filter(one => one.key !== day.key))}
            >
              Take off
            </Button>
          ) : null}
        </fieldset>
      ))}
      <div className="row">
        {days.length < MAX_DAYS ? (
          <Button
            type="button"
            onClick={() => setDays(all => [...all, blank(Math.max(...all.map(d => d.key)) + 1)])}
          >
            Add another day
          </Button>
        ) : null}
        <SubmitButton disabled={busy || slots.length < days.length}>Ask the table</SubmitButton>
      </div>
      {refused ? (
        <p className="notice error" role="alert">
          {refused}
        </p>
      ) : null}
    </form>
  )
}
