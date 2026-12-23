import { ApiError } from '../api.ts'
import { signInHref } from '../signin.ts'

/** Why something wasn't saved, with the way back in when they were signed out meanwhile. */
export function Refused({ error }: { error: Error }) {
  return error instanceof ApiError && error.status === 401 ? (
    <>
      You’ve been signed out. <a href={signInHref()}>Sign in</a>
    </>
  ) : (
    error.message
  )
}
