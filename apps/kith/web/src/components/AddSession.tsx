import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type CampaignPlan } from '../api.ts'
import { onDay, time } from '../format.ts'
import { hoursMissing, useMissing } from '../missing.tsx'
import { HoursFields, NO_HOURS, spanOf, type Hours } from './HoursFields.tsx'
import { OverlapAsk, overlapping } from './Overlap.tsx'
import { usePlaceFields, type PlaceSaid } from './PlaceFields.tsx'
import { SubmitButton } from './SubmitButton.tsx'
import { Failed } from './Notice.tsx'

/** One session added by hand. Mirrors `POST /campaigns/{id}/sessions` in src/api/v1/campaign-routes.ts. */
interface NewSession extends PlaceSaid {
  startsAt: number
  durationMinutes?: number
  title?: string
}

function useAddSession(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (session: NewSession) =>
      api<{ id: string }>(`/api/v1/campaigns/${encodeURIComponent(id)}/sessions`, {
        method: 'POST',
        body: session
      }),
    onSuccess: () => {
      for (const queryKey of [
        ['campaign-plan', id],
        ['listing', 'campaign', id],
        ['table', 'campaign', id],
        ['my-tables'],
        ['agenda'],
        ['games'],
        ['inbox'],
        ['home'],
        ['homes']
      ])
        void client.invalidateQueries({ queryKey })
    }
  })
}

interface Draft {
  title: string
  hours: Hours
}
const EMPTY: Draft = { title: '', hours: NO_HOURS }

/**
 * Add one session by hand: a Session 0, a special, or the next evening of a
 * table with no regular slot. Beside a slot it needs a name, since the slot
 * numbers its own; without one, an unnamed session is the next number.
 */
export function AddSession({ plan }: { plan: CampaignPlan }) {
  const add = useAddSession(plan.id)
  const where = usePlaceFields({ plan, id: 'as' })
  const [asking, setAsking] = useState<ReturnType<typeof overlapping>>(null)
  const [draft, setDraft] = useState(EMPTY)
  const [said, setSaid] = useState<string | null>(null)
  // Kith.town numbers the sessions of a slot, and none before the campaign starts.
  const named = plan.cadence.stated || plan.state === 'FORMING'
  const needs = useMissing({
    'as-title': named && !draft.title.trim() && 'Give it a name.',
    ...hoursMissing('as', draft.hours),
    ...where.missing
  })
  if (plan.state === 'CONCLUDED') return null
  const set = (change: Partial<Draft>) => {
    setSaid(null)
    setDraft(d => ({ ...d, ...change }))
  }
  const span = spanOf(draft.hours)
  const send = () => {
    if (!span) return
    const { startsAt, endsAt } = span
    add.mutate(
      {
        startsAt,
        durationMinutes: Math.round((endsAt - startsAt) / 60),
        ...(draft.title.trim() ? { title: draft.title.trim() } : {}),
        ...where.place
      },
      {
        onSuccess: () => {
          setDraft(EMPTY)
          where.reset()
          setSaid(`Added for ${onDay(startsAt)}, ${time(startsAt)} to ${time(endsAt)}.`)
        }
      }
    )
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!needs.ready()) return
    const other = span && overlapping(plan, span)
    if (other) setAsking(other)
    else send()
  }
  return (
    <section className="panel" id="add-session">
      <div className="panel-head label">
        <h2>Add a session</h2>
        <span role="status">{said ?? ''}</span>
      </div>
      {plan.state === 'RUNNING' || plan.state === 'FORMING' ? (
        <form className="panel-body stack" style={{ gap: 12 }} onSubmit={submit}>
          <p className="muted">
            {plan.state === 'FORMING'
              ? 'A Session 0, before the campaign starts. Everybody signed up is asked to it.'
              : plan.cadence.stated
                ? 'A Session 0, a special or an extra evening. To replace a regular session, call it off first.'
                : 'A Session 0, or whenever you next play. Leave the name empty to number it.'}
          </p>
          <div className="row">
            <div className="field" style={{ flex: '1 1 200px' }}>
              <label htmlFor="as-title">{named ? 'Name' : 'Name (empty: the next number)'}</label>
              <input
                id="as-title"
                value={draft.title}
                maxLength={60}
                placeholder="Session 0"
                {...needs.mark('as-title')}
                onChange={e => set({ title: e.target.value })}
              />
              {needs.say('as-title')}
            </div>
            <HoursFields
              id="as"
              value={draft.hours}
              usualMinutes={plan.usualMinutes}
              needs={needs}
              onChange={hours => set({ hours })}
            />
            {where.fields(needs)}
          </div>
          {add.error ? <Failed>{add.error.message}</Failed> : null}
          <div className="row">
            <SubmitButton sending={add.isPending}>Add session</SubmitButton>
          </div>
          <OverlapAsk
            plan={plan}
            other={asking}
            question="Add this as well?"
            yes="Add session"
            onYes={() => {
              setAsking(null)
              send()
            }}
            onNo={() => setAsking(null)}
          />
        </form>
      ) : (
        <p className="panel-body muted">Bring the campaign back to add a session.</p>
      )}
    </section>
  )
}
