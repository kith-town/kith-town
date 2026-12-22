import { useState, type FormEvent } from 'react'
import { useNavigate, useParams } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { Confirm } from '@kithtown/ui/react/confirm'
import { Status } from '@kithtown/ui/react/status'
import {
  ApiError,
  useInviteLink,
  useMe,
  useMyTables,
  useResetInvite,
  useRosterEdit,
  useRosterMembers,
  type RosterMember
} from '../api.ts'
import { PersonPick } from '../components/ServerPick.tsx'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { SubmitButton } from '../components/SubmitButton.tsx'
import { TableFrame } from './TablePage.tsx'

/**
 * A table's Party tab: who is on it, as GM or player, and the character each
 * plays. Whoever runs the table changes it; taking somebody off keeps what they
 * answered and attended. Ghosts (an old player still holding the role, or a bot)
 * keep their seat under Ghosts, where nothing that reaches the table finds them.
 */
export function RosterTab() {
  const { id } = useParams({ from: '/shell/dashboard/tables/$id/roster' })
  const members = useRosterMembers(id)
  const edit = useRosterEdit(id)
  const circleId = (useMyTables().data ?? []).find(t => t.id === id)?.circleId
  const me = useMe().data
  const myId = me?.signedIn ? me.user.id : undefined
  const navigate = useNavigate()
  const [leaving, setLeaving] = useState<RosterMember | null>(null)
  const playing = (members.data ?? []).filter(m => !m.ghost)
  const ghosts = (members.data ?? []).filter(m => m.ghost)

  return (
    <TableFrame id={id}>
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
      {members.data ? (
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
            <AddMember
              circleId={circleId}
              busy={edit.isPending}
              add={(userId, done) => edit.mutate({ userId, role: 'player' }, { onSuccess: done })}
            />
          </div>
        </section>
      ) : null}
      {members.data ? <InvitePanel id={id} /> : null}
      {ghosts.length ? (
        <Ghosts
          ghosts={ghosts}
          busy={edit.isPending}
          bringBack={m => edit.mutate({ userId: m.person.id, ghost: false })}
        />
      ) : null}
      <Confirm
        open={leaving !== null}
        heading={leaving ? `Take ${leaving.person.name} off?` : ''}
        message="What they answered and attended stays in its record."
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
    </TableFrame>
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

/** Anybody in the server, found by name; a pasted id still works for somebody the search can't see. */
function AddMember({
  circleId,
  busy,
  add
}: {
  circleId: string | undefined
  busy: boolean
  add: (userId: string, done: () => void) => void
}) {
  return (
    <PersonPick
      circleId={circleId}
      id="add-member"
      label="Add a player"
      action="Add as a player"
      busy={busy}
      onPick={add}
    />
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
      <div className="panel-body">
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

/**
 * The table's invite link: whoever opens it, signed in, takes a player's seat.
 * A new link stops the old
 * one; nobody seated leaves.
 */
function InvitePanel({ id }: { id: string }) {
  const link = useInviteLink(id)
  const reset = useResetInvite(id)
  const [copied, setCopied] = useState(false)
  const [replacing, setReplacing] = useState(false)
  // A table Kith doesn't run, or a test table, has no link: no panel either.
  if (link.error instanceof ApiError && link.error.status === 409) return null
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
              Whoever opens it and signs in with Discord joins as a player, here and on any game
              site campaign linked to it.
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
