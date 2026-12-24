import { useState, type FormEvent } from 'react'
import { useInterestClaim, type Listing } from '../api.ts'
import { GetJarvis } from './GetJarvis.tsx'
import { useMissing } from '../missing.tsx'
import { SubmitButton } from './SubmitButton.tsx'

/**
 * The fallback for somebody who fell off Discord sign-in: leave your Discord
 * username and be down as Interested. It's unconfirmed until you sign in with
 * that name (or Kith finds you in the server under it), and whoever runs the
 * game is told either way.
 */
export function InterestByName({ listing }: { listing: Pick<Listing, 'kind' | 'id'> }) {
  const claim = useInterestClaim(listing)
  const [name, setName] = useState('')
  const field = `interest-${listing.kind}-${listing.id}`
  const needs = useMissing({ [field]: !name.trim() && 'Type your Discord username.' })

  if (claim.isSuccess) {
    return (
      <p className="notice interest-by-name">
        Thanks, @{claim.data.username}. You’re down as Interested, and the GM has been told. Sign in
        any time to make it official.
      </p>
    )
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (needs.ready()) claim.mutate(name)
  }

  return (
    <form className="notice interest-by-name" onSubmit={submit}>
      <label htmlFor={field}>
        Didn’t finish signing in? Leave your Discord username and we’ll mark you Interested.
      </label>
      <div className="interest-by-name-row">
        <input
          id={field}
          {...needs.mark(field)}
          type="text"
          inputMode="text"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="your_discord_name"
          maxLength={33}
          value={name}
          onChange={event => setName(event.target.value)}
        />
        <SubmitButton sending={claim.isPending}>Mark me</SubmitButton>
      </div>
      {needs.say(field)}
      {claim.error ? (
        <>
          <p className="error-text">{claim.error.message}</p>
          <GetJarvis />
        </>
      ) : null}
    </form>
  )
}
