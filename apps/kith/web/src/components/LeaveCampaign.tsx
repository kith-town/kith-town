import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '@kithtown/ui/react/button'
import { Confirm } from '@kithtown/ui/react/confirm'
import { type CampaignHome, api, useMe } from '../api.ts'

/**
 * A player gives up their own seat, asked once first: it goes here and on
 * every game site the campaign is linked to. Nothing for anybody without one,
 * once it has ended, or while it is forming, when its signup has a way out of its own.
 */
export function LeaveCampaign({ home }: { home: CampaignHome }) {
  const { listing, roster } = home
  const me = useMe().data
  const myId = me?.signedIn ? me.user.id : undefined
  // Whoever runs it may hold a signup from when they were a player: they have no seat to leave.
  const runs =
    myId !== undefined && roster.some(({ role, person }) => role === 'gm' && person?.id === myId)
  const forming = listing.state === 'FORMING'
  const signedUp = listing.mine === 'in' && !forming && !runs
  const seated = roster.some(seat => seat.mine && !(seat.signup && forming)) || signedUp
  if (!seated || listing.state === 'CONCLUDED') return null
  return <Leave id={listing.id} name={listing.name} />
}

function Leave({ id, name }: { id: string; name: string }) {
  const client = useQueryClient()
  const [asking, setAsking] = useState(false)
  const leave = useMutation({
    mutationFn: () =>
      api<{ ok: true }>(`/api/v1/campaigns/${encodeURIComponent(id)}/leave`, {
        method: 'POST',
        body: {}
      }),
    // Everything here is read as who they are at the table: all of it again.
    onSuccess: () => client.invalidateQueries()
  })
  return (
    <div className="panel-body stack" style={{ gap: 8 }}>
      <div className="row">
        <Button disabled={leave.isPending} onClick={() => setAsking(true)}>
          {leave.isPending ? 'Leaving…' : 'Leave this campaign'}
        </Button>
      </div>
      {leave.error ? (
        <p className="notice error" role="alert">
          {leave.error.message}
        </p>
      ) : null}
      <Confirm
        open={asking}
        heading={`Leave ${name}?`}
        message="You come off its roster here and on any game site it is linked to. To play again you need an invite."
        confirmLabel="Leave"
        cancelLabel="Stay"
        danger
        onStConfirm={() => {
          setAsking(false)
          leave.mutate()
        }}
        onStCancel={() => setAsking(false)}
      />
    </div>
  )
}
