import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type CampaignPlan } from '../api.ts'
import { useSessionPlaces } from '../places.ts'
import { onDay, time } from '../format.ts'
import { HoursFields, NO_HOURS, spanOf, type Hours } from './HoursFields.tsx'
import { SubmitButton } from './SubmitButton.tsx'

/** One session added by hand. Mirrors `POST /campaigns/{id}/sessions` in src/api/v1/campaign-routes.ts. */
interface NewSession {
  startsAt: number
  durationMinutes?: number
  title?: string
  location?: string
  voiceChannelId?: string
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

/** `where` is a voice channel's id, `ELSEWHERE`, or null while nobody has picked: then it is the campaign's own. */
interface Draft {
  title: string
  hours: Hours
  where: string | null
  location: string
}
const EMPTY: Draft = { title: '', hours: NO_HOURS, where: null, location: '' }
const ELSEWHERE = 'elsewhere'

/**
 * Add one session by hand: a Session 0, a special, or the next evening of a
 * table with no regular slot. Beside a slot it needs a name, since the slot
 * numbers its own; without one, an unnamed session is the next number.
 */
export function AddSession({ plan }: { plan: CampaignPlan }) {
  const add = useAddSession(plan.id)
  const places = useSessionPlaces(plan.id)
  const [draft, setDraft] = useState(EMPTY)
  const [said, setSaid] = useState<string | null>(null)
  if (plan.state === 'CONCLUDED') return null
  // Kith.town numbers the sessions of a slot, and none before the campaign starts.
  const named = plan.cadence.stated || plan.state === 'FORMING'
  const set = (change: Partial<Draft>) => {
    setSaid(null)
    setDraft(d => ({ ...d, ...change }))
  }
  const span = spanOf(draft.hours)
  // A voice campaign plays in its own channel unless somebody says otherwise.
  const usual = plan.locationType === 'voice' ? plan.discordVoiceChannelId : null
  const offered = places.data?.channels ?? []
  // Its own may be one no session is offered, such as a stage: it is still the usual place.
  const channels =
    usual !== null && offered.length > 0 && !offered.some(c => c.id === usual)
      ? [{ id: usual, name: 'Its usual channel' }, ...offered]
      : offered
  const where = draft.where ?? usual ?? places.data?.suggested ?? ELSEWHERE
  const placed = channels.some(c => c.id === where)
  // Until its channels are read, or when they can't be, a voice campaign has nothing to choose.
  const asksWhere = channels.length > 0 || usual === null
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!span) return
    const { startsAt, endsAt } = span
    add.mutate(
      {
        startsAt,
        durationMinutes: Math.round((endsAt - startsAt) / 60),
        ...(draft.title.trim() ? { title: draft.title.trim() } : {}),
        ...(placed
          ? where === usual
            ? {}
            : { voiceChannelId: where }
          : asksWhere && draft.location.trim()
            ? { location: draft.location.trim() }
            : {})
      },
      {
        onSuccess: () => {
          setDraft(EMPTY)
          setSaid(`Added for ${onDay(startsAt)}, ${time(startsAt)} to ${time(endsAt)}.`)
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
                onChange={e => set({ title: e.target.value })}
              />
            </div>
            <HoursFields
              id="as"
              value={draft.hours}
              usualMinutes={plan.usualMinutes}
              onChange={hours => set({ hours })}
            />
            {channels.length ? (
              <div className="field" style={{ flex: '1 1 200px' }}>
                <label htmlFor="as-where">Where</label>
                <select
                  id="as-where"
                  value={placed ? where : ELSEWHERE}
                  onChange={e => set({ where: e.target.value })}
                >
                  {channels.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                  <option value={ELSEWHERE}>Somewhere else</option>
                </select>
              </div>
            ) : null}
            {asksWhere && !placed ? (
              <div className="field" style={{ flex: '1 1 200px' }}>
                <label htmlFor="as-location">
                  {channels.length === 0
                    ? 'Where (optional)'
                    : usual === null
                      ? 'The place (optional)'
                      : 'The place'}
                </label>
                <input
                  id="as-location"
                  value={draft.location}
                  maxLength={100}
                  required={usual !== null}
                  // Typed before the channels were read, it is still somewhere else.
                  onChange={e => set({ location: e.target.value, where: ELSEWHERE })}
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
            <SubmitButton disabled={add.isPending || !span}>Add it</SubmitButton>
          </div>
        </form>
      ) : (
        <p className="panel-body muted">Bring the campaign back to add a session.</p>
      )}
    </section>
  )
}
