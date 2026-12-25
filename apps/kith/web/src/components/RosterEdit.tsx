import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { Confirm } from '@kithtown/ui/react/confirm'
import { Menu } from '@kithtown/ui/react/menu'
import { Status } from '@kithtown/ui/react/status'
import { ApiError, useCampaignPlan, useMe, useMyTables } from '../api.ts'
import {
  playersOf,
  useInviteLink,
  useResetInvite,
  useRosterEdit,
  useRosterMembers,
  type RosterMember,
  type RosterSignup
} from '../roster.ts'
import { useCopy, useListPlace } from '../said.ts'
import { useNarrow } from '../narrow.ts'
import { Face } from './Face.tsx'
import { PersonPick } from './ServerPick.tsx'
import { Asking, SignUps } from './SignUps.tsx'
import { useServerParts } from '../places.ts'
import { SubmitButton } from './SubmitButton.tsx'
import { Character } from './Character.tsx'
import { SendButton } from './SendButton.tsx'
import { Failed, Unloaded } from './Notice.tsx'

/** "4 players and a GM, 1 seat open". */
function counts(playing: RosterMember[], capacity: number | null | undefined): string {
  const players = playing.filter(m => m.role === 'player').length
  const gms = playing.length - players
  const who = [
    players === 1 ? '1 player' : `${players} players`,
    ...(gms ? [gms === 1 ? 'a GM' : `${gms} GMs`] : [])
  ].join(' and ')
  if (capacity === null || capacity === undefined) return who
  const open = Math.max(0, capacity - players)
  return `${who}, ${open === 0 ? 'every seat taken' : open === 1 ? '1 seat open' : `${open} seats open`}`
}

/** What came of the last change, in the panel it was made in, with the way back where there is one. */
interface Said {
  where: 'party' | 'sign-ups'
  words: string
  undo?: () => void
}

function SaidLine({ said, busy }: { said: Said | null; busy: boolean }) {
  return (
    <div className="said-line">
      <p role="status">{said?.words ?? ''}</p>
      {said?.undo ? (
        <SendButton size="sm" sending={busy} onClick={said.undo}>
          Undo
        </SendButton>
      ) : null}
    </div>
  )
}

/** What is asked before it is done to somebody. */
interface Asked {
  who: RosterMember | RosterSignup
  what: 'gm' | 'player' | 'out'
}

/**
 * The Party tab for whoever runs the campaign: who asks to join, who is in it, as GM or player, and
 * the character each plays, and how people sign up. Taking somebody out keeps what they
 * answered and attended. Ghosts (an old player still holding the role, or a bot)
 * keep their seat under Ghosts, where nothing that reaches the campaign finds them.
 */
export function RosterEdit({ id }: { id: string }) {
  const members = useRosterMembers(id)
  const edit = useRosterEdit(id)
  const link = useInviteLink(id)
  const tables = useMyTables()
  const capacity = useCampaignPlan(id).data?.capacity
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
  const [asked, setAsked] = useState<Asked | null>(null)
  const [said, setSaid] = useState<Said | null>(null)
  const seated = members.data?.members ?? []
  const playing = seated.filter(m => !m.ghost)
  const ghosts = seated.filter(m => m.ghost)
  const gms = playing.filter(m => m.role === 'gm')
  const asksOne = gms.find(m => m.person.id === members.data?.asks)
  const party = useListPlace<HTMLUListElement>(playing.length)
  const unseated = useListPlace<HTMLUListElement>(ghosts.length, '.party h2')
  // Until its state is known, nothing claims nobody has signed up.
  const forming = table?.state === 'FORMING'
  type Change = Omit<Parameters<typeof edit.mutate>[0], 'userId'>
  const change = (
    userId: string,
    what: Change,
    words: (now: RosterMember[]) => string,
    more: { where?: Said['where']; undo?: () => void; done?: () => void } = {}
  ) => {
    setSaid(null)
    edit.mutate(
      { userId, ...what },
      {
        onSuccess: now => {
          setSaid({
            where: more.where ?? 'party',
            words: words(now.members),
            ...(more.undo ? { undo: more.undo } : {})
          })
          more.done?.()
        }
      }
    )
  }
  const bringBack = (m: RosterMember) => {
    unseated.going(ghosts.indexOf(m))
    change(m.person.id, { ghost: false }, () => `${m.person.name} is back in the party.`)
  }
  const makeGhost = (m: RosterMember) => {
    party.going(playing.indexOf(m))
    change(
      m.person.id,
      { ghost: true },
      () => `${m.person.name} is a ghost now. They keep their seat.`,
      { undo: () => bringBack(m) }
    )
  }
  const answer = ({ who, what }: Asked) => {
    const { id: userId, name } = who.person
    if (what !== 'out')
      return change(
        userId,
        { role: what },
        () => `${name} is a ${what === 'gm' ? 'GM' : 'player'} now.`
      )
    const at = playing.findIndex(m => m.person.id === userId)
    if (at >= 0) party.going(at)
    change(userId, { remove: true }, () => `${name} is out of the campaign.`, {
      where: at >= 0 ? 'party' : 'sign-ups',
      done: () => {
        if (userId === myId) void navigate({ to: '/games' })
      }
    })
  }

  return (
    <>
      <Unloaded what="The party" query={members} />
      {members.data && settled ? (
        <Asking asks={members.data.joining} full={members.data.full} forming={forming} />
      ) : null}
      {members.data && settled ? (
        <section className="panel party">
          <div className="panel-head label">
            <h2>Party</h2>
            <span className="head-note">{counts(playing, capacity)}</span>
          </div>
          {playing.length ? (
            <ul className="short-rows" ref={party.list}>
              {playing.map(m => (
                <Row
                  key={m.person.id}
                  member={m}
                  busy={edit.isPending}
                  saveCharacter={(characterName, done) =>
                    change(
                      m.person.id,
                      { characterName },
                      () =>
                        characterName
                          ? `${m.person.name} plays ${characterName} now.`
                          : `${m.person.name} has no character now.`,
                      { done }
                    )
                  }
                  makeGhost={() => makeGhost(m)}
                  ask={what => setAsked({ who: m, what })}
                />
              ))}
            </ul>
          ) : (
            <p className="panel-body muted">Nobody’s in the party yet.</p>
          )}
          <div className="panel-foot">
            {edit.isError ? <Failed>{edit.error.message}</Failed> : null}
            <SaidLine said={said?.where === 'party' ? said : null} busy={edit.isPending} />
            {/* Only one GM is asked, so handing that over means the one asked standing down. */}
            {gms.length > 1 && asksOne ? (
              <p className="hint">
                When a player can’t make it, Kith.town asks {asksOne.person.name}, one of its{' '}
                {gms.length} GMs. Another GM, or the circle’s GM, can change that by making{' '}
                {asksOne.person.name} a player.
              </p>
            ) : null}
            <AddMember
              circleId={circleId}
              linkBelow={!refusesLink(link.error)}
              busy={edit.isPending}
              add={(userId, done) =>
                change(
                  userId,
                  { role: 'player' },
                  now =>
                    `${now.find(m => m.person.id === userId)?.person.name ?? 'They'} joined the party.`,
                  { done }
                )
              }
            />
          </div>
        </section>
      ) : null}
      {members.data && settled && table?.state !== 'CONCLUDED' ? (
        <SignUps
          id={id}
          accepting={members.data.acceptingSignups}
          forming={forming}
          players={playersOf(seated).length}
          signups={members.data.signups}
          link={!refusesLink(link.error)}
          busy={edit.isPending}
          said={said?.where === 'sign-ups' ? said.words : ''}
          remove={who => setAsked({ who, what: 'out' })}
        />
      ) : null}
      {members.data && settled ? <InvitePanel id={id} link={link} /> : null}
      {settled && ghosts.length ? (
        <Ghosts ghosts={ghosts} list={unseated.list} busy={edit.isPending} bringBack={bringBack} />
      ) : null}
      <Confirm
        open={asked !== null}
        {...question(asked)}
        cancelLabel="Cancel"
        onStConfirm={() => {
          const now = asked
          setAsked(null)
          if (now) answer(now)
        }}
        onStCancel={() => setAsked(null)}
      />
    </>
  )
}

function question(asked: Asked | null) {
  const name = asked?.who.person.name ?? ''
  if (asked?.what === 'gm')
    return {
      heading: `Make ${name} a GM?`,
      message: 'They can change everything in the campaign, and no longer count as a player.',
      confirmLabel: 'Make GM'
    }
  if (asked?.what === 'player')
    return {
      heading: `Make ${name} a player?`,
      message: 'They can’t change the campaign any more, and take a seat in it.',
      confirmLabel: 'Make player'
    }
  return {
    heading: asked ? `Take ${name} out of the campaign?` : '',
    message:
      'They come off its campaign on any linked game site too. Their answers for sessions still to come go; what they attended stays in its record.',
    confirmLabel: 'Take player out',
    danger: true
  }
}

/** One person: who they are and who they play, the button for that, and the rest under More. On a phone it is all under More. */
function Row({
  member,
  busy,
  saveCharacter,
  makeGhost,
  ask
}: {
  member: RosterMember
  busy: boolean
  saveCharacter: (name: string | null, done: () => void) => void
  makeGhost: () => void
  ask: (what: Asked['what']) => void
}) {
  const { person, characterName, characterSite, characterAway, role } = member
  // One from a game site is changed there.
  const theirs = characterSite !== undefined || characterAway !== undefined
  const [editing, setEditing] = useState(false)
  const [character, setCharacter] = useState('')
  const row = useRef<HTMLLIElement>(null)
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (editing) box.current?.focus()
  }, [editing])
  const open = () => {
    setCharacter(characterName ?? '')
    setEditing(true)
  }
  // The box goes, so the keyboard is back on what opened it.
  const close = () => {
    setEditing(false)
    requestAnimationFrame(() =>
      row.current?.querySelector<HTMLElement>('.short-row-acts :is(st-button, st-menu)')?.focus()
    )
  }
  const gm = role === 'gm'
  const inMenu = useNarrow() || (gm && !characterName)
  const words = `${characterName ? 'Edit' : 'Add'} character`
  const press = (act: () => void) => () => {
    if (!busy) act()
  }
  return (
    <li ref={row}>
      <Face person={person} />
      <div className="short-row-words">
        {gm ? (
          <>
            <strong>{person.name}</strong>
            <span className="gm-word"> GM</span>
            {editing ? null : <p className="muted">{characterName ?? 'Runs the campaign'}</p>}
          </>
        ) : (
          <>
            <strong>
              <Character name={characterName} away={characterAway} />
            </strong>
            <p className="muted">{person.name}</p>
          </>
        )}
      </div>
      {editing ? (
        <form
          className="character-edit"
          onSubmit={(event: FormEvent) => {
            event.preventDefault()
            const name = character.trim() || null
            if (name === characterName) close()
            else saveCharacter(name, close)
          }}
          onKeyDown={event => {
            if (event.key === 'Escape') close()
          }}
        >
          <input
            ref={box}
            aria-label={`${person.name}’s character`}
            placeholder="Their character"
            maxLength={100}
            value={character}
            onChange={e => setCharacter(e.target.value)}
          />
          <SubmitButton sending={busy}>Save</SubmitButton>
          <SendButton variant="quiet" sending={busy} onClick={close}>
            Cancel
          </SendButton>
        </form>
      ) : (
        <div className="short-row-acts">
          {inMenu || theirs ? null : (
            <Button size="sm" label={`${words}: ${person.name}`} onClick={open}>
              {words}
            </Button>
          )}
          <Menu label={`More for ${person.name}`}>
            {inMenu && !theirs ? (
              <button type="button" onClick={press(open)}>
                {words}
              </button>
            ) : null}
            <button type="button" onClick={press(() => ask(gm ? 'player' : 'gm'))}>
              {gm ? 'Make player' : 'Make GM'}
            </button>
            {gm ? null : (
              <button type="button" className="explained" onClick={press(makeGhost)}>
                <span>
                  Make a ghost
                  <small>Keeps the seat. Not counted, asked or reminded.</small>
                </span>
              </button>
            )}
            <button type="button" data-danger="" onClick={press(() => ask('out'))}>
              Take out of the campaign
            </button>
          </Menu>
        </div>
      )}
    </li>
  )
}

/** Anybody in the server, found by name, once asked for. With no server, the invite link is how new people come in. */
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
  const [open, setOpen] = useState(false)
  // New people come by the link; the box then finds only those in the circle's other campaigns.
  const byLink = useServerParts(circleId).data?.connected === false && linkBelow
  return (
    <>
      <div className="row">
        <Button expanded={open} onClick={() => setOpen(now => !now)}>
          Add a player
        </Button>
      </div>
      {open ? (
        <>
          {byLink ? <p>Send your players the invite link below.</p> : null}
          <PersonPick
            circleId={circleId}
            id="add-member"
            label={byLink ? 'Or add somebody from your other campaigns' : 'Who?'}
            action="Add"
            otherwise={
              linkBelow
                ? 'Send them the invite link instead.'
                : 'They need to join your Discord server, or another of its campaigns, first.'
            }
            busy={busy}
            onPick={add}
          />
        </>
      ) : null}
    </>
  )
}

/** Who holds a seat but no longer plays. Each can be brought back. */
function Ghosts({
  ghosts,
  list,
  busy,
  bringBack
}: {
  ghosts: RosterMember[]
  list: RefObject<HTMLUListElement | null>
  busy: boolean
  bringBack: (member: RosterMember) => void
}) {
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>Ghosts</h2>
        <span className="head-note">
          They keep their seat, but aren’t counted, asked or reminded
        </span>
      </div>
      <ul className="short-rows" ref={list}>
        {ghosts.map(m => (
          <li key={m.person.id}>
            <Face person={m.person} />
            <div className="short-row-words">
              <strong>{m.person.name}</strong>
              {m.bot ? (
                <>
                  {' '}
                  <Status tone="neutral">Bot</Status>
                </>
              ) : null}
            </div>
            <div className="short-row-acts">
              <SendButton
                size="sm"
                label={`Bring back ${m.person.name}`}
                sending={busy}
                onClick={() => bringBack(m)}
              >
                Bring back
              </SendButton>
            </div>
          </li>
        ))}
      </ul>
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
  const [copied, copy] = useCopy()
  const [replacing, setReplacing] = useState(false)
  // A table Kith doesn't run, or a test table, has no link: no panel either.
  if (refusesLink(link.error)) return null
  return (
    <section className="panel" id="invite">
      <h2 className="panel-head label">Invite link</h2>
      <div className="panel-body stack gap-8">
        <Unloaded what="The invite link" query={link} />
        {reset.isError ? <Failed>{reset.error.message}</Failed> : null}
        {link.data ? (
          <>
            <div className="row">
              <input
                className="feed-url"
                readOnly
                value={link.data.url}
                aria-label="Invite link"
                onFocus={e => e.currentTarget.select()}
              />
              <Button className="copy" onClick={() => copy(link.data.url)}>
                {copied ? 'Copied' : 'Copy'}
              </Button>
              <SendButton sending={reset.isPending} onClick={() => setReplacing(true)}>
                New link
              </SendButton>
            </div>
            <p className="muted small">
              Anyone who opens this and signs in joins as a player, here and on the linked game
              site.
            </p>
            <p className="muted" role="status">
              {reset.isSuccess ? 'This is the new link. The old one has stopped working.' : ''}
            </p>
          </>
        ) : null}
      </div>
      <Confirm
        open={replacing}
        heading="Make a new invite link?"
        message="The old link stops working. Nobody already in the campaign leaves."
        confirmLabel="Make a new link"
        cancelLabel="Cancel"
        onStConfirm={() => {
          setReplacing(false)
          reset.mutate()
        }}
        onStCancel={() => setReplacing(false)}
      />
    </section>
  )
}
