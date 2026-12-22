import { useState, type FormEvent } from 'react'
import { useNavigate, useParams } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { Confirm } from '@kithtown/ui/react/confirm'
import { Status } from '@kithtown/ui/react/status'
import { ApiError, useMe, useMyTables } from '../api.ts'
import {
  playersOf,
  useInviteLink,
  useResetInvite,
  useRosterEdit,
  useRosterMembers,
  type RosterMember,
  type RosterSignup
} from '../roster.ts'
import { PersonPick } from '../components/ServerPick.tsx'
import { useServerParts } from '../places.ts'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { SubmitButton } from '../components/SubmitButton.tsx'

/**
 * A table's Party tab: who is on it, as GM or player, and the character each
 * plays. Whoever runs the table changes it; taking somebody off keeps what they
 * answered and attended. Ghosts (an old player still holding the role, or a bot)
 * keep their seat under Ghosts, where nothing that reaches the table finds them.
 */
export function RosterTab() {
  const { id } = useParams({ from: '/shell/dashboard/campaign/tables/$id/roster' })
  const members = useRosterMembers(id)
  const edit = useRosterEdit(id)
  const link = useInviteLink(id)
  const tables = useMyTables()
  const table = (tables.data ?? []).find(t => t.id === id)
  const circleId = table?.circleId
  // Whether there is a server to search decides what stands in the panel, so it waits to be told.
  const server = useServerParts(circleId)
  // Told once is told: a refused question is asked again by each panel that mounts, and must not take them down.
  const told = !tables.isPending && !server.isLoading && !link.isPending
  const [toldOf, setToldOf] = useState<string>()
  if (told && toldOf !== id) setToldOf(id)
  const settled = told || toldOf === id
  const me = useMe().data
  const myId = me?.signedIn ? me.user.id : undefined
  const navigate = useNavigate()
  const [leaving, setLeaving] = useState<RosterMember | null>(null)
  const seated = members.data?.members ?? []
  const playing = seated.filter(m => !m.ghost)
  const ghosts = seated.filter(m => m.ghost)
  const gms = playing.filter(m => m.role === 'gm')
  const asked = gms.find(m => m.person.id === members.data?.asks)
  // Only a campaign still forming takes sign-ups; until its state is known, nothing claims there are none.
  const forming = table?.state === 'FORMING'

  return (
    <>
      {members.isError ? (
        <div className="notice error">
          <p>{members.error.message}</p>
          <GetJarvis />
        </div>
      ) : null}
      {edit.isError ? (
        <div className="notice error" role="alert">
          <p>{edit.error.message}</p>
        </div>
      ) : null}
      {members.data && settled ? (
        <section className="panel">
          <div className="panel-head label">
            <span>Who is on it</span>
            <span className="num">{playing.length}</span>
          </div>
          <div className="panel-body stack" style={{ gap: 16 }}>
            {playing.length ? (
              <ul className="people-list roster-list">
                {playing.map(m => (
                  // Keyed by what it shows, so a save from elsewhere resets its boxes.
                  <Row
                    key={`${m.person.id}:${m.role}:${m.characterName ?? ''}`}
                    member={m}
                    busy={edit.isPending}
                    save={e => edit.mutate({ userId: m.person.id, ...e })}
                    remove={() => setLeaving(m)}
                  />
                ))}
              </ul>
            ) : (
              <p className="empty">Nobody’s on it yet.</p>
            )}
            {/* Only one GM is asked, so handing that over means the one asked standing down. */}
            {gms.length > 1 && asked ? (
              <p className="muted" style={{ fontSize: 13 }}>
                When a player can’t make it, Kith.town asks {asked.person.name}, one of its{' '}
                {gms.length} GMs. Another GM, or whoever runs its circle, can change that by making{' '}
                {asked.person.name} a player.
              </p>
            ) : null}
            <AddMember
              circleId={circleId}
              linkBelow={!refusesLink(link.error)}
              busy={edit.isPending}
              add={(userId, done) => edit.mutate({ userId, role: 'player' }, { onSuccess: done })}
            />
          </div>
        </section>
      ) : null}
      {members.data && settled && (forming || members.data.signups.length) ? (
        <SignedUp
          players={playersOf(seated).length}
          signups={members.data.signups}
          link={!refusesLink(link.error)}
        />
      ) : null}
      {members.data && settled ? <InvitePanel id={id} link={link} /> : null}
      {settled && ghosts.length ? (
        <Ghosts
          ghosts={ghosts}
          busy={edit.isPending}
          bringBack={m => edit.mutate({ userId: m.person.id, ghost: false })}
        />
      ) : null}
      <Confirm
        open={leaving !== null}
        heading={leaving ? `Take ${leaving.person.name} off?` : ''}
        message="They come off its campaign on any linked game site too. Their answers for sessions still to come go; what they attended stays in its record."
        confirmLabel="Take them off"
        cancelLabel="Keep them"
        danger
        onStConfirm={() => {
          const who = leaving
          setLeaving(null)
          if (!who) return
          edit.mutate(
            { userId: who.person.id, remove: true },
            {
              onSuccess: () =>
                who.person.id === myId ? void navigate({ to: '/tables' }) : undefined
            }
          )
        }}
        onStCancel={() => setLeaving(null)}
      />
    </>
  )
}

function Row({
  member,
  busy,
  save,
  remove
}: {
  member: RosterMember
  busy: boolean
  save: (edit: { role?: 'gm' | 'player'; characterName?: string | null; ghost?: boolean }) => void
  remove: () => void
}) {
  const [character, setCharacter] = useState(member.characterName ?? '')
  const changed = character.trim() !== (member.characterName ?? '')
  return (
    <li>
      <span className="person">
        {member.person.avatarUrl ? (
          <img src={member.person.avatarUrl} alt="" width={28} height={28} />
        ) : null}
        <span>{member.person.name}</span>
      </span>
      <form
        className="roster-edit"
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          if (changed) save({ characterName: character.trim() || null })
        }}
      >
        <select
          aria-label={`${member.person.name}'s role`}
          value={member.role}
          disabled={busy}
          onChange={e => save({ role: e.target.value as 'gm' | 'player' })}
        >
          <option value="player">Player</option>
          <option value="gm">GM</option>
        </select>
        <input
          aria-label={`${member.person.name}'s character`}
          placeholder="Their character"
          maxLength={100}
          value={character}
          onChange={e => setCharacter(e.target.value)}
        />
        {/* Every row keeps all three places, so typing or a change of role moves nothing. */}
        <span className="roster-acts">
          <SubmitButton disabled={busy || !changed}>Save</SubmitButton>
          <Button
            type="button"
            disabled={busy}
            style={member.role === 'player' ? undefined : { visibility: 'hidden' }}
            onClick={() => save({ ghost: true })}
          >
            Ghost
          </Button>
          <Button type="button" disabled={busy} onClick={remove}>
            Take off
          </Button>
        </span>
      </form>
    </li>
  )
}

const SIGNUP: Record<RosterSignup['state'], string> = {
  in: 'Signed up',
  held: 'Signed up, not in your Discord server yet',
  waitlisted: 'On the waitlist',
  interested: 'Interested'
}

/**
 * Who has signed up while it forms. Its players on the roster count as signed up, and are
 * edited there; the others join it when it starts, so there is nothing to edit yet.
 */
function SignedUp({
  players,
  signups,
  link
}: {
  players: number
  signups: RosterSignup[]
  link: boolean
}) {
  const placed = players + signups.filter(s => s.state === 'in').length
  return (
    <section className="panel">
      <h2 className="panel-head label">
        <span>Signed up</span>
        <span className="num">{placed}</span>
      </h2>
      <div className="panel-body stack" style={{ gap: 8 }}>
        {signups.length ? (
          <>
            <ul className="people-list">
              {signups.map(s => (
                <li key={s.person.id}>
                  <span className="person">
                    {s.person.avatarUrl ? (
                      <img src={s.person.avatarUrl} alt="" width={28} height={28} />
                    ) : null}
                    <span>
                      {s.person.name}
                      {s.characterName ? (
                        <span className="muted"> as {s.characterName}</span>
                      ) : null}
                    </span>
                  </span>
                  <span className="muted">{SIGNUP[s.state]}</span>
                </li>
              ))}
            </ul>
            <p className="muted" style={{ fontSize: 13 }}>
              Everybody marked “Signed up” joins as a player when you start it, on Sessions.
            </p>
          </>
        ) : (
          <p className="empty">
            {players ? 'Everybody signed up is on it already.' : 'Nobody’s signed up yet.'}
            {!players && link ? ' Send them the invite link.' : ''}
          </p>
        )}
      </div>
    </section>
  )
}

/** Anybody in the server, found by name. With no server, the invite link is how new people come in. */
function AddMember({
  circleId,
  linkBelow,
  busy,
  add
}: {
  circleId: string | undefined
  /** Whether the invite link is on this page: a test campaign has none, so it isn't pointed to. */
  linkBelow: boolean
  busy: boolean
  add: (userId: string, done: () => void) => void
}) {
  // New people come by the link; the box then finds only those in the circle's other campaigns.
  const byLink = useServerParts(circleId).data?.connected === false && linkBelow
  return (
    <>
      {byLink ? <p>Send your players the invite link below.</p> : null}
      <PersonPick
        circleId={circleId}
        id="add-member"
        label={byLink ? 'Or add somebody from your circle’s other campaigns' : 'Add a player'}
        action="Add as a player"
        otherwise={
          linkBelow
            ? 'Send them the invite link instead.'
            : 'They need to join your Discord server, or another of its campaigns, first.'
        }
        busy={busy}
        onPick={add}
      />
    </>
  )
}

/** Who holds a seat but no longer plays. Each can be brought back. */
function Ghosts({
  ghosts,
  busy,
  bringBack
}: {
  ghosts: RosterMember[]
  busy: boolean
  bringBack: (member: RosterMember) => void
}) {
  return (
    <section className="panel">
      <div className="panel-head label">
        <span>Ghosts</span>
        <span className="num">{ghosts.length}</span>
      </div>
      <div className="panel-body stack" style={{ gap: 8 }}>
        <p className="muted" style={{ fontSize: 13 }}>
          They keep their seat, but aren’t counted, asked or reminded.
        </p>
        <ul className="people-list">
          {ghosts.map(m => (
            <li key={m.person.id}>
              <span className="person">
                {m.person.avatarUrl ? (
                  <img src={m.person.avatarUrl} alt="" width={28} height={28} />
                ) : null}
                <span>{m.person.name}</span>
                {m.bot ? <Status tone="neutral">Bot</Status> : null}
              </span>
              <Button type="button" disabled={busy} onClick={() => bringBack(m)}>
                Bring back
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

/** A campaign Kith.town doesn't run, or a test one, has no invite link. */
const refusesLink = (error: unknown) => error instanceof ApiError && error.status === 409

/**
 * The table's invite link: whoever opens it, signed in, takes a player's seat.
 * A new link stops the old
 * one; nobody seated leaves.
 */
function InvitePanel({ id, link }: { id: string; link: ReturnType<typeof useInviteLink> }) {
  const reset = useResetInvite(id)
  const [copied, setCopied] = useState(false)
  const [replacing, setReplacing] = useState(false)
  // A table Kith doesn't run, or a test table, has no link: no panel either.
  if (refusesLink(link.error)) return null
  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // No clipboard: the address is in the box beside the button, selectable.
    }
  }
  return (
    <section className="panel">
      <h2 className="panel-head label">Invite link</h2>
      <div className="panel-body stack" style={{ gap: 8 }}>
        {link.isError ? <p className="notice error">{link.error.message}</p> : null}
        {reset.isError ? (
          <p className="notice error" role="alert">
            {reset.error.message}
          </p>
        ) : null}
        {link.data ? (
          <>
            <div className="row">
              <input
                className="feed-url"
                readOnly
                value={link.data.url}
                aria-label="Its invite link"
                onFocus={e => e.currentTarget.select()}
              />
              <Button className="copy" onClick={() => void copy(link.data.url)}>
                {copied ? 'Copied' : 'Copy'}
              </Button>
              <Button disabled={reset.isPending} onClick={() => setReplacing(true)}>
                New link
              </Button>
            </div>
            <p className="muted" style={{ fontSize: 13 }}>
              Whoever opens it and signs in joins as a player, here and on any game site campaign
              linked to it.
            </p>
          </>
        ) : null}
      </div>
      <Confirm
        open={replacing}
        heading="Make a new invite link?"
        message="The old link stops working. Nobody already in the campaign leaves."
        confirmLabel="Make a new link"
        cancelLabel="Keep this one"
        onStConfirm={() => {
          setReplacing(false)
          reset.mutate()
        }}
        onStCancel={() => setReplacing(false)}
      />
    </section>
  )
}
