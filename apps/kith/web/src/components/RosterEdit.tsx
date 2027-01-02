import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { Confirm } from '@kithtown/ui/react/confirm'
import { Menu } from '@kithtown/ui/react/menu'
import { Status } from '@kithtown/ui/react/status'
import {
  useCampaignPlan,
  useCampaignRecord,
  useMe,
  useMyTables,
  type CampaignRecord
} from '../api.ts'
import {
  membersAfter,
  playersOf,
  signupsAfter,
  useInviteLink,
  useRosterMembers,
  useSeatChange,
  useSeatChanges,
  type RosterMember,
  type RosterSignup,
  type SeatChange
} from '../roster.ts'
import { useInTurn } from '../in-turn.ts'
import { useListPlace } from '../said.ts'
import { useNarrow } from '../narrow.ts'
import { Face } from './Face.tsx'
import { BlockPerson } from './BlockPerson.tsx'
import { AddMember, InvitePanel, refusesLink } from './RosterInvite.tsx'
import { Asking, InvitedByName, SignUps } from './SignUps.tsx'
import { useServerParts } from '../places.ts'
import { SubmitButton } from './SubmitButton.tsx'
import { Character } from './Character.tsx'
import { SendButton } from './SendButton.tsx'
import { Failed, Unloaded } from './Notice.tsx'

/** "4 players and a GM, 1 seat open", or "2 signed up, 3 seats open" until its regular sessions begin. */
function counts(
  playing: RosterMember[],
  capacity: number | null | undefined,
  /** Who has signed up besides, while it forms. */
  signedUp: number | null
): string {
  const players = playing.filter(m => m.role === 'player').length + (signedUp ?? 0)
  const gms = playing.filter(m => m.role === 'gm').length
  const who =
    signedUp !== null
      ? `${players} signed up`
      : [
          players === 1 ? '1 player' : `${players} players`,
          ...(gms ? [gms === 1 ? 'a GM' : `${gms} GMs`] : [])
        ].join(' and ')
  if (capacity === null || capacity === undefined) return who
  const open = Math.max(0, capacity - players)
  return `${who}, ${open === 0 ? 'every seat taken' : open === 1 ? '1 seat open' : `${open} seats open`}`
}

/** Where somebody is in a list, by their id: a list with a change made to it has rows of its own. */
const at = (list: RosterMember[], userId: string) => list.findIndex(m => m.person.id === userId)

/** What came of the last change, in the panel it was made in, with the way back where there is one. */
interface Said {
  where: 'party' | 'sign-ups'
  words: string
  undo?: () => void
}

function SaidLine({ said }: { said: Said | null }) {
  return (
    <div className="said-line">
      <p role="status">{said?.words ?? ''}</p>
      {said?.undo ? (
        <Button size="sm" onClick={said.undo}>
          Undo
        </Button>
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
  const { change: send, refused } = useInTurn(useSeatChange().mutateAsync)
  const waiting = useSeatChanges().filter(one => one.campaignId === id)
  const link = useInviteLink(id)
  const record = useCampaignRecord(id).data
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
  const [blocking, setBlocking] = useState<RosterMember | null>(null)
  const saved = members.data?.members ?? []
  const seated = membersAfter(saved, waiting)
  const signups = signupsAfter(members.data?.signups ?? [], waiting)
  // Whoever runs it first, as on every tab.
  const playing = seated
    .filter(m => !m.ghost)
    .sort((a, b) => Number(b.role === 'gm') - Number(a.role === 'gm'))
  const ghosts = seated.filter(m => m.ghost)
  const gms = playing.filter(m => m.role === 'gm')
  const asksOne = gms.find(m => m.person.id === members.data?.asks)
  const party = useListPlace<HTMLUListElement>(playing.length)
  const unseated = useListPlace<HTMLUListElement>(ghosts.length, '.party h2')
  // Until its state is known, nothing claims nobody has signed up.
  const forming = table?.state === 'FORMING'
  const change = (
    who: { id: string; name: string },
    what: Omit<SeatChange, 'campaignId' | 'userId'>,
    words: (now: RosterMember[]) => string,
    more: { where?: Said['where']; undo?: () => void; done?: () => void } = {}
  ) => {
    setSaid(null)
    send(who, { campaignId: id, userId: who.id, ...what }, now => {
      setSaid({
        where: more.where ?? 'party',
        words: words(now.members),
        ...(more.undo ? { undo: more.undo } : {})
      })
      more.done?.()
    })
  }
  const bringBack = (m: RosterMember) => {
    unseated.going(at(ghosts, m.person.id))
    change(m.person, { ghost: false }, () => `${m.person.name} is back in the party.`)
  }
  const makeGhost = (m: RosterMember) => {
    party.going(at(playing, m.person.id))
    change(
      m.person,
      { ghost: true },
      () => `${m.person.name} is a ghost now. They keep their seat.`,
      { undo: () => bringBack(m) }
    )
  }
  const answer = ({ who, what }: Asked) => {
    const { id: userId, name } = who.person
    const place = at(playing, userId)
    if (what !== 'out')
      return change(
        who.person,
        { role: what },
        () => `${name} is a ${what === 'gm' ? 'GM' : 'player'} now.`
      )
    if (place >= 0) party.going(place)
    change(who.person, { remove: true }, () => `${name} is out of the campaign.`, {
      where: place >= 0 ? 'party' : 'sign-ups',
      done: () => {
        if (userId === myId) void navigate({ to: '/campaigns' })
      }
    })
  }

  return (
    <>
      <Unloaded what="The party" query={members} />
      {members.data && settled ? (
        <Asking asks={members.data.joining} full={members.data.full} forming={forming} />
      ) : null}
      {members.data && settled ? <InvitedByName invited={members.data.invited} /> : null}
      {members.data && settled ? (
        <section className="panel party">
          <div className="panel-head label">
            <h2>Party</h2>
            <span className="head-note">
              {counts(
                playing,
                capacity,
                forming ? signups.filter(one => one.state === 'in').length : null
              )}
            </span>
          </div>
          {playing.length ? (
            <ul className="short-rows" ref={party.list}>
              {playing.map(m => (
                <Row
                  key={m.person.id}
                  member={m}
                  came={record?.members.find(one => one.userId === m.person.id)}
                  busy={waiting.some(
                    one => one.userId === m.person.id && one.characterName !== undefined
                  )}
                  saveCharacter={(characterName, done) =>
                    change(
                      m.person,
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
                  {...(m.person.id === myId ? {} : { block: () => setBlocking(m) })}
                />
              ))}
            </ul>
          ) : (
            <p className="panel-body muted">Nobody’s in the party yet.</p>
          )}
          <div className="panel-foot">
            {refused.map(words => (
              <Failed key={words}>{words}</Failed>
            ))}
            <SaidLine said={said?.where === 'party' ? said : null} />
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
              link={link.data?.url}
              busy={waiting.some(one => !one.remove && at(saved, one.userId) < 0)}
              add={(userId, done) => {
                setSaid(null)
                send(
                  { id: 'add', name: 'Not added' },
                  { campaignId: id, userId, role: 'player' },
                  now => {
                    const name = now.members.find(m => m.person.id === userId)?.person.name
                    setSaid({ where: 'party', words: `${name ?? 'They'} joined the party.` })
                    done()
                  }
                )
              }}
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
          signups={signups}
          link={!refusesLink(link.error)}
          said={said?.where === 'sign-ups' ? said.words : ''}
          remove={who => setAsked({ who, what: 'out' })}
        />
      ) : null}
      {members.data && settled ? <InvitePanel id={id} link={link} /> : null}
      {settled && ghosts.length ? (
        <Ghosts ghosts={ghosts} list={unseated.list} bringBack={bringBack} />
      ) : null}
      <BlockPerson
        person={blocking?.person ?? null}
        onClose={() => setBlocking(null)}
        onDone={words => setSaid({ where: 'party', words })}
      />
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
  came,
  busy,
  saveCharacter,
  makeGhost,
  ask,
  block
}: {
  member: RosterMember
  /** How often they came, once anything was played with them in it. */
  came: CampaignRecord['members'][number] | undefined
  busy: boolean
  saveCharacter: (name: string | null, done: () => void) => void
  makeGhost: () => void
  ask: (what: Asked['what']) => void
  /** Left out on your own row. */
  block?: () => void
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
  // The box goes, so the keyboard is back on what opened it, unless it has moved on to another row.
  const close = () => {
    const { activeElement } = document
    setEditing(false)
    if (activeElement !== document.body && !row.current?.contains(activeElement)) return
    requestAnimationFrame(() =>
      row.current?.querySelector<HTMLElement>('.short-row-acts :is(st-button, st-menu)')?.focus()
    )
  }
  const gm = role === 'gm'
  const inMenu = useNarrow() || (gm && !characterName)
  const words = `${characterName ? 'Edit' : 'Add'} character`
  return (
    <li ref={row} className={gm ? 'gm' : undefined}>
      <Face person={person} />
      <div className="short-row-words">
        {gm ? (
          <>
            <strong>{person.name}</strong>
            <span className="gm-word"> GM</span>
            {editing || !characterName ? null : <p className="muted">{characterName}</p>}
          </>
        ) : (
          <>
            <strong>
              <Character name={characterName} away={characterAway} />
            </strong>
            <p className="muted">{person.name}</p>
            {came && came.noShowStreak > 1 ? (
              <p className="muted">Said in and didn’t come the last {came.noShowStreak}</p>
            ) : null}
          </>
        )}
      </div>
      {came?.played && !gm && !editing ? (
        <span className="played-count num">
          <strong>
            {came.attended} of {came.played}
          </strong>{' '}
          played
        </span>
      ) : null}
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
              <button type="button" onClick={open}>
                {words}
              </button>
            ) : null}
            <button type="button" onClick={() => ask(gm ? 'player' : 'gm')}>
              {gm ? 'Make player' : 'Make GM'}
            </button>
            {gm ? null : (
              <button type="button" className="explained" onClick={makeGhost}>
                <span>
                  Make a ghost
                  <small>Keeps the seat. Not counted, asked or reminded.</small>
                </span>
              </button>
            )}
            <button type="button" data-danger="" onClick={() => ask('out')}>
              Take out of the campaign
            </button>
            {block ? (
              <button type="button" data-danger="" onClick={block}>
                Block
              </button>
            ) : null}
          </Menu>
        </div>
      )}
    </li>
  )
}

/** Who holds a seat but no longer plays. Each can be brought back. */
function Ghosts({
  ghosts,
  list,
  bringBack
}: {
  ghosts: RosterMember[]
  list: RefObject<HTMLUListElement | null>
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
              <Button size="sm" label={`Bring back ${m.person.name}`} onClick={() => bringBack(m)}>
                Bring back
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
