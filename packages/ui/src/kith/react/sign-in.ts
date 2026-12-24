// <SignIn>: <st-sign-in> for React. Props are the element's properties; see ../sign-in.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../../internal/react'
import type { Wrapper } from '../../internal/react'
import type { SignInPaths, SignInView } from '../sign-in'
import '../sign-in'

export type { SignInMethod, SignInPaths, SignInView } from '../sign-in'

export interface SignInProps {
  readonly view?: SignInView | undefined
  readonly methods?: string | undefined
  readonly site?: string | undefined
  /** Whose account this is, where it is not this site's own: `Kith.town`. */
  readonly account?: string | undefined
  /** What the page is for, in place of "Sign in to …": making an account and signing in then stand side by side. */
  readonly heading?: string | undefined
  /** Why somebody was sent here, above the form. */
  readonly reason?: string | undefined
  readonly sites?: Readonly<Record<string, string>> | undefined
  readonly to?: string | undefined
  readonly token?: string | undefined
  readonly signInHref?: string | undefined
  readonly signUpHref?: string | undefined
  readonly forgotHref?: string | undefined
  readonly cookiePrefix?: string | undefined
  readonly paths?: Partial<SignInPaths> | undefined
  /** Before it goes to `to` after a sign-in; cancel it to go yourself. */
  readonly onStSignedIn?: ((event: CustomEvent<{ readonly to: string }>) => void) | undefined
}

export const SignIn: Wrapper<SignInProps> = wrap<SignInProps>('st-sign-in', {
  onStSignedIn: 'st-signed-in'
})
