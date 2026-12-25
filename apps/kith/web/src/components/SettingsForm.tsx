import { useIsMutating } from '@tanstack/react-query'
import { useState, type FormEvent, type ReactNode } from 'react'
import {
  useCampaignEdit,
  useCampaignPlan,
  useCircles,
  useListing,
  useListingEdit,
  type CampaignEdit,
  type CampaignPlan,
  type Visibility
} from '../api.ts'
import { useKeptEdit } from '../kept-edit.ts'
import { hoursMissing, useMissing } from '../missing.tsx'
import { useServerParts } from '../places.ts'
import { useJustNow } from '../said.ts'
import {
  draftOf,
  editOf,
  everyWeeks,
  HINTS,
  HOURS,
  LABELS,
  WEEKS,
  type Draft
} from '../settings-draft.ts'
import { shownZone, zoneName } from '../zone.ts'
import { GameSystem } from './GameSystem.tsx'
import { HoursFields, spanOf } from './HoursFields.tsx'
import { dayChange, NewDay, regularLine, type DayChange } from './NewDay.tsx'
import { OnDiscord } from './OnDiscord.tsx'
import { SaveRow } from './SaveRow.tsx'
import { ServerSelect } from './ServerPick.tsx'
import { StillHere } from './StillHere.tsx'
import { ZoneSelect } from './ZoneSelect.tsx'

/**
 * What a campaign's Settings keep of how it runs, a part at a time: the first page's, its place on
 * Discord, or what few campaigns set (`more`). Each is a form of its own, with its own Save.
 */
export function SettingsForm({
  kept,
  plan,
  part
}: {
  kept: string
  plan: CampaignPlan
  part: 'main' | 'discord' | 'more'
}) {
  const edit = useCampaignEdit(plan.id)
  const latest = useCampaignPlan(plan.id)
  const listing = useListing('campaign', plan.id).data?.listing
  const show = useListingEdit({ kind: 'campaign', id: plan.id })
  // Its circle's Discord server, if it has one. A campaign needs none.
  // Not known yet is neither; a list that won't load must not hide what is picked.
  const circles = useCircles()
  const connected = circles.data
    ? circles.data.some(c => c.id === plan.circleId && c.connected)
    : circles.isError
  const server = useServerParts(plan.runsCircle && connected ? plan.circleId : undefined)
  // Saved from this form or from one left since: nothing is undone or saved over meanwhile.
  const busy =
    useIsMutating({ mutationKey: ['campaign-edit', plan.id] }) + (show.isPending ? 1 : 0) > 0
  const form = useKeptEdit<Draft>(kept, draftOf(plan), HOURS)
  const { draft, setDraft, base } = form
  // Never kept for the next visit: who can see it changes only by the Save it was picked with.
  const [seenBy, setSeenBy] = useState<Visibility | null>(null)
  const seen = seenBy !== null && seenBy !== listing?.visibility
  const [saved, setSaved] = useJustNow()
  const [asking, setAsking] = useState<DayChange | null>(null)
  /** Its sessions are being looked at before a new day is saved, and why they couldn't be. */
  const [checking, setChecking] = useState(false)
  const [unread, setUnread] = useState<string | null>(null)
  const patch = editOf(draft, base, plan.usualMinutes)
  const dirty = Object.keys(patch).length > 0
  const changed = [
    ...(dirty
      ? (Object.keys(LABELS) as (keyof Draft)[])
          .filter(key => draft[key] !== base[key])
          .map(key => LABELS[key] ?? '')
      : []),
    ...(seen ? ['Who can see it'] : [])
  ]
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setSaved(false)
    setDraft(d => ({ ...d, [key]: value }))
  }

  const send = (more: CampaignEdit = {}) => {
    if (seen && seenBy) show.mutate({ visibility: seenBy }, { onSuccess: () => setSaved(true) })
    if (!dirty) return
    form.sent(
      edit
        .mutateAsync(
          { ...patch, ...more },
          {
            onSuccess: () => {
              setAsking(null)
              setSaved(true)
            },
            // Its sessions may have changed under it: what is asked goes by how they are now.
            onError: async () => {
              const { data } = await latest.refetch()
              if (data) setAsking(open => open && dayChange(data, patch))
            }
          }
        )
        .then(draftOf)
    )
  }
  const voice = draft.locationType === 'voice'
  const needs = useMissing(
    part === 'main'
      ? {
          'cs-name': !draft.name.trim() && 'Give it a name.',
          ...(Number(draft.intervalWeeks) >= 1 ? hoursMissing('cs', draft) : {}),
          'cs-discordVoiceChannelId':
            // Asked of whoever just chose one, never of somebody saving something else.
            voice &&
            !draft.discordVoiceChannelId &&
            (base.locationType !== 'voice' || base.discordVoiceChannelId !== '') &&
            'Pick a voice channel.'
        }
      : {}
  )
  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (!needs.ready()) return
    edit.reset()
    show.reset()
    setUnread(null)
    const now = dayChange(plan, patch)
    // Nothing to ask about when this page was opened: some may have been made since.
    setChecking(true)
    const again = now || !patch.recurrenceAnchor ? undefined : await latest.refetch()
    setChecking(false)
    if (again?.error) return setUnread(again.error.message)
    const change = now ?? (again?.data ? dayChange(again.data, patch) : null)
    if (change) setAsking(change)
    else send()
  }
  const weeks = Number(draft.intervalWeeks)
  const regular = weeks >= 1 ? spanOf(draft) : null

  /** The voice channel that goes with its role, until it has one of its own. */
  const roleVoice = (roleId: string) =>
    server.data?.roles.find(r => r.id === roleId)?.voiceChannelId ?? ''
  const setRole = (discordRoleId: string) => {
    setSaved(false)
    setDraft(d => {
      const now = { ...d, discordRoleId }
      // A test's events go only where somebody points them, never to a role's real channel.
      const voice = d.staging ? '' : roleVoice(discordRoleId)
      // A channel somebody picked stays; one that only came with the old role goes with it.
      if (d.discordVoiceChannelId && d.discordVoiceChannelId !== roleVoice(d.discordRoleId))
        return now
      if (!voice)
        return d.discordVoiceChannelId
          ? { ...now, discordVoiceChannelId: '', locationType: 'external' }
          : now
      return { ...now, discordVoiceChannelId: voice, locationType: 'voice' }
    })
  }
  const setPlace = (locationType: Draft['locationType']) => {
    setSaved(false)
    setDraft(d => ({
      ...d,
      locationType,
      ...(locationType === 'voice'
        ? {
            discordVoiceChannelId:
              d.discordVoiceChannelId || (d.staging ? '' : roleVoice(d.discordRoleId))
          }
        : {})
    }))
  }

  const setStaging = (staging: boolean) => {
    setSaved(false)
    setDraft(d =>
      staging && d.discordVoiceChannelId && d.discordVoiceChannelId === roleVoice(d.discordRoleId)
        ? { ...d, staging, discordVoiceChannelId: '', locationType: 'external' }
        : { ...d, staging }
    )
  }

  const field = (
    key: keyof Draft | 'visibility',
    label: string,
    input: ReactNode,
    wide = false
  ) => (
    <div className={wide ? 'field wide' : 'field'}>
      <label htmlFor={`cs-${key}`}>{label}</label>
      {input}
      {needs.say(`cs-${key}`)}
      {HINTS[key] ? (
        <p className="hint" id={`cs-${key}-hint`}>
          {HINTS[key]}
        </p>
      ) : null}
    </div>
  )
  const text = (key: 'name' | 'usualPlace', extra: Record<string, unknown> = {}) => (
    <input
      id={`cs-${key}`}
      value={draft[key]}
      onChange={e => set(key, e.target.value)}
      {...needs.mark(`cs-${key}`, HINTS[key] && `cs-${key}-hint`)}
      {...extra}
    />
  )
  const count = (key: 'quorum' | 'capacity' | 'maxSessions' | 'firstSessionNumber', min = 0) => (
    <input
      id={`cs-${key}`}
      type="number"
      inputMode="numeric"
      min={min}
      value={draft[key]}
      onChange={e => set(key, e.target.value)}
      aria-describedby={HINTS[key] && `cs-${key}-hint`}
    />
  )
  // The hours are picked in the reader's zone, which goes without saying only where it is the campaign's too.
  const zone = draft.zone ?? shownZone()
  const oneClock = zone === shownZone() && zone === (draft.timezone || plan.circleTimezone)

  return (
    <form className="stack settings-form" onSubmit={save}>
      <StillHere left={form.left} busy={busy || checking} />
      {part === 'main' ? (
        <>
          <section className="panel" id="campaign">
            <div className="panel-head label">
              <h2>Campaign</h2>
            </div>
            <div className="panel-body form-grid">
              {field('name', 'Name', text('name', { maxLength: 100 }), true)}
              {field(
                'system',
                'Game system',
                <GameSystem
                  id="cs-system"
                  value={draft.system}
                  onChange={system => set('system', system)}
                />
              )}
              {listing
                ? field(
                    'visibility',
                    'Who can see it',
                    <select
                      id="cs-visibility"
                      value={seenBy ?? listing.visibility}
                      aria-describedby="cs-visibility-hint"
                      onChange={e => {
                        setSaved(false)
                        setSeenBy(e.target.value as Visibility)
                      }}
                    >
                      <option value="public">Anyone, listed with other campaigns</option>
                      <option value="members">Only the party</option>
                      {/* A test, or made on a game site before its GM signed in here: never picked by hand. */}
                      {listing.visibility === 'organisers' ? (
                        <option value="organisers">Only you, for now</option>
                      ) : null}
                    </select>,
                    true
                  )
                : null}
            </div>
          </section>
          <section className="panel" id="when">
            <div className="panel-head label">
              <h2>When and where</h2>
            </div>
            <div className="panel-body form-grid">
              {field(
                'intervalWeeks',
                'Repeats',
                <select
                  id="cs-intervalWeeks"
                  value={draft.intervalWeeks}
                  onChange={e => set('intervalWeeks', e.target.value)}
                >
                  <option value="">Doesn’t repeat</option>
                  {[...new Set([...WEEKS, ...(weeks >= 1 ? [weeks] : [])])]
                    .sort((a, b) => a - b)
                    .map(n => (
                      <option key={n} value={String(n)}>
                        {everyWeeks(n)}
                      </option>
                    ))}
                </select>
              )}
              {weeks >= 1 ? (
                <HoursFields
                  id="cs"
                  dayLabel="First session"
                  {...(oneClock ? { startsLabel: 'Starts' } : {})}
                  value={draft}
                  usualMinutes={plan.usualMinutes}
                  needs={needs}
                  onChange={hours => {
                    setSaved(false)
                    setDraft(d => ({ ...d, ...hours }))
                  }}
                />
              ) : null}
              {(plan.runsCircle && connected) || voice || base.locationType === 'voice'
                ? field(
                    'locationType',
                    'Where it plays',
                    <select
                      id="cs-locationType"
                      value={draft.locationType}
                      onChange={e => setPlace(e.target.value as Draft['locationType'])}
                    >
                      <option value="external">Somewhere else</option>
                      <option value="voice">A voice channel</option>
                    </select>
                  )
                : null}
              {voice ? (
                plan.runsCircle ? (
                  field(
                    'discordVoiceChannelId',
                    'Voice channel',
                    <ServerSelect
                      circleId={plan.circleId}
                      id="cs-discordVoiceChannelId"
                      what="voice"
                      describedBy={needs.mark('cs-discordVoiceChannelId')['aria-describedby']}
                      value={draft.discordVoiceChannelId}
                      onChange={v => set('discordVoiceChannelId', v)}
                    />
                  )
                ) : (
                  <p className="muted whole">It plays in a voice channel on Discord.</p>
                )
              ) : (
                field(
                  'usualPlace',
                  'Usual place',
                  text('usualPlace', { maxLength: 100, placeholder: 'An address, or a link' }),
                  true
                )
              )}
              <div className="whole">
                {regular ? (
                  <p className="regular-line">
                    {regularLine(regular.startsAt, regular.endsAt, weeks, draft.zone)}
                  </p>
                ) : null}
                <p className="hint">
                  {weeks >= 1
                    ? 'Kith.town adds these sessions for you. If you change the day or start, it asks whether to move them. A new end time applies to all upcoming sessions. '
                    : 'Pick how often it repeats and Kith.town adds its sessions for you. '}
                  You can add a single session on Sessions.
                </p>
              </div>
            </div>
          </section>
        </>
      ) : null}
      {part === 'more' ? (
        <>
          <section className="panel" id="seats">
            <div className="panel-head label">
              <h2>Seats and sessions</h2>
            </div>
            <div className="panel-body form-grid">
              {field('capacity', 'Seats', count('capacity'))}
              {field('quorum', 'Needed to play', count('quorum'))}
              {field('maxSessions', 'Sessions planned', count('maxSessions', 1))}
              {field('firstSessionNumber', 'First session number', count('firstSessionNumber'))}
            </div>
          </section>
          <section className="panel" id="time-zone">
            <div className="panel-head label">
              <h2>Time zone</h2>
            </div>
            <div className="panel-body form-grid">
              {field(
                'timezone',
                'Its own time zone',
                <ZoneSelect
                  id="cs-timezone"
                  value={draft.timezone}
                  blank={`Default: ${zoneName(plan.circleTimezone)}`}
                  describedBy="cs-timezone-hint"
                  onChange={zone => set('timezone', zone)}
                />
              )}
            </div>
          </section>
        </>
      ) : null}
      {part === 'discord' ? (
        <section className="panel" id="discord">
          <div className="panel-head label">
            <h2>Discord</h2>
            <span className="head-note">Optional</span>
          </div>
          <div className="panel-body form-grid">
            {connected ? (
              <OnDiscord
                circleId={plan.circleId}
                channel={draft.discordChannelId}
                role={draft.discordRoleId}
                onChannel={v => set('discordChannelId', v)}
                onRole={setRole}
              />
            ) : null}
            <div className="whole">
              <label className="check">
                <input
                  type="checkbox"
                  checked={draft.staging}
                  aria-describedby="cs-staging-hint"
                  onChange={e => setStaging(e.target.checked)}
                />{' '}
                This is a test campaign
              </label>
              <p className="hint" id="cs-staging-hint">
                Only you see it, and it posts only to the test channel. This can change until it has
                sessions or polls.
              </p>
            </div>
          </div>
        </section>
      ) : null}
      <NewDay
        change={asking}
        busy={busy}
        refused={edit.error?.message ?? null}
        onPick={sessionsMade => send({ sessionsMade })}
        onClose={() => {
          // Being saved, it goes on: forgotten here, the form would never show that it was.
          if (!busy) edit.reset()
          setAsking(null)
        }}
      />
      <SaveRow
        changed={changed}
        saving={busy}
        saved={saved}
        disabled={checking}
        failed={unread ?? show.error?.message ?? (asking ? null : edit.error?.message)}
        onDiscard={() => {
          setDraft(base)
          setSeenBy(null)
          setUnread(null)
          edit.reset()
          show.reset()
        }}
      />
    </form>
  )
}
