import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@kithtown/ui/react/button'
import { sitePathOf } from '@kithtown/ui/kith/sign-in'
import { useState } from 'react'
import { useMe } from '../api.ts'
import { LeaveKith } from '../components/LeaveKith.tsx'
import { Header } from '../components/Header.tsx'
import { clearDrafts } from '../drafts.ts'
import { signOut } from '../sign-out.ts'
import { SendButton } from '../components/SendButton.tsx'
import { Failed, Unloaded } from '../components/Notice.tsx'

/** The kit's `GET /auth/session/` (`SessionAnswer` in @kithtown/worker/auth), the fields read. */
interface Session {
  /** Their Discord id, or `account:<id>` for an account with none (the stand-in). */
  person: string
  name: string | null
  email?: string
  emailVerified?: boolean
}

async function post(path: string, body: unknown = {}): Promise<Response> {
  return fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  })
}

/**
 * An account made with an email address or Google: who it is, confirming the
 * address, signing out and deleting it. It signs its holder in to the game
 * sites (Sign in with Kith) and is a person on Kith.town once confirmed.
 */
export function SignedIn() {
  return (
    <>
      <Header />
      <SignedInBody />
    </>
  )
}

function SignedInBody() {
  const client = useQueryClient()
  const me = useMe()
  const leave = useMutation({ mutationFn: () => signOut('/auth/sign-out/') })
  const session = useQuery({
    queryKey: ['auth-session'],
    queryFn: async () => {
      const response = await fetch('/auth/session/')
      if (response.status === 401) return null
      if (!response.ok) throw new Error(`Kith.town answered ${response.status}.`)
      return (await response.json()) as Session
    }
  })
  const [note, setNote] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  const [checking, setChecking] = useState(false)
  /** Confirmed since, the page goes on by itself; if not, that is said. */
  const check = async () => {
    setNote(null)
    setChecking(true)
    const { data, error } = await session.refetch()
    setChecking(false)
    if (error) setNote(error.message)
    else if (data && data.emailVerified !== true)
      setNote('Not confirmed yet. Look for our email, and check your spam folder.')
    else void client.invalidateQueries()
  }

  const say = async (response: Response, ok: string) => {
    if (response.ok) return setNote(ok)
    const answer = (await response.json().catch(() => null)) as { errorMessage?: string } | null
    setNote(answer?.errorMessage ?? `Kith.town answered ${response.status}.`)
  }

  // One read before stands while a later read fails.
  if (session.data === undefined && session.errorUpdateCount > 0)
    return (
      <main className="page">
        <Unloaded what="Your sign-in" query={session} />
      </main>
    )
  if (session.isPending) return <main className="page" aria-busy="true" />
  if (!session.data)
    return (
      <main className="page">
        <h1>Signed out</h1>
        <p>
          <a href="/sign-in/">Sign in</a>
        </p>
      </main>
    )
  const who = session.data
  // Somebody Kith.town knows, whose account can be switched off and on again.
  // One not confirmed yet has nothing here to come back to: it is just deleted.
  const confirmed = !who.email || who.emailVerified === true || !who.person.startsWith('account:')
  // Signed in to the game sites alone: their Kith.town account is switched off.
  const off = confirmed && me.data?.signedIn === false
  // Where a game site's sign-in resumes once the address is confirmed.
  const to = sitePathOf(new URLSearchParams(window.location.search).get('to'))
  // As the server's rule (`unconfirmedSession`): only an account without a
  // Discord of its own waits on its address.
  const waiting =
    to !== null &&
    who.person.startsWith('account:') &&
    who.email !== undefined &&
    who.emailVerified !== true
  if (to !== null && !waiting) {
    window.location.replace(to)
    return <main className="page" aria-busy="true" />
  }
  return (
    <main className="page">
      <h1>{waiting ? 'Check your email' : `Signed in${who.name ? ` as ${who.name}` : ''}`}</h1>
      {waiting ? (
        <>
          <p>
            Open the link we sent to {who.email}. Then come back here and you’ll go straight on.
          </p>
          <p>
            <Button variant="primary" disabled={checking} onClick={() => void check()}>
              I’ve confirmed it
            </Button>
          </p>
        </>
      ) : null}
      {off ? (
        <p className="notice" role="status">
          Your Kith.town account is deactivated. To bring it back, sign out, then sign in to
          Kith.town.
        </p>
      ) : null}
      {waiting ? null : (
        <>
          <p>
            This Kith.town account signs you in to SalvageUnion.io and Duality.town: press Sign in
            there.
          </p>
          {who.email ? (
            <p>
              {who.email}
              {who.emailVerified
                ? ' (confirmed)'
                : ' is not confirmed yet: open the link we emailed you.'}
            </p>
          ) : null}
        </>
      )}
      {who.email && !who.emailVerified ? (
        <Button
          variant="secondary"
          onClick={async () =>
            say(await post('/auth/password/change/', { resend: true }), 'Sent: check your inbox.')
          }
        >
          Send the link again
        </Button>
      ) : null}
      <p>
        <SendButton variant="secondary" sending={leave.isPending} onClick={() => leave.mutate()}>
          Sign out
        </SendButton>
      </p>
      {leave.error ? <Failed>{leave.error.message}</Failed> : null}
      {waiting ? null : (
        <p>
          <Button variant="secondary" href="/auth/export-account/">
            Download my data
          </Button>
        </p>
      )}
      {confirmed ? (
        <LeaveKith discord={!who.person.startsWith('account:')} off={off} />
      ) : deleting ? (
        <p>
          Delete this account? You can no longer sign in with it anywhere. What you made on a game
          site stays there until you delete it on that site.{' '}
          <Button
            variant="danger"
            onClick={async () => {
              const response = await post('/auth/delete-account/')
              if (response.ok) {
                clearDrafts()
                return window.location.assign('/')
              }
              await say(response, '')
            }}
          >
            Delete account
          </Button>{' '}
          <Button variant="secondary" onClick={() => setDeleting(false)}>
            Keep my account
          </Button>
        </p>
      ) : (
        <p>
          <Button variant="secondary" onClick={() => setDeleting(true)}>
            Delete this account
          </Button>
        </p>
      )}
      {note ? (
        <p className="notice" role="status">
          {note}
        </p>
      ) : null}
    </main>
  )
}
