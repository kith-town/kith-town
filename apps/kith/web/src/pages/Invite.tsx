import { Link, useParams } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { useInvite, useJoinInvite, useMe } from '../api.ts'
import { Header } from '../components/Header.tsx'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { Unreached } from '../components/Unreached.tsx'
import { signInHref } from '../signin.ts'
import { usePageTitle } from '../title.ts'

/** What joining did, in words. */
const JOINED = {
  seated: 'You’re on it as a player.',
  waitlisted: 'Its seats are full, so you’re on its waitlist: first in line when one opens up.',
  held: 'Your place is held. Kith has asked for you to be let into its Discord server, and you’re in the campaign once you’re in.',
  already: 'You were already on it: nothing has changed.'
} as const

/**
 * `/invite/<code>`: a table's invite link. Anybody may open it and see whose
 * table it is; signed in with Discord, one press joins it as a player and says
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
        {invite.isError ? (
          <>
            <h1>This invite doesn’t open</h1>
            <p className="muted">{invite.error.message}</p>
            <GetJarvis />
          </>
        ) : join.data ? (
          <>
            <h1>{invite.data.campaign.name}</h1>
            <p>{JOINED[join.data.outcome]}</p>
            {join.data.outcome === 'held' ? null : (
              <Link to="/games/$slug" params={{ slug: join.data.campaignId }}>
                Open the campaign
              </Link>
            )}
          </>
        ) : (
          <>
            <h1>Join {invite.data.campaign.name}</h1>
            <p className="muted">
              {invite.data.gm
                ? `${invite.data.gm} invited you to play.`
                : 'You’re invited to play.'}{' '}
              Joining puts you on its roster as a player, and on its campaign on any game site it is
              linked to.
            </p>
            {join.isError ? (
              <p className="notice error" role="alert">
                {join.error.message}
              </p>
            ) : null}
            {me.data.signedIn ? (
              <Button variant="primary" disabled={join.isPending} onClick={() => join.mutate()}>
                Join as a player
              </Button>
            ) : (
              <Button variant="primary" href={signInHref()}>
                Sign in to join
              </Button>
            )}
          </>
        )}
      </main>
    </>
  )
}
