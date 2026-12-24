import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@kithtown/ui/react/button'
import { Confirm } from '@kithtown/ui/react/confirm'
import { type SignInMethod as Method, useSignIns } from '../account.ts'
import { ApiError, api } from '../api.ts'
import { SendButton } from './SendButton.tsx'
import { Failed } from './Notice.tsx'

/**
 * Attach Discord, for an account born by email or Google: Kith's own Discord
 * sign-in, which brings back here. When Kith already knew that Discord as
 * somebody, it offers to merge the two into one person (`/console/me/merge`);
 * not now leaves both as they are.
 */
export function AttachDiscord() {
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
  const href = `/console/login?attach=1&to=${encodeURIComponent('/account')}`
  return (
    <section className="panel">
      <h2 className="panel-head label">Discord</h2>
      <div className="panel-body stack" style={{ gap: 8 }}>
        {offered && offer.data?.offer ? (
          <>
            <p>
              Kith.town already knows that Discord as <strong>{offer.data.offer.name}</strong>
              {offer.data.offer.username ? ` (@${offer.data.offer.username})` : ''}, with campaigns
              and answers of its own. Merge them with this account into one person?
            </p>
            <p>
              Merging happens on Kith.town only. If both have characters on SalvageUnion.io or
              Duality.town, they stay in two accounts there: Discord opens one, and your email or
              Google the other.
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
            <p className="muted" style={{ fontSize: 13 }}>
              Not now keeps both as they are; attach Discord again any time.
            </p>
          </>
        ) : (
          <>
            {offered && offer.data && !offer.data.offer ? (
              <p className="notice">That offer ran out. Attach Discord again.</p>
            ) : null}
            <p className="muted">
              Kith.town works without Discord. Attach it to see your campaigns' Discord servers, be
              mentioned in their channels and sign in with it too.
            </p>
            <div className="row">
              <Button href={href}>Attach Discord</Button>
            </div>
          </>
        )}
        {answer.data && !answer.data.merged ? (
          <p className="muted">Kept apart. Attach Discord again any time.</p>
        ) : null}
        {answer.error ? <Failed>{answer.error.message}</Failed> : null}
      </div>
    </section>
  )
}

const NAMES: Record<Method, string> = { discord: 'Discord', google: 'Google' }

/**
 * The Discord or Google attached beside another way in, each with a button
 * that takes it off: resetting a password leaves them on. Somebody signed in
 * with their attached Discord is told where to do it.
 */
export function AttachedSignIns() {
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
  if (!signIns.data) return null
  const { attached, elsewhere } = signIns.data
  if (attached.length === 0 && !elsewhere && !detach.isSuccess) return null
  const again = `/sign-in/?to=${encodeURIComponent('/account')}`
  return (
    <section className="panel">
      <h2 className="panel-head label">Other ways you sign in</h2>
      <div className="panel-body stack" style={{ gap: 8 }}>
        {elsewhere ? (
          <p className="muted">
            You’re signed in with your attached Discord. To change how you sign in,{' '}
            <a href={again}>sign in with your email or Google</a>.
          </p>
        ) : null}
        {attached.map(method => (
          <div className="row" key={method}>
            <span>{NAMES[method]} signs you in too.</span>
            <SendButton
              variant="quiet"
              sending={detach.isPending}
              onClick={() => setAsking(method)}
            >
              Take {NAMES[method]} off
            </SendButton>
          </div>
        ))}
        {attached.length > 0 ? (
          <p className="muted" style={{ fontSize: 13 }}>
            A new password leaves these on. Take off any you don’t recognize.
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
      </div>
      <Confirm
        open={asking !== null}
        heading={`Take ${asking ? NAMES[asking] : 'it'} off?`}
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
