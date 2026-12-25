import { useIsMutating } from '@tanstack/react-query'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Confirm } from '@kithtown/ui/react/confirm'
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
import { useServerParts } from '../places.ts'
import { HoursFields, lengthOf, regularHours, spanOf } from '../components/HoursFields.tsx'
import { dayChange, NewDay, regularLine, type DayChange } from '../components/NewDay.tsx'
import { Conclude } from '../components/Lifecycle.tsx'
import { CampaignConductForm } from '../components/ConductForm.tsx'
import { MoveCircle } from '../components/MoveCircle.tsx'
import { Embed } from '../components/Embed.tsx'
import { PageWords } from '../components/PageWords.tsx'
import { Feed, RemindersForm } from '../components/Reminders.tsx'
import { useCampaign } from '../campaign.ts'
import { MakeOn } from '../components/MakeOn.tsx'
import { OnDiscord } from '../components/OnDiscord.tsx'
import { StillHere } from '../components/StillHere.tsx'
import { SaveRow } from '../components/SaveRow.tsx'
import { ZoneSelect } from '../components/ZoneSelect.tsx'
import { useDraftKey, useKeptEdit } from '../kept-edit.ts'
import { shownZone, zoneName } from '../zone.ts'
import { useJustNow } from '../said.ts'
import { hoursMissing, useMissing } from '../missing.tsx'
import { SendButton } from '../components/SendButton.tsx'
import { Failed, Unloaded } from '../components/Notice.tsx'

/**
 * A campaign's Settings tab, its GM's: how it runs and who can see it, what its page says, its
 * reminders, the game site it is on too, and last its break or its end. Its Discord channels, role
 * and test flag are only for whoever runs its circle. Each part is listed in the side (`SettingsSide`).
 */
export function SettingsTab() {
  const { slug: id } = useCampaign()
  const plan = useCampaignPlan(id)
  // Its channels and games are its circle's: what was left unsaved stays with the circle it was of.
  const kept = useDraftKey('settings', id, plan.data?.circleId ?? '')
  return (
    <>
      <Unloaded what="This campaign" query={plan} />
      {plan.data ? (
        <>
          {/* Keyed by the table and its circle, so moving to another of either starts its form afresh. */}
          <SettingsForm key={kept} kept={kept} plan={plan.data} />
          <div id="page" className="tab-part">
            <PageWords id={id} />
            <CampaignConductForm key={`conduct-${id}`} id={id} />
            <Embed id={id} />
          </div>
          <div id="reminders" className="tab-part">
            <RemindersForm key={id} plan={plan.data} />
            <Feed plan={plan.data} />
          </div>
          <div id="game-site" className="tab-part">
            <MakeOn key={`${id}:on`} plan={plan.data} />
            {plan.data.runsCircle ? <MoveCircle plan={plan.data} /> : null}
          </div>
          <Conclude plan={plan.data} />
        </>
      ) : null}
    </>
  )
}

/** The form's fields as text, so an empty box can mean "not set". */
interface Draft {
  name: string
  kind: CampaignPlan['kind']
  gameId: string
  day: string
  starts: string
  ends: string
  /** The zone the three above are picked in (`Hours`). */
  zone?: string
  intervalWeeks: string
  timezone: string
  quorum: string
  capacity: string
  maxSessions: string
  firstSessionNumber: string
  locationType: CampaignPlan['locationType']
  usualPlace: string
  discordChannelId: string
  discordRoleId: string
  discordVoiceChannelId: string
  staging: boolean
}

/** What each field is called where its change is named, beside Save. */
const LABELS: Partial<Record<keyof Draft, string>> = {
  name: 'Name',
  kind: 'Kind',
  gameId: 'Game system',
  intervalWeeks: 'How often it repeats',
  day: 'First session',
  starts: 'Start time',
  ends: 'End time',
  timezone: 'Time zone',
  locationType: 'Where it plays',
  usualPlace: 'Usual place',
  capacity: 'Seats',
  quorum: 'Needed to play',
  maxSessions: 'Sessions planned',
  firstSessionNumber: 'First session number',
  discordChannelId: 'Channel',
  discordRoleId: 'Role',
  discordVoiceChannelId: 'Voice channel',
  staging: 'Test campaign'
}

/** Said under its field, and read out with it. */
const HINTS: Partial<Record<keyof Draft | 'visibility', string>> = {
  visibility: 'Your invite link works either way.',
  kind: 'Only one Kith.town schedules has an invite link.',
  timezone: 'Reminders go out on its clock.',
  usualPlace: 'Players see it on their calendar. Strangers never do.',
  capacity: 'Empty means no limit.',
  quorum: 'Empty means everybody.',
  maxSessions: 'Empty means open-ended.',
  firstSessionNumber: 'The ones after it count up from there.'
}
const hinted = (key: keyof typeof HINTS) =>
  HINTS[key] ? { 'aria-describedby': `cs-${key}-hint` } : {}

const WEEKS = [1, 2, 3, 4, 6, 8]
const everyWeeks = (weeks: number) => (weeks === 1 ? 'Every week' : `Every ${weeks} weeks`)

const HOURS = ['day', 'starts', 'ends', 'zone'] as const

const num = (n: number | null) => (n === null ? '' : String(n))

const draftOf = (p: CampaignPlan): Draft => ({
  name: p.name,
  kind: p.kind,
  gameId: p.gameId ?? '',
  ...regularHours(p),
  intervalWeeks: num(p.cadence.intervalWeeks),
  timezone: p.timezone ?? '',
  quorum: num(p.quorum),
  capacity: num(p.capacity),
  maxSessions: num(p.maxSessions),
  firstSessionNumber: String(p.firstSessionNumber),
  locationType: p.locationType,
  usualPlace: p.usualPlace ?? '',
  discordChannelId: p.discordChannelId ?? '',
  discordRoleId: p.discordRoleId ?? '',
  discordVoiceChannelId: p.discordVoiceChannelId ?? '',
  staging: p.staging
})

const orNull = (text: string) => (text.trim() === '' ? null : Number(text))
const idOrNull = (text: string) => (text.trim() === '' ? null : text.trim())

/** The changed fields, as the API takes them. The cadence goes as a pair, since it is both halves or neither. */
function editOf(draft: Draft, base: Draft, usualMinutes: number): CampaignEdit {
  const edit: CampaignEdit = {}
  const changed = (key: keyof Draft) => draft[key] !== base[key]
  if (changed('name')) edit.name = draft.name.trim()
  if (changed('kind')) edit.kind = draft.kind
  if (changed('gameId')) edit.gameId = idOrNull(draft.gameId)
  const repeats = draft.intervalWeeks !== ''
  if (
    (repeats && (changed('day') || changed('starts') || changed('ends'))) ||
    changed('intervalWeeks')
  ) {
    // One that doesn't repeat has no regular hours: what was picked for them goes with it.
    const span = repeats ? spanOf(draft) : null
    edit.recurrenceAnchor = span?.startsAt ?? null
    edit.intervalWeeks = orNull(draft.intervalWeeks)
    // Its own length from now on, but only once somebody picks one: until then it follows its game's.
    // With another game picked in the same go, hours somebody set are kept as they read.
    const picked = changed('gameId') && (changed('starts') || changed('ends'))
    const was = base.starts && base.ends ? lengthOf(base) : usualMinutes
    if (span && (picked || lengthOf(draft) !== was)) edit.durationMinutes = lengthOf(draft)
  }
  if (changed('timezone')) edit.timezone = idOrNull(draft.timezone)
  if (changed('quorum')) edit.quorum = orNull(draft.quorum)
  if (changed('capacity')) edit.capacity = orNull(draft.capacity)
  if (changed('maxSessions')) edit.maxSessions = orNull(draft.maxSessions)
  if (changed('firstSessionNumber'))
    edit.firstSessionNumber = Number(draft.firstSessionNumber || '0')
  if (changed('locationType')) edit.locationType = draft.locationType
  if (changed('usualPlace')) edit.usualPlace = idOrNull(draft.usualPlace)
  if (changed('discordChannelId')) edit.discordChannelId = idOrNull(draft.discordChannelId)
  if (changed('discordRoleId')) edit.discordRoleId = idOrNull(draft.discordRoleId)
  if (changed('discordVoiceChannelId'))
    edit.discordVoiceChannelId = idOrNull(draft.discordVoiceChannelId)
  if (changed('staging')) edit.staging = draft.staging
  return edit
}

function SettingsForm({ kept, plan }: { kept: string; plan: CampaignPlan }) {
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
  const needs = useMissing({
    'cs-name': !draft.name.trim() && 'Give it a name.',
    ...(Number(draft.intervalWeeks) >= 1 ? hoursMissing('cs', draft) : {})
  })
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
      {...needs.mark(`cs-${key}`, hinted(key)['aria-describedby'])}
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
      {...hinted(key)}
    />
  )
  // The hours are picked in the reader's zone, which goes without saying only where it is the campaign's too.
  const zone = draft.zone ?? shownZone()
  const oneClock = zone === shownZone() && zone === (draft.timezone || plan.circleTimezone)

  return (
    <form className="stack settings-form" onSubmit={save}>
      <StillHere left={form.left} busy={busy || checking} />
      <section className="panel" id="campaign">
        <div className="panel-head label">
          <h2>Campaign</h2>
        </div>
        <div className="panel-body form-grid">
          {field('name', 'Name', text('name', { maxLength: 100 }), true)}
          {field(
            'gameId',
            'Game system',
            <select
              id="cs-gameId"
              value={draft.gameId}
              onChange={e => set('gameId', e.target.value)}
            >
              <option value="">None</option>
              {plan.games.map(g => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          )}
          {listing
            ? field(
                'visibility',
                'Who can see it',
                <select
                  id="cs-visibility"
                  value={seenBy ?? listing.visibility}
                  {...hinted('visibility')}
                  onChange={e => {
                    setSaved(false)
                    setSeenBy(e.target.value as Visibility)
                  }}
                >
                  <option value="public">Anyone, listed with other campaigns</option>
                  <option value="members">Only the party</option>
                  {/* It would hide the page from a GM who doesn't run the circle, so it isn't theirs to pick. */}
                  {plan.runsCircle || listing.visibility === 'organisers' ? (
                    <option value="organisers">Only whoever runs the circle</option>
                  ) : null}
                </select>,
                true
              )
            : null}
          {field(
            'kind',
            'Kind',
            <select
              id="cs-kind"
              value={draft.kind}
              {...hinted('kind')}
              onChange={e => set('kind', e.target.value as Draft['kind'])}
            >
              <option value="run">Kith.town schedules it</option>
              <option value="play">One people play in</option>
              <option value="tracked">Tracked only</option>
            </select>
          )}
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
          {field(
            'timezone',
            'Time zone',
            <ZoneSelect
              id="cs-timezone"
              value={draft.timezone}
              blank={`Same as the circle: ${zoneName(plan.circleTimezone)}`}
              describedBy="cs-timezone-hint"
              onChange={zone => set('timezone', zone)}
            />
          )}
          {connected || draft.locationType === 'voice'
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
          {draft.locationType === 'external'
            ? field(
                'usualPlace',
                'Usual place',
                text('usualPlace', { maxLength: 100, placeholder: 'An address, or a link' }),
                true
              )
            : null}
          <div className="whole">
            {regular ? (
              <p className="regular-line">
                {regularLine(regular.startsAt, regular.endsAt, weeks, draft.zone)}
              </p>
            ) : null}
            <p className="hint">
              {weeks >= 1
                ? 'Kith.town adds these sessions for you. A new end time changes the ones still to come too, and with a new day or start you’re asked whether they move. '
                : 'Pick how often it repeats and Kith.town adds its sessions for you. '}
              You can add a single session on Sessions.
            </p>
          </div>
        </div>
      </section>
      <section className="panel" id="seats">
        <div className="panel-head label">
          <h2>Seats</h2>
        </div>
        <div className="panel-body form-grid">
          {field('capacity', 'Seats', count('capacity'))}
          {field('quorum', 'Needed to play', count('quorum'))}
          {field('maxSessions', 'Sessions planned', count('maxSessions', 1))}
          {field('firstSessionNumber', 'First session number', count('firstSessionNumber'))}
        </div>
      </section>
      <section className="panel" id="discord">
        <div className="panel-head label">
          <h2>Discord</h2>
          <span className="head-note">Optional</span>
        </div>
        <div className="panel-body form-grid">
          {plan.runsCircle ? (
            <>
              <OnDiscord
                circleId={plan.circleId}
                connected={connected}
                none={circles.data !== undefined && !connected}
                channel={draft.discordChannelId}
                role={draft.discordRoleId}
                voice={draft.discordVoiceChannelId}
                onChannel={v => set('discordChannelId', v)}
                onRole={setRole}
                onVoice={v => set('discordVoiceChannelId', v)}
              />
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
                  It posts only to its circle’s test channel. This can change until it has sessions
                  or polls.
                </p>
              </div>
            </>
          ) : (
            <p className="muted whole">
              If its circle uses Discord, whoever runs the circle picks its channel and role.
            </p>
          )}
        </div>
      </section>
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
