import { useState, type ReactNode } from 'react'
import type { CampaignPlan } from '../api.ts'
import type { Missing, Needs } from '../missing.tsx'
import { useSessionPlaces } from '../places.ts'

/** Where a session meets, as the API takes it: neither for its campaign's usual place. */
export interface PlaceSaid {
  location?: string
  voiceChannelId?: string
}

const ELSEWHERE = 'elsewhere'

/** `where` is a voice channel's id or `ELSEWHERE`; null in either while nobody has touched it. */
interface Picked {
  where: string | null
  location: string | null
}
const UNTOUCHED: Picked = { where: null, location: null }

/**
 * Where a session meets: one of the voice channels its campaign may use, or
 * somewhere else in words. `now` is where one that is already on the calendar
 * meets, when that is a place of its own.
 */
export function usePlaceFields({
  plan,
  id,
  now
}: {
  plan: CampaignPlan
  /** Starts each field's id. */
  id: string
  now?: { voiceChannelId: string | null; location: string | null; own: boolean }
}): {
  place: PlaceSaid
  changed: boolean
  missing: Missing
  reset: () => void
  fields: (needs: Needs) => ReactNode
} {
  const places = useSessionPlaces(plan.id)
  const [picked, setPicked] = useState(UNTOUCHED)
  // A voice campaign plays in its own channel unless somebody says otherwise.
  const usual = plan.locationType === 'voice' ? plan.discordVoiceChannelId : null
  const offered = places.data?.channels ?? []
  // Either may be one no session is offered, such as a stage: it is still where this one is.
  const kept = [
    { id: usual, name: 'Usual channel' },
    { id: now?.voiceChannelId ?? null, name: now?.location ?? 'Where it is now' }
  ].filter(
    (c, i, all): c is { id: string; name: string } =>
      c.id !== null && !offered.some(o => o.id === c.id) && all.findIndex(o => o.id === c.id) === i
  )
  // With none offered there is nothing to pick, but for one with a place of its own: it can leave it.
  const channels =
    offered.length || now?.voiceChannelId || now?.own ? [...kept, ...offered] : offered
  const first = now
    ? (now.voiceChannelId ?? (now.own ? ELSEWHERE : usual))
    : (usual ?? (plan.usualPlace ? ELSEWHERE : places.data?.suggested))
  // Until its channels are read, or when they can't be, a voice campaign has nothing to choose.
  const asks = channels.length > 0 || usual === null
  const wordsNow = now?.own && !now.voiceChannelId ? (now.location ?? '') : ''
  const saying = ({ where: to, location }: Picked): PlaceSaid => {
    const where = to ?? first ?? ELSEWHERE
    if (channels.some(c => c.id === where)) return where === usual ? {} : { voiceChannelId: where }
    const words = (location ?? wordsNow).trim()
    return asks && words ? { location: words } : {}
  }
  const where = picked.where ?? first ?? ELSEWHERE
  const placed = channels.some(c => c.id === where)
  const place = saying(picked)
  const was = saying(UNTOUCHED)
  const hint =
    plan.locationType === 'external' && plan.usualPlace
      ? 'Leave it empty for the usual one.'
      : channels.length === 0 || usual === null
        ? 'You can leave it empty.'
        : null
  const hintId = `${id}-location-hint`
  return {
    place,
    changed: place.location !== was.location || place.voiceChannelId !== was.voiceChannelId,
    // A voice campaign has a usual channel, so somewhere else says where.
    missing: {
      [`${id}-location`]:
        asks &&
        !placed &&
        usual !== null &&
        !(picked.location ?? wordsNow).trim() &&
        'Say where it is.'
    },
    reset: () => setPicked(UNTOUCHED),
    fields: needs => (
      <>
        {channels.length ? (
          <div className="field" style={{ flex: '1 1 200px' }}>
            <label htmlFor={`${id}-where`}>Where</label>
            <select
              id={`${id}-where`}
              value={placed ? where : ELSEWHERE}
              onChange={e => setPicked(p => ({ ...p, where: e.target.value }))}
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
        {asks && !placed ? (
          <div className="field" style={{ flex: '1 1 200px' }}>
            <label htmlFor={`${id}-location`}>Place</label>
            <input
              id={`${id}-location`}
              value={picked.location ?? wordsNow}
              maxLength={100}
              {...needs.mark(`${id}-location`, hint ? hintId : undefined)}
              placeholder={usual === null ? (plan.usualPlace ?? undefined) : undefined}
              // Typed before the channels were read, it is still somewhere else.
              onChange={e => setPicked({ location: e.target.value, where: ELSEWHERE })}
            />
            {hint ? (
              <p className="hint" id={hintId}>
                {hint}
              </p>
            ) : null}
            {needs.say(`${id}-location`)}
          </div>
        ) : null}
      </>
    )
  }
}
