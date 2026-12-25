import { useEffect, useRef, useState } from 'react'
import { useMe, useSignup, type Listing } from '../api.ts'
import {
  clearSignupParams,
  keepAskMessage,
  pendingSignup,
  signUpThroughSignIn,
  takeAskMessage
} from '../signin.ts'
import { AskToJoin } from './AskToJoin.tsx'
import { GetJarvis } from './GetJarvis.tsx'
import { Button } from '@kithtown/ui/react/button'
import { SendButton } from './SendButton.tsx'
import { TakeBack } from './TakeBack.tsx'
import { Failed } from './Notice.tsx'

const MINE: Record<NonNullable<Listing['mine']>, string> = {
  in: 'You’re in',
  waitlisted: 'You’re on the waitlist',
  interested: 'You’re interested',
  asked: 'You asked to join',
  declined: 'Not this time'
}

/** What a place, or the lack of one yet, means for them. `gm` is whoever answers, by name. */
const NOTE: Partial<Record<keyof typeof MINE, (gm: string) => string>> = {
  waitlisted: () => 'Its seats are full. You’re told when one opens up.',
  interested: gm => `${gm} can see you’re interested. You don’t have a seat.`,
  asked: gm => `${gm} answers, and you’re told when they do.`,
  declined: gm => `${gm} can’t take you right now. An invite link from them still works.`
}

/** The way back out of each: what the button says, and the question it asks first where there is something to lose. */
const UNDO: Partial<Record<keyof typeof MINE, { label: string; ask?: (gm: string) => string }>> = {
  in: {
    label: 'Leave campaign',
    ask: gm => `You give up your place. To come back you ask again, and ${gm} answers.`
  },
  waitlisted: {
    label: 'Leave the waitlist',
    ask: () => 'You give up your place in line. To come back you ask again, from the end of it.'
  },
  interested: { label: 'Not interested any more' },
  asked: { label: 'Withdraw request', ask: gm => `${gm} no longer sees it. You can ask again.` }
}

/**
 * The one control for joining a campaign, used on cards and on a game's page.
 * "Ask to join" asks whoever runs it for a seat (Jrvs, 2026-12-22: people ask
 * to join, and it is approved), with a message if you have one, and says so until they
 * answer. Signed out, sending it signs you in first: that brings you back to this page
 * and the ask is made for you.
 *
 * Nobody marks themselves Interested any more. Whoever did keeps saying so until they
 * ask or take it back.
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

  const [asking, setAsking] = useState(false)
  const [message, setMessage] = useState('')

  // Back from sign-in with a signup riding along for this listing: make it,
  // once. Read from the address once, since it is cleared straight after.
  const [intent] = useState(() => pendingSignup(listing))
  const finished = useRef(false)
  useEffect(() => {
    if (!intent || !me || finished.current) return
    finished.current = true
    const kept = me.signedIn ? takeAskMessage(listing) : ''
    // Still in the form, should sending it fail.
    setMessage(kept)
    if (me.signedIn && takes && !listing.mine) signup.mutate({ action: 'in', message: kept })
    clearSignupParams()
  }, [intent, me, takes, listing, signup])

  const closed = (
    <span className="pill">{full && !forming ? 'Full' : 'Not accepting sign-ups'}</span>
  )
  const play = full ? 'Join the waitlist' : 'Ask to join'
  const gm = listing.lead?.name ?? 'The GM'
  const who = listing.lead ? `${gm}, the GM,` : gm
  const what = <p className="muted signup-note">{who} says yes or no.</p>
  const form = (
    <AskToJoin
      open={asking}
      name={listing.name}
      gm={gm}
      send={me?.signedIn ? 'Send' : 'Sign in and send'}
      message={message}
      onMessage={setMessage}
      onClose={() => setAsking(false)}
      onSend={() => {
        setAsking(false)
        const says = message.trim()
        if (me?.signedIn) return signup.mutate({ action: 'in', message: says })
        keepAskMessage(listing, says)
        window.location.assign(signUpThroughSignIn(listing))
      }}
    />
  )

  if (!me?.signedIn) {
    if (!takes) return closed
    return (
      <div className="stack gap-8">
        <div className="row">
          <Button variant="primary" className={bigClass} onClick={() => setAsking(true)}>
            {play}
          </Button>
        </div>
        {what}
        {form}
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
        Join the Discord server
      </Button>
    </>
  ) : null
  const busy = signup.isPending && intent ? <p className="muted">Asking…</p> : null
  const ask = (
    <SendButton
      variant="primary"
      className={bigClass}
      sending={signup.isPending}
      onClick={() => setAsking(true)}
    >
      {play}
    </SendButton>
  )

  if (listing.mine) {
    const { mine } = listing
    const undo = UNDO[mine]
    return (
      <div className="stack gap-8">
        <div className="row">
          <span className={mine === 'in' ? 'pill in' : 'pill'}>{MINE[mine]}</span>
          {mine === 'interested' && takes ? ask : null}
          {/* Once it runs, a seat is given up below its roster, asked once first. */}
          {!undo || (mine === 'in' && !forming) ? null : (
            <TakeBack
              label={undo.label}
              question={undo.ask?.(gm)}
              className={bigClass}
              sending={signup.isPending}
              onSure={() => signup.mutate({ action: 'out' })}
            />
          )}
        </div>
        {busy}
        {NOTE[mine] ? <p className="muted signup-note">{NOTE[mine](gm)}</p> : null}
        {invite}
        {listing.channelUrl ? (
          <Button className={bigClass} href={listing.channelUrl} target="_blank">
            Open Discord channel
          </Button>
        ) : null}
        {mine === 'interested' && takes ? form : null}
        {error}
      </div>
    )
  }

  if (!takes) return closed
  return (
    <div className="stack gap-8">
      <div className="row">{ask}</div>
      {busy ?? what}
      {form}
      {error}
    </div>
  )
}
