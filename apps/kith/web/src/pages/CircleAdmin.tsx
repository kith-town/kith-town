import { useState, type FormEvent } from 'react'
import { useParams } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import {
  ApiError,
  useCircleChanges,
  useCirclePeople,
  useCircleDoor,
  useCircleSettingEdit,
  useCircleSettings,
  useCircleSignups,
  useCircleStaging,
  useCircles,
  useConnectServer,
  useDoorAnswer,
  type CircleSetting,
  type DoorEntry
} from '../api.ts'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { PersonPick, ServerSelect } from '../components/ServerPick.tsx'
import { ZoneSelect } from '../components/ZoneSelect.tsx'
import { SubmitButton } from '../components/SubmitButton.tsx'
import { onDay, stamp } from '../format.ts'
import { zoneName } from '../zone.ts'
import { CircleFrame } from './CirclePage.tsx'

/** A circle's Settings tab: every key Kith reads for it, with what changing it costs. */
export function CircleSettingsTab() {
  const { id } = useParams({ from: '/shell/dashboard/circles/$id/settings' })
  // Keyed by the circle, so moving to another one starts afresh: no save or error carried over.
  return <SettingsBody key={id} id={id} />
}

function SettingsBody({ id }: { id: string }) {
  const settings = useCircleSettings(id)
  const edit = useCircleSettingEdit(id)
  return (
    <CircleFrame id={id}>
      <ConnectServer id={id} />
      {settings.isError ? (
        <div className="notice error">
          <p>{settings.error.message}</p>
          <GetJarvis />
        </div>
      ) : null}
      {edit.isError ? (
        <p className="notice error" role="alert">
          {edit.error.message}
        </p>
      ) : null}
      {settings.data ? (
        <section className="panel">
          <div className="panel-head label">
            <span>Settings</span>
          </div>
          <div className="panel-body stack" style={{ gap: 20 }}>
            {settings.data.map(field => (
              <SettingRow
                // The zone may be filled in from this browser while the page is open (FillZones).
                key={`${id}:${field.key}${field.kind === 'zone' ? `:${shown(field.value)}` : ''}`}
                circleId={id}
                field={field}
                busy={edit.isPending}
                save={(value, done) =>
                  edit.mutate({ key: field.key, value }, done ? { onSuccess: done } : {})
                }
              />
            ))}
          </div>
        </section>
      ) : null}
      {settings.data && id !== FIRST_CIRCLE_ID ? <TestCircle id={id} /> : null}
    </CircleFrame>
  )
}

const CONNECTED: Record<string, { text: string; error?: true }> = {
  connected: {
    text: 'You’re hooked up. Kith.town’s commands show up in your server within the hour.'
  },
  taken: {
    text: 'That server already belongs to another circle, and a server only gets one.',
    error: true
  },
  already: { text: 'This circle has its server already.', error: true },
  cancelled: { text: 'Nothing added, since Discord’s page got cancelled.', error: true },
  failed: { text: 'Discord didn’t confirm which server that was. Try again.', error: true }
}

/**
 * A circle with no server yet: the button that adds Kith's bot to yours.
 * Discord lets only somebody who may manage a server add a bot to it, and asks
 * which server; Kith then learns which one it was. Back here, a line says how it went.
 */
function ConnectServer({ id }: { id: string }) {
  const circle = useCircles().data?.find(c => c.id === id)
  const connect = useConnectServer(id)
  const outcome =
    typeof window === 'undefined'
      ? null
      : new URLSearchParams(window.location.search).get('connect')
  const said = outcome ? CONNECTED[outcome] : undefined
  return (
    <>
      {said ? (
        <p
          className={said.error ? 'notice error' : 'notice'}
          role={said.error ? 'alert' : 'status'}
        >
          {said.text}
        </p>
      ) : null}
      {circle && !circle.connected ? (
        <section className="panel">
          <div className="panel-head label">
            <span>Discord server (optional)</span>
          </div>
          <div className="panel-body stack" style={{ gap: 8 }}>
            <p className="muted">
              Everything works without one. If your group has a Discord server, connect it and
              Kith.town’s bot posts your sessions, polls and reminders there too. You’ll need
              permission to manage the server.
            </p>
            <div className="row">
              <Button
                variant="primary"
                disabled={connect.isPending}
                onClick={() => connect.mutate()}
              >
                Connect a Discord server
              </Button>
            </div>
            {connect.error ? (
              <p className="notice error" role="alert">
                {connect.error.message}
              </p>
            ) : null}
          </div>
        </section>
      ) : null}
    </>
  )
}

/** Kith's own circle, which is never a test: `FIRST_CIRCLE_ID` in src/db/schema.ts. */
const FIRST_CIRCLE_ID = 'kith'

/**
 * Whether a circle is a test circle: a second server connected so Kith can be
 * watched working without its tables reaching anybody. Settled once any of its
 * tables has something scheduled, so the switch says why when it is refused.
 */
function TestCircle({ id }: { id: string }) {
  const circle = useCircles().data?.find(c => c.id === id)
  const staging = useCircleStaging(id)
  if (!circle) return null
  return (
    <section className="panel">
      <div className="panel-head label">
        <span>Test circle</span>
      </div>
      <div className="panel-body stack" style={{ gap: 8 }}>
        <label className="check">
          <input
            type="checkbox"
            checked={circle.staging}
            disabled={staging.isPending}
            onChange={e => staging.mutate(e.target.checked)}
          />{' '}
          This circle is for testing
        </label>
        <p className="muted">
          Every campaign and game in a test circle is a test: only its GM sees it on the site,
          nothing goes on the Kith.town calendar, and its posts go to its Staging channel, or its
          scheduling channel when it has none. Turning it off makes them all real again. It can only
          change before any of its campaigns has something scheduled.
        </p>
        {staging.error ? (
          <p className="notice error" role="alert">
            {staging.error.message}
          </p>
        ) : null}
      </div>
    </section>
  )
}

const shown = (value: unknown): string =>
  Array.isArray(value)
    ? value.join(', ')
    : value === null || value === undefined
      ? ''
      : String(value)

function SettingRow(props: {
  circleId: string
  field: CircleSetting
  busy: boolean
  save: (value: string, done?: () => void) => void
}) {
  return props.field.kind === 'person' && props.field.writable ? (
    <PersonSettingRow {...props} />
  ) : (
    <FieldSettingRow {...props} />
  )
}

/** A person setting (the admin): who it is now, by name where Kith knows them, and a search to pick somebody else. */
function PersonSettingRow({
  circleId,
  field,
  busy,
  save
}: {
  circleId: string
  field: CircleSetting
  busy: boolean
  save: (value: string, done?: () => void) => void
}) {
  const now = shown(field.value)
  const circle = useCirclePeople(circleId).data
  const known = [circle?.owner, ...(circle?.people ?? [])].find(p => p?.id === now)
  return (
    <div className="stack" style={{ gap: 6 }}>
      <p>
        <span className="label">{field.label}</span>{' '}
        {now ? (known?.name ?? 'Somebody not in one of its campaigns') : 'Not set'}
      </p>
      <PersonPick
        circleId={circleId}
        id={`setting-${field.key}`}
        label={now ? 'Change to' : 'Pick somebody'}
        action="Make admin"
        otherwise="You can pick them once they’re in one of its campaigns."
        busy={busy}
        onPick={save}
      />
      <p className="muted" style={{ fontSize: 13 }}>
        {field.help}
        {field.caveat ? ` ${field.caveat}` : ''}
      </p>
    </div>
  )
}

function FieldSettingRow({
  circleId,
  field,
  busy,
  save
}: {
  circleId: string
  field: CircleSetting
  busy: boolean
  save: (value: string, done?: () => void) => void
}) {
  const [draft, setDraft] = useState(shown(field.value))
  const changed = draft.trim() !== shown(field.value)
  const inputId = `setting-${field.key}`
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (changed && draft.trim()) save(draft.trim())
  }
  return (
    <form className="stack" style={{ gap: 6 }} onSubmit={submit}>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div className="field" style={{ flex: '1 1 260px' }}>
          <label htmlFor={inputId}>{field.label}</label>
          {field.writable && (field.kind === 'channel' || field.kind === 'role') ? (
            <ServerSelect
              circleId={circleId}
              id={inputId}
              what={field.kind}
              value={draft}
              onChange={setDraft}
              blank={shown(field.fallback) ? `Default: ${shown(field.fallback)}` : 'Not set'}
            />
          ) : field.kind === 'zone' && field.writable ? (
            <ZoneSelect
              id={inputId}
              value={draft}
              blank={`Default: ${zoneName(shown(field.fallback))}`}
              onChange={setDraft}
            />
          ) : (
            <input
              id={inputId}
              value={draft}
              disabled={!field.writable}
              placeholder={shown(field.fallback) ? `Default: ${shown(field.fallback)}` : 'Not set'}
              {...(field.kind === 'number'
                ? { type: 'number', min: 1, ...(field.max ? { max: field.max } : {}) }
                : {})}
              onChange={e => setDraft(e.target.value)}
            />
          )}
        </div>
        {field.writable ? (
          <SubmitButton disabled={busy || !changed || !draft.trim()}>Save</SubmitButton>
        ) : null}
      </div>
      <p className="muted" style={{ fontSize: 13 }}>
        {field.help}
        {field.caveat ? ` ${field.caveat}` : ''}
      </p>
    </form>
  )
}

/** A circle's Changes tab: who changed what in it, newest first. */
export function CircleChangesTab() {
  const { id } = useParams({ from: '/shell/dashboard/circles/$id/changes' })
  const changes = useCircleChanges(id)
  const rows = changes.data?.pages.flatMap(page => page.rows) ?? []
  return (
    <CircleFrame id={id}>
      {changes.isError ? (
        <div className="notice error">
          <p>{changes.error.message}</p>
          <GetJarvis />
        </div>
      ) : null}
      {changes.isSuccess && rows.length === 0 ? (
        <p className="empty">Nothing’s changed in it yet.</p>
      ) : null}
      {rows.length ? (
        <section className="panel">
          <div className="panel-head label">
            <span>Changes</span>
          </div>
          <div className="panel-body stack" style={{ gap: 12 }}>
            <ul className="change-list">
              {rows.map(row => (
                <li key={row.id}>
                  <span className="muted">{onDay(row.createdAt)}</span> <code>{row.line}</code>
                </li>
              ))}
            </ul>
            {changes.hasNextPage ? (
              <Button
                type="button"
                variant="quiet"
                disabled={changes.isFetchingNextPage}
                onClick={() => void changes.fetchNextPage()}
              >
                Older changes
              </Button>
            ) : null}
          </div>
        </section>
      ) : null}
    </CircleFrame>
  )
}

const STEP: Record<string, string> = {
  'signin.cancelled': 'Gave up signing in',
  'signin.failed': 'Sign-in failed',
  'signin.done': 'Signed in',
  'signup.made': 'Signed up',
  'door.let-in': 'Let in',
  'door.asked': 'Asked about',
  'door.joined': 'Joined the server',
  'role.given': 'Given a campaign’s role',
  'role.failed': 'Role Kith.town couldn’t give',
  'door.turned-away': 'Turned away',
  'door.invite-revoke-failed': 'Invite Kith.town couldn’t revoke',
  'claim.noted': 'Name typed',
  'claim.confirmed': 'Name confirmed'
}

/** A circle's Sign-ups tab: its door, and where people get stuck on the way in. */
export function CircleSignupsTab() {
  const { id } = useParams({ from: '/shell/dashboard/circles/$id/signups' })
  const door = useCircleDoor(id)
  const funnel = useCircleSignups(id)
  const answer = useDoorAnswer(id)
  const noDoor = door.error instanceof ApiError && door.error.status === 404
  return (
    <CircleFrame id={id}>
      {noDoor ? <p className="empty">{door.error?.message}</p> : null}
      {door.isError && !noDoor ? (
        <div className="notice error">
          <p>{door.error.message}</p>
          <GetJarvis />
        </div>
      ) : null}
      {answer.isError ? (
        <p className="notice error" role="alert">
          {answer.error.message}
        </p>
      ) : null}
      {door.data ? (
        <section className="panel">
          <div className="panel-head label">
            <span>At the door</span>
          </div>
          <div className="panel-body stack" style={{ gap: 12 }}>
            {door.data.rows.length === 0 ? (
              <p className="empty">Nobody’s waiting to get into its server.</p>
            ) : null}
            <ul className="people-list roster-list">
              {door.data.rows.map(row => (
                <DoorRow
                  key={row.person.id}
                  row={row}
                  busy={answer.isPending}
                  answer={a => answer.mutate({ userId: row.person.id, answer: a })}
                />
              ))}
            </ul>
          </div>
        </section>
      ) : null}
      {funnel.data ? (
        <section className="panel">
          <div className="panel-head label">
            <span>The last 30 days</span>
          </div>
          <div className="panel-body stack" style={{ gap: 12 }}>
            <ul className="plan-list">
              {funnel.data.counts
                .filter(c => c.n > 0)
                .map(c => (
                  <li key={c.step}>
                    <span>
                      <strong className="num">{c.n}</strong> {STEP[c.step] ?? c.step}
                    </span>
                  </li>
                ))}
            </ul>
            {funnel.data.counts.every(c => c.n === 0) ? (
              <p className="empty">Nobody’s come in yet.</p>
            ) : null}
            {funnel.data.notJoined.length ? (
              <p className="muted" style={{ fontSize: 13 }}>
                Let in and not in the server two days on:{' '}
                {funnel.data.notJoined.map(n => n.person.name).join(', ')}.
              </p>
            ) : null}
            {funnel.data.failures.length ? (
              <ul className="change-list">
                {funnel.data.failures.map(f => (
                  <li key={`${f.at}:${f.step}:${f.person?.id ?? ''}`}>
                    <span className="muted">{stamp(f.at)}</span> {STEP[f.step] ?? f.step}
                    {f.person ? `: ${f.person.name}` : ''}
                    {f.detail ? ` (${f.detail})` : ''}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </section>
      ) : null}
    </CircleFrame>
  )
}

const STANDING: Record<DoorEntry['state'], string> = {
  pending: 'Waiting',
  approved: 'Let in, not joined yet',
  declined: 'Turned away'
}

function DoorRow({
  row,
  busy,
  answer
}: {
  row: DoorEntry
  busy: boolean
  answer: (a: 'let-in' | 'turn-away') => void
}) {
  return (
    <li>
      <span className="stack" style={{ gap: 2, flex: '1 1 auto' }}>
        <strong>{row.person.name}</strong>
        <span className="muted" style={{ fontSize: 13 }}>
          {STANDING[row.state]} · asked {stamp(row.askedAt)}
          {row.signups.length ? ` · ${row.signups.map(s => s.name).join(', ')}` : ''}
        </span>
        {row.invite ? (
          <a href={row.invite} style={{ fontSize: 13 }}>
            {row.invite}
          </a>
        ) : null}
      </span>
      <span className="row">
        {row.state === 'pending' ? (
          <>
            <Button type="button" disabled={busy} onClick={() => answer('let-in')}>
              Let them in
            </Button>
            <Button
              type="button"
              variant="quiet"
              disabled={busy}
              onClick={() => answer('turn-away')}
            >
              Turn away
            </Button>
          </>
        ) : null}
      </span>
    </li>
  )
}
