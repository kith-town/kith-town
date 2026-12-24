import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Confirm } from '@kithtown/ui/react/confirm'
import { SITE_ORIGINS } from '../../../src/origins.ts'
import { api } from '../api.ts'
import { clearDrafts } from '../drafts.ts'
import { leaveFarewell } from '../farewell.ts'
import { SendButton } from './SendButton.tsx'
import { Failed } from './Notice.tsx'

/**
 * The two ways to leave Kith.town, each saying what goes before it is pressed:
 * Deactivate account, which can be undone by signing in again, and Delete
 * account permanently, which erases and can't be.
 */
export function LeaveKith({
  discord,
  off = false,
  onAccount = false
}: {
  discord: boolean
  /** Deactivated already: only erasing is left. */
  off?: boolean
  /** On the Account page, which lists the game site accounts itself. */
  onAccount?: boolean
}) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const [asking, setAsking] = useState<'off' | 'delete' | null>(null)
  const leave = useMutation({
    mutationFn: (how: 'off' | 'delete') =>
      api<{ said: string }>(`/console/me/${how}`, { method: 'POST' }),
    // The front page shows what was done, once everything reads signed out.
    onSuccess: async data => {
      clearDrafts()
      leaveFarewell(data.said)
      await client.invalidateQueries()
      await navigate({ to: '/' })
    }
  })
  const answer = (how: 'off' | 'delete') => {
    setAsking(null)
    leave.mutate(how)
  }
  return (
    <div className="stack" style={{ gap: 16 }}>
      {off ? null : (
        <div className="leave-row">
          <div>
            <strong>Deactivate account</strong>
            <p className="muted">
              Hides you and stops every message. Nothing is erased. Signing in again brings it back.
            </p>
          </div>
          <SendButton
            label="Deactivate account"
            sending={leave.isPending}
            onClick={() => setAsking('off')}
          >
            Deactivate
          </SendButton>
        </div>
      )}
      <div className="leave-row">
        <div>
          <strong>Delete account permanently</strong>
          <p className="muted">
            Erases your account and answers. This can’t be undone. Your game site accounts and
            characters stay.
          </p>
        </div>
        <SendButton variant="danger" sending={leave.isPending} onClick={() => setAsking('delete')}>
          Delete permanently
        </SendButton>
      </div>
      {leave.error ? <Failed>{leave.error.message}</Failed> : null}
      <Confirm
        open={asking === 'off'}
        heading="Deactivate your Kith.town account?"
        confirmLabel="Deactivate account"
        cancelLabel="Keep my account"
        danger
        onStConfirm={() => answer('off')}
        onStCancel={() => setAsking(null)}
      >
        <p>
          You are signed out everywhere on Kith.town, its emails and DMs stop, and the campaigns
          only you run are hidden from everybody, here and on SalvageUnion.io and Duality.town. Your
          accounts and characters on those sites stay as they are.
        </p>
        <p style={{ marginTop: 12 }}>
          You stay on the roster of the campaigns you play in until their GM takes you off, and
          their GMs are told. Sign in to Kith.town again and it all comes back.
        </p>
      </Confirm>
      <Confirm
        open={asking === 'delete'}
        heading="Delete your Kith.town account permanently?"
        confirmLabel="Delete permanently"
        cancelLabel="Keep my account"
        danger
        onStConfirm={() => answer('delete')}
        onStCancel={() => setAsking(null)}
      >
        <p>
          Everything Kith.town holds about you is erased. This can’t be undone. Your SalvageUnion.io
          and Duality.town accounts are not deleted,{' '}
          {discord
            ? 'but only the Discord you sign in with now opens them afterwards.'
            : 'but nothing will open them afterwards: this account is how you sign in to them, and signing up again starts new, empty ones.'}
        </p>
        <p style={{ marginTop: 12 }}>
          Download or delete what you have there first,{' '}
          {off ? (
            // Not on the Account page: signing in to open it would switch this account back on.
            <>
              in your settings on{' '}
              <a href={`${SITE_ORIGINS.salvageunion}/build/settings`}>SalvageUnion.io</a> and{' '}
              <a href={`${SITE_ORIGINS['duality-town']}/account/`}>Duality.town</a>.
            </>
          ) : onAccount ? (
            'under “Your game site accounts” on this page.'
          ) : (
            <>
              under <a href="/account#site-accounts">Your game site accounts</a>.
            </>
          )}
        </p>
      </Confirm>
    </div>
  )
}
