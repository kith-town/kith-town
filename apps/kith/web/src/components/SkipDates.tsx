import { useState, type FormEvent } from 'react'
import { Confirm } from '@kithtown/ui/react/confirm'
import { useSkipAsk, useSkipDates, type CampaignPlan, type DateRange } from '../api.ts'
import { comingDay, isoDay, listed, plainDay } from '../format.ts'
import { useMissing } from '../missing.tsx'
import { Failed } from './Notice.tsx'
import { SendButton } from './SendButton.tsx'
import { SubmitButton } from './SubmitButton.tsx'

const NONE: DateRange = { from: '', until: '' }
/** How many are named before a dialog only counts the rest. */
const NAMED = 4

type Falling = { sessionId: string | null; name: string; startsAt: number }

const sessions = (n: number) => (n === 1 ? 'session' : `${n} sessions`)

function called(falling: Falling[]): string {
  const names = falling.map(one => `${one.name} (${comingDay(one.startsAt)})`)
  return names.length <= NAMED
    ? listed(names)
    : listed([...names.slice(0, NAMED - 1), `${names.length - NAMED + 1} more`])
}

/**
 * A stretch the campaign doesn't play, such as the holidays: every session on those dates is called
 * off at once, after the GM has read which. Each can go back on, like any other called off.
 */
export function SkipDates({
  plan,
  onDone
}: {
  plan: CampaignPlan
  /** Shut it, saying what was called off if anything was. */
  onDone: (said?: string) => void
}) {
  const ask = useSkipAsk(plan.id)
  const skip = useSkipDates(plan.id)
  const [range, setRange] = useState(NONE)
  const [said, setSaid] = useState('')
  const [asking, setAsking] = useState<{ range: DateRange; falling: Falling[] } | null>(null)
  const { from, until } = range
  const needs = useMissing({
    'skip-from': !from && 'Pick the first day.',
    'skip-until': !until
      ? 'Pick the last day.'
      : from && until < from && 'Pick a day after the first.'
  })
  const set = (change: Partial<DateRange>) => {
    setSaid('')
    setRange(was => ({ ...was, ...change }))
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    setSaid('')
    skip.reset()
    if (!needs.ready()) return
    ask.mutate(range, {
      onSuccess: ({ sessions: falling }) => {
        if (falling.length) setAsking({ range, falling })
        else setSaid(`No session falls from ${plainDay(from)} to ${plainDay(until)}.`)
      }
    })
  }
  const falling = asking?.falling ?? []
  // Only one already planned is news to the party: nobody has seen the rest.
  const told = falling.some(one => one.sessionId) && plan.discordChannelId && !plan.staging
  const failed = ask.error ?? skip.error
  return (
    <section className="panel" id="skip-dates">
      <div className="panel-head label">
        <h2>Skip dates</h2>
      </div>
      <form className="panel-body stack gap-12" onSubmit={submit}>
        <p className="muted">Calls off every session on those dates.</p>
        <div className="row">
          <div className="field" style={{ flex: '0 1 180px' }}>
            <label htmlFor="skip-from">First day</label>
            <input
              id="skip-from"
              type="date"
              min={isoDay(new Date())}
              value={from}
              {...needs.mark('skip-from')}
              onChange={e => set({ from: e.target.value })}
            />
            {needs.say('skip-from')}
          </div>
          <div className="field" style={{ flex: '0 1 180px' }}>
            <label htmlFor="skip-until">Last day</label>
            <input
              id="skip-until"
              type="date"
              min={from || isoDay(new Date())}
              value={until}
              {...needs.mark('skip-until')}
              onChange={e => set({ until: e.target.value })}
            />
            {needs.say('skip-until')}
          </div>
        </div>
        {failed ? <Failed>{failed.message}</Failed> : null}
        <div className="row">
          <SubmitButton sending={ask.isPending || skip.isPending}>Skip these dates</SubmitButton>
          <SendButton sending={ask.isPending || skip.isPending} onClick={() => onDone()}>
            Cancel
          </SendButton>
          <span role="status">{said}</span>
        </div>
      </form>
      <Confirm
        open={asking !== null}
        heading={`Call off ${sessions(falling.length)}?`}
        message={`${called(falling)} ${falling.length === 1 ? 'comes' : 'come'} off everyone’s calendar${
          told
            ? ', and Kith.town says so in the campaign’s Discord channel for each one already planned'
            : ''
        }. You can put any of them back on.`}
        confirmLabel={`Call off ${sessions(falling.length)}`}
        cancelLabel="Cancel"
        onStConfirm={() => {
          const sent = asking
          setAsking(null)
          if (!sent) return
          skip.mutate(sent.range, {
            onSuccess: ({ off }) => {
              onDone(
                off.length === 1
                  ? 'One session is called off.'
                  : `${off.length} sessions are called off.`
              )
            }
          })
        }}
        onStCancel={() => setAsking(null)}
      />
    </section>
  )
}
