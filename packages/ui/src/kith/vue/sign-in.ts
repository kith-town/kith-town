// <SignIn>: <st-sign-in> for Vue. Props are the element's properties; listen with `@st-…`.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrapVue } from '../../internal/vue'
import type { VueWrapper } from '../../internal/vue'
import type { SignInPaths, SignInView } from '../sign-in'
import '../sign-in'

export type SignInProps = {
  readonly view?: SignInView | undefined
  readonly methods?: string | undefined
  readonly site?: string | undefined
  /** Whose account this is, where it is not this site's own: `Kith.town`. */
  readonly account?: string | undefined
  readonly sites?: Readonly<Record<string, string>> | undefined
  readonly to?: string | undefined
  readonly token?: string | undefined
  readonly signInHref?: string | undefined
  readonly signUpHref?: string | undefined
  readonly forgotHref?: string | undefined
  readonly cookiePrefix?: string | undefined
  readonly paths?: Partial<SignInPaths> | undefined
}

export const SignIn: VueWrapper<SignInProps> = wrapVue<SignInProps>('StSignIn', 'st-sign-in', [
  'view',
  'methods',
  'site',
  'account',
  'sites',
  'to',
  'token',
  'signInHref',
  'signUpHref',
  'forgotHref',
  'cookiePrefix',
  'paths'
])
