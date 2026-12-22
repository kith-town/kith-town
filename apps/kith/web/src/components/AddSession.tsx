import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type CampaignPlan } from '../api.ts'
import { onDay, time } from '../format.ts'
import { SubmitButton } from './SubmitButton.tsx'

/** One session added by hand. Mirrors `POST /campaigns/{id}/sessions` in src/api/v1/campaign-routes.ts. */
interface NewSession {
  startsAt: number
  durationMinutes?: number
  title?: string
  location?: string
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

const EMPTY = { title: '', when: '', hours: '', location: '' }

/**
 * Add one session by hand: a Session 0, a special, or the next evening of a
 * table with no regular slot. Beside a slot it needs a name, since the slot
 * numbers its own; without one, an unnamed session is the next number.
 */
export function AddSession({ plan }: { plan: CampaignPlan }) {
  const add = useAddSession(plan.id)
  const [draft, setDraft] = useState(EMPTY)
  const [said, setSaid] = useState<string | null>(null)
  if (plan.state === 'CONCLUDED') return null
  // Kith.town numbers the sessions of a slot, and none before the campaign starts.
  const named = plan.cadence.stated || plan.state === 'FORMING'
  const set = (key: keyof typeof EMPTY, value: string) => {
    setSaid(null)
    setDraft(d => ({ ...d, [key]: value }))
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const startsAt = Math.floor(new Date(draft.when).getTime() / 1000)
    add.mutate(
      {
        startsAt,
        ...(draft.title.trim() ? { title: draft.title.trim() } : {}),
        ...(draft.hours ? { durationMinutes: Math.round(Number(draft.hours) * 60) } : {}),
        ...(draft.location.trim() ? { location: draft.location.trim() } : {})
      },
      {
        onSuccess: () => {
          setDraft(EMPTY)
          setSaid(`Added for ${onDay(startsAt)}, ${time(startsAt)}.`)
        }
      }
    )
  }
  return (
    <section className="panel">
      <div className="panel-head label">
        <span>Add a session</span>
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
                required={named}
                onChange={e => set('title', e.target.value)}
              />
            </div>
            <div className="field" style={{ flex: '0 1 230px' }}>
              <label htmlFor="as-when">When, in your time</label>
              <input
                id="as-when"
                type="datetime-local"
                value={draft.when}
                required
                onChange={e => set('when', e.target.value)}
              />
            </div>
            <div className="field" style={{ flex: '0 1 170px' }}>
              <label htmlFor="as-hours">Hours (empty: the usual)</label>
              <input
                id="as-hours"
                type="number"
                inputMode="decimal"
                min={0.5}
                max={24}
                step={0.5}
                value={draft.hours}
                onChange={e => set('hours', e.target.value)}
              />
            </div>
            {plan.locationType === 'external' ? (
              <div className="field" style={{ flex: '1 1 200px' }}>
                <label htmlFor="as-location">Where (optional)</label>
                <input
                  id="as-location"
                  value={draft.location}
                  maxLength={100}
                  onChange={e => set('location', e.target.value)}
                />
              </div>
            ) : null}
          </div>
          {add.error ? (
            <p className="notice error" role="alert">
              {add.error.message}
            </p>
          ) : null}
          <div className="row">
            <SubmitButton disabled={add.isPending || !draft.when}>Add it</SubmitButton>
          </div>
        </form>
      ) : (
        <p className="panel-body muted">Bring the campaign back to add a session.</p>
      )}
    </section>
  )
}
