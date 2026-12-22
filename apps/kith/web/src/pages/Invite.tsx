import { useState } from 'react'
import { Link, useParams } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { useMe } from '../api.ts'
import { useInvite, useJoinInvite, type InvitePreview } from '../roster.ts'
import { Header } from '../components/Header.tsx'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { Unreached } from '../components/Unreached.tsx'
import { cadence } from '../format.ts'
import { signInHref } from '../signin.ts'
import { usePageTitle } from '../title.ts'

/** What joining did, in words. */
const JOINED = {
  seated: 'You’re on it as a player.',
  waitlisted: 'Its seats are full, so you’re on its waitlist.',
  held: 'Your place is held. Kith.town has asked for you to be let into its Discord server, and you’re in the campaign once you’re in.',
  already: 'You’re on it already.'
} as const

/** Your place, when you had one before opening the link. */
const MINE = {
  in: 'You’re already in this one.',
  held: JOINED.held,
  waitlisted: 'You’re already on its waitlist.'
} as const

/** What is known of it in one line ("Salvage. Every Wednesday, 7:00 PM. 1 seat left."), and nothing for what isn't set. */
function factsLine({ game, when, seatsLeft, joining }: InvitePreview): string {
  const plays = when ? cadence({ when: { ...when, endsAt: null } }).join(', ') : null
  const seats =
    seatsLeft === null || joining !== 'seat'
      ? null
      : `${seatsLeft} ${seatsLeft === 1 ? 'seat' : 'seats'} left`
  return [game, plays, seats]
    .filter(Boolean)
    .map(part => `${part}.`)
    .join(' ')
}

/**
 * `/invite/<code>`: a table's invite link. Anybody may open it and see whose
 * campaign it is, what it plays and when; signed in, one press joins it as a player and says
 * what happened. Signed out, sign-in comes back here.
 */
export function Invite() {
  const { code } = useParams({ from: '/invite/$code' })
  const me = useMe()
  const invite = useInvite(code)
  const join = useJoinInvite(code)

  usePageTitle(invite.data ? `Join ${invite.data.campaign.name}` : undefined)

  if (!me.data) return <Unreached me={me} />
  if (invite.isPending) return null

  return (
    <>
      <Header />
      <main className="page">
        {invite.isError && !invite.data ? (
          <>
            <h1>This invite doesn’t open</h1>
            <p className="muted">{invite.error.message}</p>
            <GetJarvis />
          </>
        ) : join.data && join.data.outcome !== 'held' ? (
          <>
            <h1>{invite.data.campaign.name}</h1>
            <p>{JOINED[join.data.outcome]}</p>
            <Link to="/games/$slug" params={{ slug: join.data.campaignId }}>
              Open the campaign
            </Link>
          </>
        ) : (
          <Preview invite={invite.data} signedIn={me.data.signedIn} join={join} />
        )}
      </main>
    </>
  )
}

/** What the invite opens onto, and the one thing to press about it. */
function Preview({
  invite,
  signedIn,
  join
}: {
  invite: InvitePreview
  signedIn: boolean
  join: ReturnType<typeof useJoinInvite>
}) {
  const facts = factsLine(invite)
  const known = facts ? <p>{facts}</p> : null
  const [asked, setAsked] = useState(false)
  // Joining reads the invite again, so its own answer is the newer one.
  const mine = invite.mine ?? (join.data?.outcome === 'held' ? 'held' : null)
  if (mine)
    return (
      <>
        <h1>{invite.campaign.name}</h1>
        {known}
        <p>{MINE[mine]}</p>
        {asked && join.data ? (
          <p role="status">Discord doesn’t show you in the server yet. Try again once you’re in.</p>
        ) : null}
        {mine === 'held' ? (
          // They may have got into the server another way: pressing asks Discord again.
          <Button
            style={{ alignSelf: 'flex-start' }}
            disabled={join.isPending}
            onClick={() => {
              setAsked(true)
              join.mutate()
            }}
          >
            I’m in the server now
          </Button>
        ) : (
          <Link to="/games/$slug" params={{ slug: invite.campaign.id }}>
            Open the campaign
          </Link>
        )}
        {join.isError ? (
          <p className="notice error" role="alert">
            {join.error.message}
          </p>
        ) : null}
      </>
    )
  if (invite.joining === 'full')
    return (
      <>
        <h1>{invite.campaign.name}</h1>
        {known}
        <p>This campaign is full. Ask whoever runs it whether a seat opens up.</p>
        {signedIn ? null : (
          // Signed out, nobody knows whether they already have one.
          <p>
            Already in it? <a href={signInHref()}>Sign in</a>.
          </p>
        )}
      </>
    )
  const waitlist = invite.joining === 'waitlist'
  return (
    <>
      <h1>Join {invite.campaign.name}</h1>
      {known}
      <p className="muted">
        {invite.gm ? `${invite.gm} invited you to play.` : 'You’re invited to play.'}{' '}
        {waitlist
          ? 'Its seats are full, so joining puts you on its waitlist.'
          : 'Joining puts you on its roster as a player, and on its campaign on any game site it is linked to.'}
      </p>
      {join.isError ? (
        <p className="notice error" role="alert">
          {join.error.message}
        </p>
      ) : null}
      {signedIn ? (
        <Button
          variant="primary"
          style={{ alignSelf: 'flex-start' }}
          disabled={join.isPending}
          onClick={() => join.mutate()}
        >
          {waitlist ? 'Join the waitlist' : 'Join as a player'}
        </Button>
      ) : (
        <Button variant="primary" style={{ alignSelf: 'flex-start' }} href={signInHref()}>
          Sign in to join
        </Button>
      )}
    </>
  )
}
