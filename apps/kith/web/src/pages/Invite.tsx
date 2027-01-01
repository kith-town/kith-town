import { Link, useParams } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { ApiError, useMe } from '../api.ts'
import { useInvite, useJoinInvite, type InvitePreview } from '../roster.ts'
import { Header } from '../components/Header.tsx'
import { HearHow } from '../components/HearHow.tsx'
import { Unreached } from '../components/Unreached.tsx'
import { cadence } from '../format.ts'
import { signInHref } from '../signin.ts'
import { usePageTitle } from '../title.ts'
import { SendButton } from '../components/SendButton.tsx'
import { SplitPage } from '../components/SplitPage.tsx'
import { Failed, Unloaded } from '../components/Notice.tsx'

/** What joining did, in words. */
const JOINED = {
  seated: 'You’re on it as a player.',
  waitlisted: 'Its seats are full, so you’re on its waitlist.',
  already: 'You’re on it already.'
} as const

/** Your place, when you had one before opening the link. */
const MINE = {
  in: 'You’re already in this one.',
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
  const failed = !invite.data && invite.errorUpdateCount > 0
  if (invite.isPending && !failed) return null
  // No such invite, rather than one Kith.town couldn't be asked about.
  const refusedLink =
    !invite.data && invite.error instanceof ApiError && [400, 404].includes(invite.error.status)

  return (
    <>
      <Header coal />
      <SplitPage
        name={
          invite.data ? titleOf(invite.data, join.data !== undefined) : 'This invite doesn’t open'
        }
      >
        <div className="stack halves-main">
          {refusedLink ? (
            <>
              <p>The link is cut off or mistyped. Ask your GM to send it again.</p>
              <Button
                variant="primary"
                style={{ alignSelf: 'flex-start' }}
                href="/campaigns?show=others"
              >
                See open campaigns
              </Button>
            </>
          ) : failed || !invite.data ? (
            <Unloaded what="This invite" query={invite} />
          ) : join.data ? (
            <>
              <p>{JOINED[join.data.outcome]}</p>
              {me.data.signedIn ? <HearHow /> : null}
              <Link to="/campaigns/$slug" params={{ slug: join.data.campaignId }}>
                Open the campaign
              </Link>
            </>
          ) : (
            <Preview invite={invite.data} signedIn={me.data.signedIn} join={join} />
          )}
        </div>
      </SplitPage>
    </>
  )
}

/** An invite still to be taken says so; any other is just whose it is. */
const titleOf = ({ campaign, mine, joining }: InvitePreview, joined: boolean) =>
  joined || mine || joining === 'full' ? campaign.name : `Join ${campaign.name}`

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
  if (invite.mine)
    return (
      <>
        {known}
        <p>{MINE[invite.mine]}</p>
        <Link to="/campaigns/$slug" params={{ slug: invite.campaign.id }}>
          Open the campaign
        </Link>
      </>
    )
  if (invite.joining === 'full')
    return (
      <>
        {known}
        <p>This campaign is full. Ask the GM whether a seat opens up.</p>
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
      {known}
      <p className="muted">
        {invite.gm ? `${invite.gm} invited you to play.` : 'You’re invited to play.'}{' '}
        {waitlist
          ? 'Its seats are full, so joining puts you on its waitlist.'
          : 'Joining puts you in its party as a player, and on its campaign on any game site it is linked to.'}
      </p>
      {join.isError ? <Failed>{join.error.message}</Failed> : null}
      {signedIn ? (
        <SendButton
          variant="primary"
          style={{ alignSelf: 'flex-start' }}
          sending={join.isPending}
          onClick={() => join.mutate()}
        >
          {waitlist ? 'Join the waitlist' : 'Join as a player'}
        </SendButton>
      ) : (
        <Button variant="primary" style={{ alignSelf: 'flex-start' }} href={signInHref()}>
          Sign in to join
        </Button>
      )}
    </>
  )
}
