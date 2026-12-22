import { Button } from '@kithtown/ui/react/button'
import { signInHref } from '../signin.ts'

/**
 * A game's address opened signed out, when it is not public. The same words
 * whether a game is there or not, so nobody learns of one by trying addresses.
 */
export function MembersOnly() {
  return (
    <main className="page">
      <h1>Sign in to see this</h1>
      <p className="muted">
        If there is a campaign here, only its players can open it. Sign in and you come straight
        back.
      </p>
      <div className="row">
        <Button variant="primary" href={signInHref()}>
          Sign in
        </Button>{' '}
        <Button variant="secondary" href="/">
          Go to the front page
        </Button>
      </div>
    </main>
  )
}
