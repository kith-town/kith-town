import { useId, useState, type ReactNode } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { Confirm } from '@kithtown/ui/react/confirm'
import { ApiError } from '../api.ts'
import { useServerParts } from '../places.ts'
import { useResetInvite, type useInviteLink } from '../roster.ts'
import { useCopy } from '../said.ts'
import { Failed, Unloaded } from './Notice.tsx'
import { SendButton } from './SendButton.tsx'
import { PersonPick } from './ServerPick.tsx'

/** The invite link in a box to copy it from, with its Copy button. */
function InviteLink({
  url,
  label,
  children
}: {
  url: string
  /** What stands over it, where no heading does. */
  label?: string
  children?: ReactNode
}) {
  const [copied, copy] = useCopy()
  const id = useId()
  return (
    <div className="field">
      {label ? <label htmlFor={id}>{label}</label> : null}
      <div className="row">
        <input
          id={id}
          className="feed-url"
          readOnly
          value={url}
          {...(label ? {} : { 'aria-label': 'Invite link' })}
          onFocus={e => e.currentTarget.select()}
        />
        <Button className="copy" onClick={() => copy(url)}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
        {children}
      </div>
    </div>
  )
}

/** Anybody in the server, found by name, once asked for. With no server, the invite link is how new people come in. */
export function AddMember({
  circleId,
  link,
  busy,
  add
}: {
  circleId: string | undefined
  /** Its invite link: a test campaign has none. */
  link: string | undefined
  busy: boolean
  add: (userId: string, done: () => void) => void
}) {
  const [open, setOpen] = useState(false)
  // New people come by the link; the box then finds only those in the circle's other campaigns.
  const byLink = useServerParts(circleId).data?.connected === false && link !== undefined
  return (
    <>
      <div className="row">
        <Button expanded={open} onClick={() => setOpen(now => !now)}>
          Add a player
        </Button>
      </div>
      {open ? (
        <>
          {link ? <InviteLink url={link} label="Send them the invite link" /> : null}
          <PersonPick
            circleId={circleId}
            id="add-member"
            label={byLink ? 'Or add somebody from your other campaigns' : 'Who?'}
            action="Add"
            otherwise={
              link
                ? 'Send them the invite link instead.'
                : 'They need to join your Discord server, or another of its campaigns, first.'
            }
            busy={busy}
            onPick={add}
          />
        </>
      ) : null}
    </>
  )
}

/** A campaign Kith.town doesn't run, or a test one, has no invite link. */
export const refusesLink = (error: unknown) => error instanceof ApiError && error.status === 409

/**
 * The table's invite link: whoever opens it, signed in, takes a player's seat.
 * A new link stops the old
 * one; nobody seated leaves.
 */
export function InvitePanel({ id, link }: { id: string; link: ReturnType<typeof useInviteLink> }) {
  const reset = useResetInvite(id)
  const [replacing, setReplacing] = useState(false)
  // A table Kith doesn't run, or a test table, has no link: no panel either.
  if (refusesLink(link.error)) return null
  return (
    <section className="panel" id="invite">
      <h2 className="panel-head label">Invite link</h2>
      <div className="panel-body stack gap-8">
        <Unloaded what="The invite link" query={link} />
        {reset.isError ? <Failed>{reset.error.message}</Failed> : null}
        {link.data ? (
          <>
            <InviteLink url={link.data.url}>
              <SendButton sending={reset.isPending} onClick={() => setReplacing(true)}>
                New link
              </SendButton>
            </InviteLink>
            <p className="muted small">
              Anyone who opens this and signs in joins as a player, here and on the linked game
              site.
            </p>
            <p className="muted" role="status">
              {reset.isSuccess ? 'This is the new link. The old one has stopped working.' : ''}
            </p>
          </>
        ) : null}
      </div>
      <Confirm
        open={replacing}
        heading="Make a new invite link?"
        message="The old link stops working. Nobody already in the campaign leaves."
        confirmLabel="Make a new link"
        cancelLabel="Cancel"
        onStConfirm={() => {
          setReplacing(false)
          reset.mutate()
        }}
        onStCancel={() => setReplacing(false)}
      />
    </section>
  )
}
