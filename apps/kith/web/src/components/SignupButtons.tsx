import { useEffect, useRef, useState } from 'react'
import { useMe, useSignup, type Listing } from '../api.ts'
import {
  clearSignupParams,
  forgetLeftForSignIn,
  leftForSignIn,
  noteLeftForSignIn,
  pendingSignup,
  signInCancelled,
  signUpThroughSignIn
} from '../signin.ts'
import { InterestByName } from './InterestByName.tsx'
import { GetJarvis } from './GetJarvis.tsx'
import { Button } from '@kithtown/ui/react/button'
import { SendButton } from './SendButton.tsx'
import { Failed } from './Notice.tsx'

const MINE: Record<NonNullable<Listing['mine']>, string> = {
  in: 'You’re in',
  waitlisted: 'You’re on the waitlist',
  interested: 'You’re interested',
  asked: 'You’ve asked to join',
  declined: 'Not this time'
}

/** What a place, or the lack of one yet, means for them. */
const NOTE: Partial<typeof MINE> = {
  waitlisted: 'Its seats are full. You’re told when one opens up.',
  interested: 'Whoever runs it can see you’re interested. You don’t have a seat.',
  asked: 'Whoever runs it answers, and you’re told when they do.',
  declined: 'Whoever runs it can’t take you right now. An invite link from them still works.'
}

/**
 * The one control for joining a campaign, used on cards and on a game's page.
 * "I Want To Play" asks whoever runs it for a seat (Jrvs, 2026-12-22: people ask
 * to join, and it is approved), and says so until they answer. "Interested" asks for
 * nothing: it lets them know, while the campaign is forming. Signed out, both are the
 * sign-in buttons, and one press is the whole thing: sign-in brings you back to this
 * page and what you pressed is done for you.
 *
 * Whoever is in it is shown the invite to its Discord server until they're there.
 */
export function SignupButtons({ listing, big = false }: { listing: Listing; big?: boolean }) {
  const me = useMe().data
  const signup = useSignup(listing)
  const bigClass = big ? 'big' : ''
  const forming = listing.state === 'FORMING'
  const full = listing.capacity !== null && listing.taken >= listing.capacity
  const takes = listing.open

  // Back from Discord with a signup riding along for this listing: make it,
  // once. Read from the address once, since it is cleared straight after.
  const [intent] = useState(() => pendingSignup(listing))
  const [cancelled] = useState(() => intent !== undefined && signInCancelled())
  // Fell off: cancelled on Discord, or back on this page still signed out
  // after leaving for sign-in (the Back button restores the page as it was,
  // so pageshow looks again).
  const [fellOff, setFellOff] = useState(() => cancelled || leftForSignIn(listing))
  const { kind, id } = listing
  useEffect(() => {
    const look = () => setFellOff(cancelled || leftForSignIn({ kind, id }))
    window.addEventListener('pageshow', look)
    return () => window.removeEventListener('pageshow', look)
  }, [kind, id, cancelled])
  useEffect(() => {
    if (me?.signedIn) forgetLeftForSignIn()
  }, [me?.signedIn])
  const finished = useRef(false)
  useEffect(() => {
    if (!intent || !me || finished.current) return
    finished.current = true
    if (me.signedIn && takes && !listing.mine) signup.mutate(intent)
    clearSignupParams()
  }, [intent, me, takes, listing.mine, signup])

  const closed = (
    <span className="pill">{full && !forming ? 'Full' : 'Not accepting sign-ups'}</span>
  )
  const play = full ? 'I Want To Play (join the waitlist)' : 'I Want To Play'
  const what = (
    <p className="muted signup-note">
      {forming
        ? 'I Want To Play asks for a seat. Interested doesn’t: it just lets the GM know.'
        : 'Whoever runs it answers.'}
    </p>
  )

  if (!me?.signedIn) {
    if (!takes) return closed
    return (
      <div className="stack" style={{ gap: 8 }}>
        <div className="row">
          <Button
            variant="primary"
            className={bigClass}
            href={signUpThroughSignIn(listing, 'in')}
            onClick={() => noteLeftForSignIn(listing)}
          >
            {play}
          </Button>
          {forming ? (
            <Button
              className={bigClass}
              href={signUpThroughSignIn(listing, 'interested')}
              onClick={() => noteLeftForSignIn(listing)}
            >
              Interested
            </Button>
          ) : null}
        </div>
        {what}
        {fellOff && forming ? <InterestByName listing={listing} /> : null}
      </div>
    )
  }

  const error = signup.error ? (
    <Failed>
      <p>{signup.error.message}</p>
      <GetJarvis />
    </Failed>
  ) : null
  // Its own circle's invite: the session's is the first circle's, which may be another server.
  const invite = listing.invite ? (
    <>
      <p className="muted signup-note">
        It plays on Discord too. Join its server and you’ll get its channel.
      </p>
      <Button variant="primary" className={bigClass} href={listing.invite} target="_blank">
        Join the game’s Discord server
      </Button>
    </>
  ) : null
  const busy = signup.isPending && intent ? <p className="muted">Asking…</p> : null
  const ask = (
    <SendButton
      variant="primary"
      className={bigClass}
      sending={signup.isPending}
      onClick={() => signup.mutate('in')}
    >
      {play}
    </SendButton>
  )

  if (listing.mine) {
    const { mine } = listing
    return (
      <div className="stack" style={{ gap: 8 }}>
        <div className="row">
          <span className={mine === 'in' ? 'pill in' : 'pill'}>{MINE[mine]}</span>
          {mine === 'interested' && takes ? ask : null}
          {/* Once it runs, a seat is given up below its roster, asked once first. */}
          {mine === 'declined' || (mine === 'in' && !forming) ? null : (
            <SendButton
              className={bigClass}
              sending={signup.isPending}
              onClick={() => signup.mutate('out')}
            >
              {mine === 'asked' ? 'Never mind' : 'Un-sign up'}
            </SendButton>
          )}
        </div>
        {busy}
        {NOTE[mine] ? <p className="muted signup-note">{NOTE[mine]}</p> : null}
        {invite}
        {listing.channelUrl ? (
          <Button className={bigClass} href={listing.channelUrl} target="_blank">
            Go to the game’s scheduling channel
          </Button>
        ) : null}
        {error}
      </div>
    )
  }

  if (!takes) return closed
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row">
        {ask}
        {forming ? (
          <SendButton
            className={bigClass}
            sending={signup.isPending}
            onClick={() => signup.mutate('interested')}
          >
            Interested
          </SendButton>
        ) : null}
      </div>
      {busy ?? what}
      {error}
    </div>
  )
}
