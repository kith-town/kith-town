import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { SITE_ORIGINS } from '../../../src/origins.ts'
import { api } from '../api.ts'
import { clearDrafts } from '../drafts.ts'
import { leaveFarewell } from '../farewell.ts'
import { SendButton } from './SendButton.tsx'
import { useOpening } from '../opening.ts'

/**
 * The two ways to leave Kith.town, each saying what goes before it is pressed:
 * Delete my account, which switches it off and can be undone by signing in
 * again, and Delete my data, which erases and can't be.
 */
export function LeaveKith({
  discord,
  off = false
}: {
  discord: boolean
  /** Switched off already: only erasing is left. */
  off?: boolean
}) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const [asking, setAsking] = useState<'off' | 'delete' | null>(null)
  const { opener, opened } = useOpening(asking)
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
  const keep = <Button onClick={() => setAsking(null)}>Keep it</Button>
  return (
    <>
      {asking === null ? (
        <div className="row">
          {off ? null : (
            <Button ref={opener('off')} onClick={() => setAsking('off')}>
              Delete my account
            </Button>
          )}
          <Button ref={opener('delete')} onClick={() => setAsking('delete')}>
            Delete my data
          </Button>
        </div>
      ) : null}
      {asking === 'off' ? (
        <div ref={opened} className="stack" style={{ gap: 8 }}>
          <p style={{ margin: 0 }}>
            <strong>Delete your Kith.town account?</strong> You are signed out everywhere on
            Kith.town, its emails and DMs stop, and the campaigns only you run disappear for
            everybody, there and on SalvageUnion.io and Duality.town. Your accounts and characters
            on those sites stay as they are. You stay on the roster of the campaigns you play in
            until their GM takes you off, and their GMs are told. Nothing is erased: sign in to
            Kith.town again and it all comes back.
          </p>
          <div className="row">
            <SendButton
              variant="danger"
              sending={leave.isPending}
              onClick={() => leave.mutate('off')}
            >
              Yes, delete my account
            </SendButton>
            {keep}
          </div>
        </div>
      ) : null}
      {asking === 'delete' ? (
        <div ref={opened} className="stack" style={{ gap: 8 }}>
          <p style={{ margin: 0 }}>
            <strong>Delete everything Kith.town holds about you?</strong> It can’t be undone. Your
            SalvageUnion.io and Duality.town accounts are not deleted,{' '}
            {discord
              ? 'but only the Discord you sign in with now opens them afterwards.'
              : 'but nothing will open them afterwards: this account is how you sign in to them, and signing up again starts new, empty ones.'}{' '}
            Download or delete what you have there first,{' '}
            {off ? (
              // Not on the Account page: signing in to open it would switch this account back on.
              <>
                in your settings on{' '}
                <a href={`${SITE_ORIGINS.salvageunion}/build/settings`}>SalvageUnion.io</a> and{' '}
                <a href={`${SITE_ORIGINS['duality-town']}/account/`}>Duality.town</a>.
              </>
            ) : (
              <>
                under <a href="/account#site-accounts">Your game site accounts</a>.
              </>
            )}
          </p>
          <div className="row">
            <SendButton
              variant="danger"
              sending={leave.isPending}
              onClick={() => leave.mutate('delete')}
            >
              Yes, delete everything Kith.town holds about me
            </SendButton>
            {keep}
          </div>
        </div>
      ) : null}
      {leave.error ? <p className="notice error">{leave.error.message}</p> : null}
    </>
  )
}
