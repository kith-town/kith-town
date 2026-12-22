import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useParams } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { Confirm } from '@kithtown/ui/react/confirm'
import {
  useCampaignEdit,
  useCampaignMove,
  useCampaignPlan,
  useCampaignTransition,
  type CampaignEdit,
  type CampaignPlan,
  type CampaignState
} from '../api.ts'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { useServerParts } from '../places.ts'
import { HoursFields, lengthOf, regularHours, spanOf } from '../components/HoursFields.tsx'
import { SubmitButton } from '../components/SubmitButton.tsx'
import { ServerSelect } from '../components/ServerPick.tsx'
import { ZoneSelect } from '../components/ZoneSelect.tsx'
import { dayHeading, dayOf } from '../format.ts'
import { zoneName } from '../zone.ts'
import { TableFrame } from './TablePage.tsx'
import { useCirclesIRun } from './CirclePage.tsx'

const STATE: Record<CampaignState, string> = {
  FORMING: 'Forming',
  RUNNING: 'Running',
  HIATUS: 'On hiatus',
  CONCLUDED: 'Concluded'
}

/** What each move is called from where the table is, and what to say before it happens. */
function move(from: CampaignState, to: CampaignState): { label: string; confirm?: string } {
  if (to === 'RUNNING') {
    return from === 'FORMING'
      ? {
          label: 'Start it',
          confirm: 'Everybody signed up to it joins its roster, and it stops taking sign-ups.'
        }
      : { label: 'Bring it back' }
  }
  if (to === 'HIATUS') return { label: 'Rest it' }
  return {
    label: 'Conclude it',
    confirm: 'A concluded campaign stays concluded: it can’t be started again.'
  }
}

/**
 * A table's Settings tab: how it runs. Its GMs and whoever runs its circle
 * may change it; its Discord channels, role and test flag only the latter.
 * Where it is in its life and what is coming up are on its Sessions tab.
 */
export function CampaignTab() {
  const { id } = useParams({ from: '/shell/dashboard/tables/$id/campaign' })
  const plan = useCampaignPlan(id)
  return (
    <TableFrame id={id}>
      {plan.isError ? (
        <div className="notice error">
          <p>{plan.error.message}</p>
          <GetJarvis />
        </div>
      ) : null}
      {plan.data ? (
        <>
          {/* Keyed by the table and its circle, so moving to another of either starts its form afresh. */}
          <SettingsForm key={`${id}:${plan.data.circleId}`} plan={plan.data} />
          {plan.data.runsCircle ? <MoveCircle plan={plan.data} /> : null}
        </>
      ) : null}
    </TableFrame>
  )
}

/**
 * Move the table to another circle you run: one circle is one Discord server,
 * so a table made in the wrong one goes to the server its game is played on.
 * Only while it is being set up (the server refuses once anybody signs up or
 * it has sessions or a poll); its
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
        <span>Its circle</span>
        <span role="status">{said ?? ''}</span>
      </div>
      <div className="panel-body stack" style={{ gap: 8 }}>
        <p className="muted">
          A circle is one Discord server. Move the campaign to another circle you run while it is
          still being set up: before anybody signs up, and before it has sessions or a poll. Its
          channel, role and game are then picked in the new circle.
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
          <Button disabled={!picked || move.isPending} onClick={() => setAsking(true)}>
            Move it
          </Button>
        </div>
        {move.error ? <p className="notice error">{move.error.message}</p> : null}
      </div>
      <Confirm
        open={asking && picked !== undefined}
        heading={picked ? `Move it to ${picked.name}?` : ''}
        message="Its Discord channel, role and game are cleared, for the new circle’s own to be picked."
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

export function Lifecycle({ plan }: { plan: CampaignPlan }) {
  const transition = useCampaignTransition(plan.id)
  const [asking, setAsking] = useState<CampaignState | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  const go = (to: CampaignState) => {
    setSaid(null)
    transition.mutate(to, {
      onSuccess: ({ membersAdded, plan: now }) =>
        setSaid(
          `It is ${STATE[now.state].toLowerCase()} now.${membersAdded ? ` ${membersAdded} joined its roster.` : ''}`
        )
    })
  }
  const pending = asking ? move(plan.state, asking) : null
  return (
    <section className="panel">
      <div className="panel-head label">
        <span>Where it is</span>
        <span role="status">{said ?? ''}</span>
      </div>
      <div className="panel-body stack" style={{ gap: 12 }}>
        <p>
          <span className="pill">{STATE[plan.state]}</span>
          {plan.remaining !== null ? (
            <span className="muted"> · {plan.remaining} sessions left</span>
          ) : null}
          {plan.staging ? (
            <span className="muted"> · A test campaign: it posts only to the Staging channels</span>
          ) : null}
        </p>
        {transition.error ? <p className="notice error">{transition.error.message}</p> : null}
        {plan.nextStates.length ? (
          <div className="row">
            {plan.nextStates.map(to => {
              const m = move(plan.state, to)
              return (
                <Button
                  key={to}
                  variant={to === 'CONCLUDED' ? 'danger' : to === 'RUNNING' ? 'primary' : undefined}
                  disabled={transition.isPending}
                  onClick={() => (m.confirm ? setAsking(to) : go(to))}
                >
                  {m.label}
                </Button>
              )
            })}
          </div>
        ) : (
          <p className="muted">It has concluded.</p>
        )}
      </div>
      <Confirm
        open={pending !== null}
        heading={pending ? `${pending.label}?` : ''}
        message={pending?.confirm ?? ''}
        confirmLabel={pending?.label ?? ''}
        cancelLabel="Not yet"
        {...(asking === 'CONCLUDED' ? { danger: true } : {})}
        onStConfirm={() => {
          const to = asking
          setAsking(null)
          if (to) go(to)
        }}
        onStCancel={() => setAsking(null)}
      />
    </section>
  )
}

export function ComingUp({ plan, skip = 0 }: { plan: CampaignPlan; skip?: number }) {
  return (
    <section className="panel">
      <div className="panel-head label">
        <span>{skip ? 'After that' : 'Coming up'}</span>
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
                  {dayHeading(dayOf(s.startsAt))}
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
  intervalWeeks: string
  timezone: string
  quorum: string
  capacity: string
  maxSessions: string
  firstSessionNumber: string
  autoResolvePolls: boolean
  locationType: CampaignPlan['locationType']
  discordChannelId: string
  discordRoleId: string
  discordVoiceChannelId: string
  staging: boolean
}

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
  if (changed('discordChannelId')) edit.discordChannelId = idOrNull(draft.discordChannelId)
  if (changed('discordRoleId')) edit.discordRoleId = idOrNull(draft.discordRoleId)
  if (changed('discordVoiceChannelId'))
    edit.discordVoiceChannelId = idOrNull(draft.discordVoiceChannelId)
  if (changed('staging')) edit.staging = draft.staging
  return edit
}

function SettingsForm({ plan }: { plan: CampaignPlan }) {
  const edit = useCampaignEdit(plan.id)
  const server = useServerParts(plan.runsCircle ? plan.circleId : undefined)
  const [draft, setDraft] = useState<Draft>(() => draftOf(plan))
  // What the draft was made from, so a refetch never reads as this person's edit.
  const [base, setBase] = useState<Draft>(() => draftOf(plan))
  const [saved, setSaved] = useState(false)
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

  const save = (event: FormEvent) => {
    event.preventDefault()
    edit.mutate(patch, {
      onSuccess: now => {
        const fresh = draftOf(now)
        setDraft(fresh)
        setBase(fresh)
        setSaved(true)
      }
    })
  }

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
  const text = (key: 'name', extra: Record<string, unknown> = {}) => (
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
        <span>How it runs</span>
        <span role="status">{saved ? 'Saved.' : dirty ? 'Not saved yet' : ''}</span>
      </div>
      <div className="panel-body stack" style={{ gap: 16 }}>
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
        <div className="row">
          <HoursFields
            id="cs"
            dayLabel="A session it counts from"
            value={draft}
            usualMinutes={plan.usualMinutes}
            required={Boolean(draft.day || draft.starts || draft.ends)}
            onChange={hours => {
              setSaved(false)
              setDraft(d => ({ ...d, ...hours }))
            }}
          />
          {field('intervalWeeks', 'Every how many weeks', count('intervalWeeks', 1))}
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
        <p className="muted" style={{ fontSize: 13 }}>
          Set these for Kith.town to make its sessions, or clear them all and add each one on its
          Sessions tab. A Session 0 or a one-off is added there too. A new closing time also changes
          the regular sessions still to come. A new day or start is only for those not made yet.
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
              <option value="voice">A voice channel</option>
            </select>
          )}
          <label className="check" style={{ alignSelf: 'end' }}>
            <input
              type="checkbox"
              checked={draft.autoResolvePolls}
              onChange={e => set('autoResolvePolls', e.target.checked)}
            />{' '}
            Settle date polls on their own
          </label>
        </div>
        {plan.runsCircle ? (
          <fieldset className="stack" style={{ gap: 12 }}>
            <legend className="label">Its place in the server</legend>
            <div className="row">
              {field(
                'discordChannelId',
                'Its channel',
                <ServerSelect
                  circleId={plan.circleId}
                  id="cs-discordChannelId"
                  what="channel"
                  value={draft.discordChannelId}
                  onChange={v => set('discordChannelId', v)}
                />
              )}
              {field(
                'discordRoleId',
                'Its role',
                <ServerSelect
                  circleId={plan.circleId}
                  id="cs-discordRoleId"
                  what="role"
                  value={draft.discordRoleId}
                  onChange={setRole}
                />
              )}
              {field(
                'discordVoiceChannelId',
                'Where it plays (voice)',
                <ServerSelect
                  circleId={plan.circleId}
                  id="cs-discordVoiceChannelId"
                  what="voice"
                  value={draft.discordVoiceChannelId}
                  onChange={v => set('discordVoiceChannelId', v)}
                />
              )}
            </div>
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
            Its Discord channel and role are set by whoever runs its circle.
          </p>
        )}
        {edit.error ? <p className="notice error">{edit.error.message}</p> : null}
        <div className="row">
          <SubmitButton variant="primary" disabled={edit.isPending || !dirty}>
            Save
          </SubmitButton>
          {dirty ? (
            <Button onClick={() => setDraft(base)} disabled={edit.isPending}>
              Undo changes
            </Button>
          ) : null}
        </div>
      </div>
    </form>
  )
}
