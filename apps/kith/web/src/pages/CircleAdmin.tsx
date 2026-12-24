import { useState, type FormEvent, type Ref } from 'react'
import { useParams } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import {
  ApiError,
  useCirclePeople,
  useCircleSettingEdit,
  useCircleSettings,
  useCircleStaging,
  useCircles,
  useConnectServer,
  type CircleSetting
} from '../api.ts'
import { useCircleChanges, useCircleSignups } from '../circle-log.ts'
import { PersonPick, ServerSelect } from '../components/ServerPick.tsx'
import { ZoneSelect } from '../components/ZoneSelect.tsx'
import { SubmitButton } from '../components/SubmitButton.tsx'
import { useMissing } from '../missing.tsx'
import { useKeepsPlace } from '../said.ts'
import { happened } from '../format.ts'
import { zoneName } from '../zone.ts'
import { CircleFrame } from './CirclePage.tsx'
import { SendButton } from '../components/SendButton.tsx'
import { Failed, Unloaded } from '../components/Notice.tsx'

/** What a GM sets up a circle with; the rest are folded away under them. */
const EVERYDAY = new Set([
  'discord.scheduling_channel_id',
  'discord.admin_user_id',
  'timezone',
  'attendance.day_of_hour',
  'horizon.sessions'
])

type Outcome = 'saved' | { refused: string } | null

/** What came of saving a setting, beside it. */
function Said({
  id,
  outcome,
  place
}: {
  id: string
  outcome: Outcome
  /** Where the keyboard goes once its Save has. */
  place?: Ref<HTMLDivElement>
}) {
  return (
    <div id={id} ref={place}>
      <p role="status" className="muted">
        {outcome === 'saved' ? 'Saved.' : null}
      </p>
      {outcome && outcome !== 'saved' ? <Failed>{outcome.refused}</Failed> : null}
    </div>
  )
}

/** A circle's Settings tab: every key Kith reads for it, with what changing it costs. */
export function CircleSettingsTab() {
  const { id } = useParams({ from: '/shell/circles/$id/settings' })
  // Keyed by the circle, so moving to another one starts afresh: no save or error carried over.
  return <SettingsBody key={id} id={id} />
}

function SettingsBody({ id }: { id: string }) {
  const settings = useCircleSettings(id)
  const edit = useCircleSettingEdit(id)
  // What came of the last save, for the field it was of alone.
  const outcome = (key: string): Outcome =>
    edit.variables?.key !== key
      ? null
      : edit.isError
        ? { refused: edit.error.message }
        : edit.isSuccess
          ? 'saved'
          : null
  const rows = (which: (field: CircleSetting) => boolean) =>
    settings.data?.filter(which).map(field => (
      <SettingRow
        // The zone may be filled in from this browser while the page is open (FillZones).
        key={`${id}:${field.key}${field.kind === 'zone' ? `:${shown(field.value)}` : ''}`}
        circleId={id}
        field={field}
        busy={edit.isPending}
        outcome={outcome(field.key)}
        save={(value, done) =>
          edit.mutate({ key: field.key, value }, done ? { onSuccess: done } : {})
        }
      />
    ))
  return (
    <CircleFrame id={id}>
      <ConnectServer id={id} />
      <Unloaded what="This circle’s settings" query={settings} />
      {settings.data ? (
        <section className="panel">
          <div className="panel-head label">
            <h2>Settings</h2>
          </div>
          <div className="panel-body stack" style={{ gap: 20 }}>
            {rows(field => EVERYDAY.has(field.key))}
          </div>
        </section>
      ) : null}
      {settings.data ? (
        <details className="panel more-settings">
          <summary className="panel-head label">Testing and advanced</summary>
          <div className="panel-body stack" style={{ gap: 20 }}>
            {rows(field => !EVERYDAY.has(field.key))}
          </div>
          {id === FIRST_CIRCLE_ID ? null : <TestCircle id={id} />}
        </details>
      ) : null}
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
      {said?.error ? (
        <Failed>{said.text}</Failed>
      ) : said ? (
        <p className="notice" role="status">
          {said.text}
        </p>
      ) : null}
      {circle && !circle.connected ? (
        <section className="panel">
          <div className="panel-head label">
            <h2>Discord server (optional)</h2>
          </div>
          <div className="panel-body stack" style={{ gap: 8 }}>
            <p className="muted">
              Everything works without one. If your group has a Discord server, connect it and
              Kith.town’s bot posts your sessions, polls and reminders there too. You’ll need
              permission to manage the server.
            </p>
            <div className="row">
              <SendButton
                variant="primary"
                sending={connect.isPending}
                onClick={() => connect.mutate()}
              >
                Connect a Discord server
              </SendButton>
            </div>
            {connect.error ? <Failed>{connect.error.message}</Failed> : null}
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
        <h2>Test circle</h2>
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
        {staging.error ? <Failed>{staging.error.message}</Failed> : null}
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
  outcome: Outcome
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
  outcome,
  save
}: {
  circleId: string
  field: CircleSetting
  busy: boolean
  outcome: Outcome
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
      <Said id={`said-${field.key}`} outcome={outcome} />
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
  outcome,
  save
}: {
  circleId: string
  field: CircleSetting
  busy: boolean
  outcome: Outcome
  save: (value: string, done?: () => void) => void
}) {
  const [draft, setDraft] = useState(shown(field.value))
  const changed = draft.trim() !== shown(field.value)
  const inputId = `setting-${field.key}`
  const saidId = `said-${field.key}`
  const wrong = outcome !== null && outcome !== 'saved'
  const place = useKeepsPlace<HTMLDivElement>(changed)
  const picks = field.kind === 'channel' || field.kind === 'role' || field.kind === 'zone'
  const needs = useMissing({
    [inputId]: changed && !draft.trim() && (picks ? 'Pick one first.' : 'Type something first.')
  })
  const described = needs.mark(inputId, saidId)['aria-describedby']
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (changed && needs.ready()) save(draft.trim())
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
              describedBy={described}
              value={draft}
              onChange={setDraft}
              blank={shown(field.fallback) ? `Default: ${shown(field.fallback)}` : 'Not set'}
            />
          ) : field.kind === 'zone' && field.writable ? (
            <ZoneSelect
              id={inputId}
              value={draft}
              blank={`Default: ${zoneName(shown(field.fallback))}`}
              {...(described ? { describedBy: described } : {})}
              onChange={setDraft}
            />
          ) : (
            <input
              id={inputId}
              value={draft}
              disabled={!field.writable}
              aria-invalid={wrong}
              {...needs.mark(inputId, saidId)}
              placeholder={shown(field.fallback) ? `Default: ${shown(field.fallback)}` : 'Not set'}
              {...(field.kind === 'number'
                ? { type: 'number', min: 1, ...(field.max ? { max: field.max } : {}) }
                : {})}
              onChange={e => setDraft(e.target.value)}
            />
          )}
          {needs.say(inputId)}
        </div>
        {field.writable && changed ? (
          <SubmitButton sending={busy}>
            Save
            {/* Ten buttons say Save: read out, each says what. */}
            <span className="visually-hidden"> {field.label.toLowerCase()}</span>
          </SubmitButton>
        ) : null}
      </div>
      <Said place={place} id={saidId} outcome={outcome === 'saved' && changed ? null : outcome} />
      <p className="muted" style={{ fontSize: 13 }}>
        {field.help}
        {field.caveat ? ` ${field.caveat}` : ''}
      </p>
    </form>
  )
}

/** A circle's Changes tab: who changed what in it, newest first. */
export function CircleChangesTab() {
  const { id } = useParams({ from: '/shell/circles/$id/changes' })
  const changes = useCircleChanges(id)
  const rows = changes.data?.pages.flatMap(page => page.rows) ?? []
  return (
    <CircleFrame id={id}>
      <Unloaded what="This circle’s changes" query={changes} />
      {changes.isSuccess && rows.length === 0 ? (
        <p className="empty">Nothing’s changed in it yet.</p>
      ) : null}
      {rows.length ? (
        <section className="panel">
          <div className="panel-head label">
            <h2>Changes</h2>
          </div>
          <div className="panel-body stack" style={{ gap: 12 }}>
            <ul className="change-list">
              {rows.map(row => (
                <li key={row.id}>
                  <span className="muted num">{happened(row.createdAt)}</span>
                  <span>{row.line}</span>
                </li>
              ))}
            </ul>
            {changes.hasNextPage ? (
              <div className="row">
                <SendButton
                  variant="quiet"
                  sending={changes.isFetchingNextPage}
                  onClick={() => void changes.fetchNextPage()}
                >
                  Older changes
                </SendButton>
              </div>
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
  'signup.asked': 'Asked to join',
  'door.let-in': 'Invited to the server',
  'door.asked': 'Invite Kith.town couldn’t make',
  'door.joined': 'Joined the server',
  'role.given': 'Given a campaign’s role',
  'role.failed': 'Role Kith.town couldn’t give',
  'door.invite-revoke-failed': 'Invite Kith.town couldn’t revoke',
  'claim.noted': 'Name typed',
  'claim.confirmed': 'Name confirmed'
}

/** A circle's Sign-ups tab: how people come in, and where they get stuck on the way. */
export function CircleSignupsTab() {
  const { id } = useParams({ from: '/shell/circles/$id/signups' })
  const funnel = useCircleSignups(id)
  const notHere = funnel.error instanceof ApiError && funnel.error.status === 404
  return (
    <CircleFrame id={id}>
      {notHere ? <p className="empty">{funnel.error?.message}</p> : null}
      {notHere ? null : <Unloaded what="This circle’s sign-ups" query={funnel} />}
      {funnel.data ? (
        <section className="panel">
          <div className="panel-head label">
            <h2>The last 30 days</h2>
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
                Invited and not in the server two days on:{' '}
                {funnel.data.notJoined.map(n => n.person.name).join(', ')}.
              </p>
            ) : null}
            {funnel.data.failures.length ? (
              <ul className="change-list">
                {funnel.data.failures.map(f => (
                  <li key={`${f.at}:${f.step}:${f.person?.id ?? ''}`}>
                    <span className="muted num">{happened(f.at)}</span>
                    <span>
                      {STEP[f.step] ?? f.step}
                      {f.person ? `: ${f.person.name}` : ''}
                      {f.detail ? ` (${f.detail})` : ''}
                    </span>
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
