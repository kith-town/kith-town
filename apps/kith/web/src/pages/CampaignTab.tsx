import { useIsMutating } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useParams } from '@tanstack/react-router'
import { Confirm } from '@kithtown/ui/react/confirm'
import {
  useCampaignEdit,
  useCampaignMove,
  useCampaignPlan,
  useCircles,
  type CampaignEdit,
  type CampaignPlan
} from '../api.ts'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { useServerParts } from '../places.ts'
import { HoursFields, lengthOf, regularHours, spanOf } from '../components/HoursFields.tsx'
import { dayChange, NewDay, regularLine, type DayChange } from '../components/NewDay.tsx'
import { MakeOn } from '../components/MakeOn.tsx'
import { OnDiscord } from '../components/OnDiscord.tsx'
import { StillHere } from '../components/StillHere.tsx'
import { SubmitButton } from '../components/SubmitButton.tsx'
import { WhoCanSee } from '../components/WhoCanSee.tsx'
import { ZoneSelect } from '../components/ZoneSelect.tsx'
import { useDraftKey, useKeptEdit } from '../kept-edit.ts'
import { dayHeading, dayOf, time } from '../format.ts'
import { zoneName } from '../zone.ts'
import { useCirclesIRun } from './CirclePage.tsx'
import { SendButton } from '../components/SendButton.tsx'

/**
 * A table's Settings tab: how it runs. Its GMs and whoever runs its circle
 * may change it; its Discord channels, role and test flag only the latter.
 * Where it is in its life and what is coming up are on its Sessions tab.
 */
export function CampaignTab() {
  const { id } = useParams({ from: '/shell/dashboard/campaign/tables/$id/campaign' })
  const plan = useCampaignPlan(id)
  // Its channels and games are its circle's: what was left unsaved stays with the circle it was of.
  const kept = useDraftKey('settings', id, plan.data?.circleId ?? '')
  return (
    <>
      {plan.isError ? (
        <div className="notice error">
          <p>{plan.error.message}</p>
          <GetJarvis />
        </div>
      ) : null}
      {plan.data ? (
        <>
          {/* Keyed by the table and its circle, so moving to another of either starts its form afresh. */}
          <SettingsForm key={kept} kept={kept} plan={plan.data} />
          <WhoCanSee key={`seen-${id}`} plan={plan.data} />
          <MakeOn key={`${id}:on`} plan={plan.data} />
          {plan.data.runsCircle ? <MoveCircle plan={plan.data} /> : null}
        </>
      ) : null}
    </>
  )
}

/**
 * Move the table to another circle you run: one circle is one Discord server,
 * so a table made in the wrong one goes to the server its game is played on.
 * Out of a circle with a server, only while it is being set up (the API refuses once
 * anybody signs up or it has sessions or a poll); its
 * channels, role and game are the old circle's, so they are cleared.
 */
function MoveCircle({ plan }: { plan: CampaignPlan }) {
  const { circles } = useCirclesIRun()
  const others = circles.filter(c => c.id !== plan.circleId)
  const move = useCampaignMove(plan.id)
  const [to, setTo] = useState('')
  const [asking, setAsking] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  if (!others.length) return null
  const picked = others.find(c => c.id === to)
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>Its circle</h2>
        <span role="status">{said ?? ''}</span>
      </div>
      <div className="panel-body stack" style={{ gap: 8 }}>
        <p className="muted">
          Move the campaign to another circle you run. From a circle with a Discord server, only
          before anybody signs up and before it has sessions or a poll; from one without, at any
          time, players and all. Its game, and its Discord channel and role if it has them, are then
          picked in the new circle.
        </p>
        <div className="row">
          <select
            aria-label="Move it to"
            value={to}
            onChange={e => {
              setTo(e.target.value)
              setSaid(null)
            }}
          >
            <option value="">Pick a circle</option>
            {others.map(c => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <SendButton sending={move.isPending} disabled={!picked} onClick={() => setAsking(true)}>
            Move it
          </SendButton>
        </div>
        {move.error ? <p className="notice error">{move.error.message}</p> : null}
      </div>
      <Confirm
        open={asking && picked !== undefined}
        heading={picked ? `Move it to ${picked.name}?` : ''}
        message="Its game is cleared, and its Discord channel and role if it has them, for the new circle’s own to be picked. Its players keep their places, and Kith.town invites them to that circle’s Discord server if it has one."
        confirmLabel="Move it"
        cancelLabel="Not yet"
        onStConfirm={() => {
          setAsking(false)
          if (!picked) return
          move.mutate(picked.id, {
            onSuccess: () => {
              setSaid(`It is in ${picked.name} now.`)
              setTo('')
            }
          })
        }}
        onStCancel={() => setAsking(false)}
      />
    </section>
  )
}

export function ComingUp({ plan, skip = 0 }: { plan: CampaignPlan; skip?: number }) {
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>{skip ? 'After that' : 'Coming up'}</h2>
      </div>
      <div className="panel-body">
        {plan.upcoming.length > skip ? (
          <ul className="plan-list">
            {plan.upcoming.slice(skip).map(s => (
              <li key={s.sessionId}>
                <Link
                  to="/tables/$id/sessions/$sessionId"
                  params={{ id: plan.id, sessionId: s.sessionId }}
                >
                  <strong>{s.title}</strong>
                </Link>
                <span className="muted">
                  {dayHeading(dayOf(s.startsAt))}, {time(s.startsAt)} to {time(s.endsAt)}
                  {s.inJeopardy ? ' · On hold' : ''}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">
            {skip ? 'Nothing after it yet.' : (plan.upcomingNote ?? 'Nothing’s coming up.')}
          </p>
        )}
        {plan.calledOff.length ? (
          <ul className="plan-list">
            {plan.calledOff.map(s => (
              <li key={s.sessionId}>
                <Link
                  to="/tables/$id/sessions/$sessionId"
                  params={{ id: plan.id, sessionId: s.sessionId }}
                >
                  <strong>{s.title}</strong>
                </Link>
                <span className="muted">
                  {dayHeading(dayOf(s.startsAt))}, {time(s.startsAt)} · Called off
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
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
  autoResolvePolls: boolean
  locationType: CampaignPlan['locationType']
  usualPlace: string
  discordChannelId: string
  discordRoleId: string
  discordVoiceChannelId: string
  staging: boolean
}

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
  autoResolvePolls: p.autoResolvePolls,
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
  if (changed('day') || changed('starts') || changed('ends') || changed('intervalWeeks')) {
    const span = spanOf(draft)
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
  if (changed('autoResolvePolls')) edit.autoResolvePolls = draft.autoResolvePolls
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
  // Its circle's Discord server, if it has one. A campaign needs none.
  // Not known yet is neither; a list that won't load must not hide what is picked.
  const circles = useCircles()
  const connected = circles.data
    ? circles.data.some(c => c.id === plan.circleId && c.connected)
    : circles.isError
  const server = useServerParts(plan.runsCircle && connected ? plan.circleId : undefined)
  // Saved from this form or from one left since: nothing is undone or saved over meanwhile.
  const busy = useIsMutating({ mutationKey: ['campaign-edit', plan.id] }) > 0
  const form = useKeptEdit<Draft>(kept, draftOf(plan), HOURS)
  const { draft, setDraft, base } = form
  const [saved, setSaved] = useState(false)
  const [asking, setAsking] = useState<DayChange | null>(null)
  /** Why its sessions couldn't be looked at before a new day was saved. */
  const [checking, setChecking] = useState(false)
  const [unread, setUnread] = useState<string | null>(null)
  const patch = editOf(draft, base, plan.usualMinutes)
  const dirty = Object.keys(patch).length > 0
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setSaved(false)
    setDraft(d => ({ ...d, [key]: value }))
  }
  useEffect(() => {
    if (!saved) return
    const timer = setTimeout(() => setSaved(false), 6_000)
    return () => clearTimeout(timer)
  }, [saved])

  const send = (more: CampaignEdit = {}) =>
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
  const save = async (event: FormEvent) => {
    event.preventDefault()
    edit.reset()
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
  const regular = spanOf(draft)
  const weeks = Number(draft.intervalWeeks)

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

  const field = (key: keyof Draft, label: string, input: ReactNode, width = '0 1 200px') => (
    <div className="field" style={{ flex: width }}>
      <label htmlFor={`cs-${key}`}>{label}</label>
      {input}
    </div>
  )
  const text = (key: 'name' | 'usualPlace', extra: Record<string, unknown> = {}) => (
    <input
      id={`cs-${key}`}
      value={draft[key]}
      onChange={e => set(key, e.target.value)}
      {...extra}
    />
  )
  const count = (
    key: 'intervalWeeks' | 'quorum' | 'capacity' | 'maxSessions' | 'firstSessionNumber',
    min = 0
  ) => (
    <input
      id={`cs-${key}`}
      type="number"
      inputMode="numeric"
      min={min}
      value={draft[key]}
      onChange={e => set(key, e.target.value)}
    />
  )

  return (
    <form className="panel" onSubmit={save}>
      <div className="panel-head label">
        <h2>How it runs</h2>
        <span role="status">{saved ? 'Saved.' : dirty ? 'Not saved yet' : ''}</span>
      </div>
      <div className="panel-body stack" style={{ gap: 16 }}>
        <StillHere left={form.left} busy={busy || checking} />
        <div className="row">
          {field('name', 'Name', text('name', { maxLength: 100, required: true }), '1 1 260px')}
          {field(
            'kind',
            'Kind',
            <select
              id="cs-kind"
              value={draft.kind}
              onChange={e => set('kind', e.target.value as Draft['kind'])}
            >
              <option value="run">A campaign Kith.town schedules</option>
              <option value="play">One people play in</option>
              <option value="tracked">Tracked only</option>
            </select>
          )}
          {field(
            'gameId',
            'Game',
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
        </div>
        <p className="muted" style={{ fontSize: 13 }}>
          Only a campaign Kith.town schedules can have an invite link.
        </p>
        <div className="row">
          {field('intervalWeeks', 'Plays every how many weeks', count('intervalWeeks', 1))}
          <HoursFields
            id="cs"
            dayLabel="Starting"
            value={draft}
            usualMinutes={plan.usualMinutes}
            required={Boolean(draft.day || draft.starts || draft.ends)}
            onChange={hours => {
              setSaved(false)
              setDraft(d => ({ ...d, ...hours }))
            }}
          />
          {field(
            'timezone',
            'Its time zone',
            <ZoneSelect
              id="cs-timezone"
              value={draft.timezone}
              blank={`Its circle’s (${zoneName(plan.circleTimezone)})`}
              onChange={zone => set('timezone', zone)}
            />,
            '0 1 280px'
          )}
        </div>
        {regular && weeks >= 1 ? <p>{regularLine(regular.startsAt, weeks, draft.zone)}</p> : null}
        <p className="muted" style={{ fontSize: 13 }}>
          Set these for Kith.town to make its sessions, or clear them all and add each one on its
          Sessions tab. A Session 0 or a one-off is added there too. A new closing time also changes
          the regular sessions still to come. With a new day or start, you’re asked whether they
          move too.
        </p>
        <p className="muted" style={{ fontSize: 13 }}>
          Its sessions repeat, and its reminders go out, in its time zone. Everybody still sees
          times in their own. Changing it moves no session already made.
        </p>
        <div className="row">
          {field('quorum', 'Players it needs (empty: the whole roster)', count('quorum'))}
          {field('capacity', 'Most it seats (empty: no limit)', count('capacity'))}
          {field('maxSessions', 'Sessions in all (empty: open-ended)', count('maxSessions', 1))}
          {field('firstSessionNumber', 'Number of its first session', count('firstSessionNumber'))}
        </div>
        <div className="row">
          {field(
            'locationType',
            'Where it plays',
            <select
              id="cs-locationType"
              value={draft.locationType}
              onChange={e => setPlace(e.target.value as Draft['locationType'])}
            >
              <option value="external">Somewhere else</option>
              {connected || draft.locationType === 'voice' ? (
                <option value="voice">A voice channel</option>
              ) : null}
            </select>
          )}
          {draft.locationType === 'external'
            ? field(
                'usualPlace',
                'Its usual place',
                text('usualPlace', { maxLength: 100, placeholder: 'An address, or a link' }),
                '1 1 260px'
              )
            : null}
          <label className="check" style={{ alignSelf: 'end' }}>
            <input
              type="checkbox"
              checked={draft.autoResolvePolls}
              onChange={e => set('autoResolvePolls', e.target.checked)}
            />{' '}
            Settle date polls on their own
          </label>
        </div>
        {draft.locationType === 'external' ? (
          <p className="muted" style={{ fontSize: 13 }}>
            Each session is there unless you say otherwise. It shows on everybody’s calendar and on
            the session’s event in Discord, never on the campaign’s public page.
          </p>
        ) : null}
        {plan.runsCircle ? (
          <fieldset className="stack" style={{ gap: 12 }}>
            <legend className="label">On Discord (optional)</legend>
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
            <label className="check">
              <input
                type="checkbox"
                checked={draft.staging}
                onChange={e => setStaging(e.target.checked)}
              />{' '}
              A test campaign: it posts only to the Staging channels (only before it has sessions or
              polls)
            </label>
          </fieldset>
        ) : (
          <p className="muted" style={{ fontSize: 13 }}>
            If its circle uses Discord, whoever runs the circle picks its channel and role.
          </p>
        )}
        {edit.error && !asking ? <p className="notice error">{edit.error.message}</p> : null}
        {unread ? <p className="notice error">{unread}</p> : null}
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
        <div className="row">
          <SubmitButton variant="primary" sending={busy} disabled={checking || !dirty}>
            Save
          </SubmitButton>
          {dirty ? (
            <SendButton onClick={() => setDraft(base)} sending={busy} disabled={checking}>
              Undo changes
            </SendButton>
          ) : null}
        </div>
      </div>
    </form>
  )
}
