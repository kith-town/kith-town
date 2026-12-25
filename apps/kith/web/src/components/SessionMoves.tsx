import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { Confirm } from '@kithtown/ui/react/confirm'
import { CALL_OFF, callOffAsk } from '../call-off.ts'
import { outOf, useSessionAct, type SessionAct, type SessionPlan } from '../session.ts'
import { comingDay, listed } from '../format.ts'
import { ChangeSession } from './ChangeSession.tsx'
import { useMissing } from '../missing.tsx'
import { type Day, DayRows, daysMissing, MAX_DAYS, nextKey } from './DayRows.tsx'
import { hoursAt, spanOf } from './HoursFields.tsx'
import { Failed } from './Notice.tsx'
import { SendButton } from './SendButton.tsx'
import { StopPoll } from './StopPoll.tsx'
import { SubmitButton } from './SubmitButton.tsx'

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
      {said.plan.tellsDiscord ? ' The party will be told in Discord.' : ''}
      {after}
    </p>
  ) : null
}

/** What asking the party to move it is called, on its button and its form. */
const ANOTHER = 'Ask for another date'

type Asked = 'play' | 'lock' | 'cancel' | 'restore' | 'never'

/** Those of them the GM hasn't already decided to play without. */
export const holdingUp = (plan: SessionPlan) =>
  outOf({ ...plan, roster: plan.roster.filter(r => !r.excused) })

/** What going ahead is called: once whoever was out is back in, it's without nobody. */
const playLabel = (plan: SessionPlan) =>
  holdingUp(plan).length ? 'Play without them' : 'Play as planned'

/** The asks before an action the table hears about. */
export const asks = (
  plan: SessionPlan
): Record<
  Asked,
  { heading: string; message: string; label: string; keep?: string; danger?: true }
> => {
  const out = outOf(plan)
  const held = listed(holdingUp(plan))
  return {
    play: {
      heading: held ? `Play without ${held}?` : `Play ${plan.name} as planned?`,
      message: `${plan.openPollIds.length ? 'The date poll closes. ' : ''}${
        plan.tellsDiscord && plan.startsAt * 1000 > Date.now()
          ? `The party is told ${plan.name} is on.`
          : `${plan.name} shows as on for the whole party.`
      }`,
      label: playLabel(plan)
    },
    lock: {
      heading: `Lock the date of ${plan.name}?`,
      message:
        'The date poll closes, and unlocking the date doesn’t open it again. Answers are closed until you unlock it.',
      label: 'Lock the date'
    },
    cancel: callOffAsk(plan.name, plan.startsAt, plan.tellsDiscord),
    restore: {
      heading: `Put ${plan.name} back on?`,
      message: `${plan.tellsDiscord ? 'If the party was told it was off, it’s told it’s on again.' : 'It goes back on everyone’s calendar.'} ${plan.quorum.rule === 'unanimous' && out.length ? `${listed(out)} still can’t make it, so it’s on without them.` : 'What everybody said about it still stands.'}`,
      label: 'Put session back on'
    },
    never: {
      heading: `Mark ${plan.name} as not played?`,
      message:
        'It was marked played but didn’t happen. No notice goes out, and its register is wiped.',
      label: 'Mark as not played',
      danger: true
    }
  }
}

const OnSessions = ({ id }: { id: string | null }) =>
  id === null ? (
    'on Sessions'
  ) : (
    <Link to="/games/$slug/sessions" params={{ slug: id }}>
      on Sessions
    </Link>
  )

/**
 * What its GM can do with a session: change its time or place, play without somebody, lock and unlock its date, call
 * it off, put it back on, or say a played one never happened. `polls` also asks the party for another date.
 */
export function SessionMoves({
  plan,
  polls = false,
  onCalledOff,
  onChanged
}: {
  plan: SessionPlan
  polls?: boolean
  /** It was just called off here, so whoever shows the next one can say so. */
  onCalledOff?: ((plan: SessionPlan) => void) | undefined
  onChanged: (said: Said) => void
}) {
  const act = useSessionAct(plan.sessionId, plan.campaignId)
  const [asking, setAsking] = useState<Asked | null>(null)
  /** The one form open under the buttons. */
  const [form, setForm] = useState<'change' | 'poll' | null>(null)
  const turn = (which: 'change' | 'poll') => setForm(open => (open === which ? null : which))
  const ask = asking ? asks(plan)[asking] : null
  const run = (action: SessionAct, done?: () => void) =>
    act.mutate(action, done ? { onSuccess: done } : {})
  const changes = plan.can.change && plan.campaignId !== null
  const changing = changes && form === 'change'
  const asksDays = polls && plan.can.poll
  const polling = asksDays && form === 'poll'
  // A refused form says so under its own button; anything else, or a form it no longer has, above the buttons.
  const refusal = (which: SessionAct['act']) =>
    act.isError && act.variables.act === which ? act.error.message : null
  const pollRefused = polling ? refusal('poll') : null
  const changeRefused = changing ? refusal('change') : null
  return (
    <>
      {act.isError && !pollRefused && !changeRefused ? <Failed>{act.error.message}</Failed> : null}
      <div className="row">
        {plan.can.playWithout ? (
          <SendButton
            type="button"
            variant="primary"
            sending={act.isPending}
            onClick={() => setAsking('play')}
          >
            {playLabel(plan)}
          </SendButton>
        ) : null}
        {plan.can.restore ? (
          <SendButton
            type="button"
            variant="primary"
            sending={act.isPending}
            onClick={() => setAsking('restore')}
          >
            Put session back on
          </SendButton>
        ) : null}
        {changes ? (
          <SendButton
            type="button"
            expanded={changing}
            sending={act.isPending}
            onClick={() => turn('change')}
          >
            Change time or place
          </SendButton>
        ) : null}
        {asksDays ? (
          <SendButton
            type="button"
            expanded={polling}
            sending={act.isPending}
            onClick={() => turn('poll')}
          >
            {ANOTHER}
          </SendButton>
        ) : null}
        {/* One button that turns: the keyboard stays on it, and nothing is asked, since it can be turned back.
            Not so for an open date poll, which locking closes for good. */}
        {plan.can.lock || plan.can.unlock ? (
          <SendButton
            type="button"
            sending={act.isPending}
            onClick={() => {
              if (plan.can.unlock) run({ act: 'unlock' })
              else if (plan.openPollIds.length) setAsking('lock')
              else run({ act: 'lock' })
            }}
          >
            {plan.can.unlock ? 'Unlock the date' : 'Lock the date'}
          </SendButton>
        ) : null}
        {plan.can.cancel ? (
          <SendButton type="button" sending={act.isPending} onClick={() => setAsking('cancel')}>
            {CALL_OFF}
          </SendButton>
        ) : null}
        {plan.can.neverHappened ? (
          <SendButton
            type="button"
            variant="danger"
            sending={act.isPending}
            onClick={() => setAsking('never')}
          >
            It never happened
          </SendButton>
        ) : null}
      </div>
      <p className="muted said" role="status">
        {act.isSuccess && act.variables.act === 'lock' && plan.state === 'LOCKED'
          ? 'The date is locked. Answers are closed until you unlock it.'
          : act.isSuccess && act.variables.act === 'unlock' && plan.state !== 'LOCKED'
            ? 'The date is unlocked. Answers are open again.'
            : ''}
      </p>
      {changing ? (
        <ChangeSession
          session={plan}
          busy={act.isPending}
          refused={changeRefused}
          send={(change, words) =>
            run({ act: 'change', ...change }, () => {
              setForm(null)
              onChanged({ plan, words })
            })
          }
          close={() => setForm(null)}
        />
      ) : null}
      {plan.openPollIds.length ? (
        <p className="muted">
          Everybody answers the date poll in their Inbox, and you settle it{' '}
          {polls ? 'under Open date polls, on Sessions' : <OnSessions id={plan.campaignId} />}.
        </p>
      ) : null}
      {polls && plan.openPollIds[0] && plan.state !== 'LOCKED' ? (
        <div className="row">
          <StopPoll
            pollId={plan.openPollIds[0]}
            session={{ title: plan.name, startsAt: plan.startsAt }}
          />
        </div>
      ) : null}
      {polling ? (
        <PollForm
          busy={act.isPending}
          refused={pollRefused}
          session={plan}
          open={slots =>
            run({ act: 'poll', slots }, () => {
              setForm(null)
              onChanged({ plan, words: `The party is asked for another date for ${plan.name}.` })
            })
          }
          close={() => setForm(null)}
        />
      ) : null}
      <Confirm
        open={ask !== null}
        heading={ask?.heading ?? ''}
        message={ask?.message ?? ''}
        confirmLabel={ask?.label ?? ''}
        cancelLabel={ask?.keep ?? 'Cancel'}
        {...(ask?.danger ? { danger: true } : {})}
        onStConfirm={() => {
          const which = asking
          setAsking(null)
          if (which === 'play') run({ act: 'play', out: plan.outKey })
          if (which === 'lock') run({ act: 'lock' })
          if (which === 'restore') run({ act: 'restore' })
          if (which === 'cancel') run({ act: 'cancel' }, () => onCalledOff?.(plan))
          if (which === 'never') run({ act: 'cancel', played: true })
        }}
        onStCancel={() => setAsking(null)}
      />
    </>
  )
}

/** Another date: the days that might work, each at the session's own hours until somebody changes them. */
function PollForm({
  busy,
  refused,
  session,
  open,
  close
}: {
  busy: boolean
  refused: string | null
  session: { startsAt: number; endsAt: number }
  open: (slots: { startsAt: number; endsAt: number }[]) => void
  close: () => void
}) {
  const usualMinutes = Math.round((session.endsAt - session.startsAt) / 60)
  const blank = (key: number): Day => ({
    ...hoursAt(session.startsAt, usualMinutes),
    day: '',
    key
  })
  const [days, setDays] = useState(() => [blank(0)])
  const slots = days.map(spanOf).filter(span => span !== null)
  const needs = useMissing(daysMissing('poll', days))
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (needs.ready()) open(slots)
  }
  // Opened below its button, so the keyboard goes to the first field.
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    form.current?.querySelector<HTMLElement>('input, select')?.focus()
  }, [])
  return (
    <form ref={form} className="stack gap-8" aria-label={ANOTHER} onSubmit={submit}>
      <p className="muted">
        Pick the days that might work. The party says which they can make, and you settle on one.
      </p>
      <DayRows
        id="poll"
        days={days}
        usualMinutes={usualMinutes}
        few={1}
        needs={needs}
        onChange={setDays}
      />
      <div className="row">
        {days.length < MAX_DAYS ? (
          <Button type="button" onClick={() => setDays(all => [...all, blank(nextKey(all))])}>
            Add another day
          </Button>
        ) : null}
        <SubmitButton sending={busy}>Ask the party</SubmitButton>
        <SendButton type="button" sending={busy} onClick={close}>
          Cancel
        </SendButton>
      </div>
      {refused ? <Failed>{refused}</Failed> : null}
    </form>
  )
}
