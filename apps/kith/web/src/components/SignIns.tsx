import { type ReactNode, useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@kithtown/ui/react/button'
import { Confirm } from '@kithtown/ui/react/confirm'
import { type SignInMethod as Method, useSignIns } from '../account.ts'
import { ApiError, api } from '../api.ts'
import { useMissing } from '../missing.tsx'
import { signOut } from '../sign-out.ts'
import { SendButton } from './SendButton.tsx'
import { SubmitButton } from './SubmitButton.tsx'
import { Failed, Unloaded } from './Notice.tsx'

const NAMES: Record<Method, string> = { discord: 'Discord', google: 'Google' }

/** Signing in again, by a way in the account has already, then on to `to`. */
const signInAgain = (to: string, own: string): string =>
  `/sign-in/?${new URLSearchParams({ to, with: own })}`

/** Account with the email form open, where signing in again for it comes back to. */
const ADD_EMAIL = '/account?add=email'

/**
 * How you sign in: Discord, Google, and an email with a password, each linked
 * or with the button that links it, whichever of them the account was made
 * with. One linked later comes off again while another way in is left.
 * Somebody whose Discord is linked to another account of theirs too is told
 * where that one is changed.
 */
export function SignIns() {
  const client = useQueryClient()
  const signIns = useSignIns()
  const [asking, setAsking] = useState<Method | null>(null)
  const detach = useMutation({
    mutationFn: (method: Method) =>
      api<{ attached: Method[] }>('/console/me/sign-ins/detach', {
        method: 'POST',
        body: { method }
      }),
    onSuccess: () => client.invalidateQueries()
  })
  const came = useCameBack()
  // The way out is there also when how they sign in can't be read.
  if (!signIns.data)
    return (
      <section className="panel" id="sign-in">
        <h2 className="panel-head label">How you sign in</h2>
        <div className="panel-body stack gap-12">
          <Unloaded what="How you sign in" query={signIns} />
          <SignOut />
        </div>
      </section>
    )
  const { attached, elsewhere, has, own, fresh, google } = signIns.data
  const again = signInAgain('/account', own)
  const takeOff = (method: Method) =>
    attached.includes(method) ? (
      <SendButton
        variant="quiet"
        label={`Remove ${NAMES[method]}`}
        sending={detach.isPending}
        onClick={() => setAsking(method)}
      >
        Remove
      </SendButton>
    ) : null
  return (
    <section className="panel" id="sign-in">
      <h2 className="panel-head label">How you sign in</h2>
      <div className="panel-body stack gap-12">
        {elsewhere ? (
          <p className="muted">
            This Discord is also linked to another account of yours, made with an email or Google.
            To change how that one signs in,{' '}
            <a href={`/sign-in/?${new URLSearchParams({ to: '/account', with: 'email google' })}`}>
              sign in with it
            </a>
            .
          </p>
        ) : null}
        <p className="muted">
          Each one you link opens this account, here and on SalvageUnion.io and Duality.town.
        </p>
        {came ? (
          came.ok ? (
            <p className="notice" role="status">
              {came.text}
            </p>
          ) : (
            <Failed>
              {came.text}
              {came.merge && has.discord && own.includes('discord')
                ? ' To bring the two together, sign in with Google and link Discord there: Kith.town then offers to merge them.'
                : ''}
            </Failed>
          )
        ) : null}
        <ul className="plan-list">
          <Way name="Discord" state={has.discord ? 'Linked' : 'Not linked'}>
            {has.discord ? takeOff('discord') : <Button href={LINK_DISCORD}>Link Discord</Button>}
          </Way>
          {has.google || google ? (
            <Way name="Google" state={has.google ? 'Linked' : 'Not linked'}>
              {has.google ? (
                takeOff('google')
              ) : (
                <Button href="/console/link/google">Link Google</Button>
              )}
            </Way>
          ) : null}
          <Way name="Email and password" state={has.email ?? 'Not added'}>
            {has.email ? (
              <Button variant="quiet" href="/forgot-password/?to=/account">
                Change password
              </Button>
            ) : null}
          </Way>
        </ul>
        {has.email ? null : <AddEmail fresh={fresh} own={own} />}
        {has.discord ? null : <MergeOffer />}
        {attached.length > 0 ? (
          <p className="muted small">
            A new password leaves these on. Remove any you don’t recognize.
          </p>
        ) : null}
        {detach.isSuccess ? (
          <p className="notice" role="status">
            {NAMES[detach.variables]} no longer signs in to this account. If it wasn’t yours, also
            make new calendar links and revoke any API tokens below.
          </p>
        ) : null}
        {detach.error ? (
          <Failed>
            {detach.error.message}{' '}
            {detach.error instanceof ApiError && detach.error.status === 403 ? (
              <a href={again}>Sign in</a>
            ) : null}
          </Failed>
        ) : null}
        <SignOut />
      </div>
      <Confirm
        open={asking !== null}
        heading={`Remove ${asking ? NAMES[asking] : 'it'}?`}
        message="It stops signing in to this account, and every other browser is signed out. Your games and answers stay."
        confirmLabel="Remove sign-in"
        cancelLabel="Cancel"
        danger
        onStConfirm={() => {
          if (asking) detach.mutate(asking)
          setAsking(null)
        }}
        onStCancel={() => setAsking(null)}
      />
    </section>
  )
}

/** Out of Kith.town, in this browser. */
function SignOut() {
  const leave = useMutation({ mutationFn: () => signOut('/console/logout') })
  return (
    <>
      <div className="row">
        <SendButton sending={leave.isPending} onClick={() => leave.mutate()}>
          Sign out
        </SendButton>
      </div>
      {leave.error ? <Failed>{leave.error.message}</Failed> : null}
    </>
  )
}

/** One way in: its name, how it stands, and what can be done with it. */
const Way = ({ name, state, children }: { name: string; state: string; children: ReactNode }) => (
  <li>
    <strong>{name}</strong>
    <span className="row gap-8" style={{ flex: 1, justifyContent: 'flex-end' }}>
      <span className="muted">{state}</span>
      {children}
    </span>
  </li>
)

/**
 * An email and password for an account made with Discord or Google. The account
 * takes the address once its link is opened, which is where the password is
 * chosen (`/add-password/`), so nobody holds an address they cannot read.
 */
function AddEmail({ fresh, own }: { fresh: boolean; own: string }) {
  const [open, setOpen] = useState(
    () => fresh && new URLSearchParams(location.search).get('add') === 'email'
  )
  const [email, setEmail] = useState('')
  const needs = useMissing({
    'sign-in-email':
      !/^[^\s@]+@[^\s@]+$/.test(email.trim()) && 'Type an email address, like name@example.com.'
  })
  const send = useMutation({
    mutationFn: async (address: string) => {
      const response = await fetch('/auth/email/add/', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: address, to: '/account' })
      })
      if (response.ok) return
      const said = (await response.json().catch(() => null)) as { errorMessage?: string } | null
      throw new ApiError(
        response.status,
        said?.errorMessage ?? `Kith.town answered ${response.status}.`
      )
    }
  })
  const again = signInAgain(ADD_EMAIL, own)
  if (send.isSuccess)
    return (
      <p className="notice" role="status">
        Check {send.variables} for a link to choose your password. It works for an hour, in this
        browser.
      </p>
    )
  // Once open it stays: ten minutes going by must not take what is typed.
  if (!open)
    return (
      <div className="row">
        {fresh ? (
          <Button onClick={() => setOpen(true)}>Add email and password</Button>
        ) : (
          <Button href={again}>Add email and password</Button>
        )}
      </div>
    )
  return (
    <form
      className="stack gap-8 form"
      noValidate
      onSubmit={e => {
        e.preventDefault()
        if (needs.ready()) send.mutate(email.trim())
      }}
    >
      <div className="field" style={{ maxWidth: 360 }}>
        <label htmlFor="sign-in-email">Email</label>
        <input
          id="sign-in-email"
          type="email"
          autoComplete="email"
          maxLength={254}
          {...needs.mark('sign-in-email', 'sign-in-email-hint')}
          value={email}
          onChange={e => setEmail(e.currentTarget.value)}
        />
        {needs.say('sign-in-email')}
      </div>
      <p className="muted small" id="sign-in-email-hint">
        We’ll email you a link to choose a password.
      </p>
      <div className="row">
        <SubmitButton variant="primary" sending={send.isPending}>
          Send the link
        </SubmitButton>
        <Button variant="quiet" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
      {send.error ? (
        <Failed>
          {send.error.message}{' '}
          {send.error instanceof ApiError && send.error.status === 403 ? (
            <a href={again}>Sign in</a>
          ) : null}
        </Failed>
      ) : null}
    </form>
  )
}

/** The kit's word on a Google just linked (`LINKED_COOKIE`), for a minute. */
const LINKED = 'kith_linked'

/** What linking Google or Discord came to, read once as it brings somebody back. */
function useCameBack(): { ok: boolean; text: string; merge?: boolean } | null {
  const [came] = useState(() => {
    if (new URLSearchParams(location.search).get('attached') === 'discord')
      return { ok: true, text: 'Discord is linked. It signs you in from now on too.' }
    const outcome = document.cookie
      .split('; ')
      .find(pair => pair.startsWith(`${LINKED}=`))
      ?.slice(LINKED.length + 1)
    if (!outcome) return null
    if (outcome === 'attached' || outcome === 'already')
      return { ok: true, text: 'Google is linked. It signs you in from now on too.' }
    if (outcome === 'taken')
      return {
        ok: false,
        merge: true,
        text: 'That Google already has a Kith.town account of its own.'
      }
    if (outcome === 'has-other')
      return { ok: false, text: 'This account already has another Google linked.' }
    if (outcome === 'stale' || outcome === 'signed-out')
      return { ok: false, text: 'Your sign-in ended on the way. Link Google again.' }
    return { ok: false, text: 'Google wasn’t linked. Try again.' }
  })
  useEffect(() => {
    // biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is not in every browser.
    document.cookie = `${LINKED}=; Path=/; Max-Age=0`
    const url = new URL(location.href)
    if (!url.searchParams.has('attached')) return
    url.searchParams.delete('attached')
    history.replaceState(history.state, '', url.pathname + url.search + url.hash)
  }, [])
  return came
}

/** Kith's own Discord sign-in, which links and brings back here (after signing in again, if need be). */
const LINK_DISCORD = `/console/login?attach=1&to=${encodeURIComponent('/account')}`

/**
 * When Kith already knew the Discord being linked as somebody, it offers to
 * merge the two into one person (`/console/me/merge`); not now leaves both as
 * they are.
 */
function MergeOffer() {
  const client = useQueryClient()
  const params = new URLSearchParams(location.search)
  const offered = params.get('merge') === 'discord'
  const offer = useQuery({
    queryKey: ['merge-offer'],
    queryFn: () =>
      api<{ offer: { name: string; username: string | null } | null }>('/console/me/merge'),
    enabled: offered
  })
  const answer = useMutation({
    mutationFn: (merge: boolean) =>
      api<{ merged: boolean }>('/console/me/merge', {
        method: 'POST',
        body: { merge }
      }),
    onSuccess: () => {
      history.replaceState(null, '', location.pathname)
      void client.invalidateQueries()
    }
  })
  if (offered && offer.data?.offer)
    return (
      <div className="notice stack gap-8">
        <p>
          Kith.town already knows that Discord as <strong>{offer.data.offer.name}</strong>
          {offer.data.offer.username ? ` (@${offer.data.offer.username})` : ''}, with campaigns and
          answers of its own. Merge them with this account into one person?
        </p>
        <p>
          Merging happens on Kith.town only. If both have characters on SalvageUnion.io or
          Duality.town, they stay in two accounts there: Discord opens one, and your email or Google
          the other.
        </p>
        <div className="row">
          <SendButton
            variant="primary"
            sending={answer.isPending}
            onClick={() => answer.mutate(true)}
          >
            Merge into one
          </SendButton>
          <SendButton sending={answer.isPending} onClick={() => answer.mutate(false)}>
            Not now
          </SendButton>
        </div>
        <p className="muted small">Not now keeps both as they are; link Discord again any time.</p>
        {answer.error ? <Failed>{answer.error.message}</Failed> : null}
      </div>
    )
  if (answer.data && !answer.data.merged)
    return <p className="muted">Kept apart. Link Discord again any time.</p>
  if (offered && offer.data)
    return <p className="notice">That offer ran out. Link Discord again.</p>
  return (
    <p className="muted small">
      Kith.town works without Discord. Link it to see your campaigns’ Discord servers and be
      mentioned in their channels.
    </p>
  )
}
