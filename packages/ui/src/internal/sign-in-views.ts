// What <st-sign-in> can show, and each view's own words. Not a public entry.

/** What <st-sign-in> shows. */
export type SignInView = 'sign-in' | 'sign-up' | 'forgot' | 'reset' | 'verify' | 'add-password'

export const VIEWS: readonly SignInView[] = [
  'sign-in',
  'sign-up',
  'forgot',
  'reset',
  'verify',
  'add-password'
]

/** The views an emailed link opens, which need its token. */
export const FROM_EMAIL: readonly SignInView[] = ['reset', 'verify', 'add-password']

/** What it says under the form. */
export type Status = { readonly tone: 'error' | 'ok' | 'plain'; readonly text: string } | null

/** To somebody who came to such a page without its link. */
export const NO_TOKEN: Status = {
  tone: 'plain',
  text: 'This page opens from the link in your email.'
}

/** Of those, the ones for somebody signed in: signing in first comes back to finish. */
export const SIGNED_IN: readonly SignInView[] = ['verify', 'add-password']

/** The heading, naming the site it signs in to where one is known. */
export const viewHeading = (
  view: SignInView,
  place: string | undefined,
  verified: boolean
): string =>
  ({
    'sign-in': place ? `Sign in to ${place}` : 'Sign in',
    'sign-up': place ? `Create your ${place} account` : 'Create an account',
    forgot: 'Reset your password',
    reset: 'Choose a new password',
    verify: verified ? 'Email confirmed' : 'Confirming your email…',
    'add-password': 'Choose a password'
  })[view]

/** The form's button; `beside` another way in, signing in by email says so. */
export const submitWords = (view: SignInView, beside: boolean): string =>
  ({
    'sign-in': beside ? 'Sign in with email' : 'Sign in',
    'sign-up': 'Create account',
    forgot: 'Send the link',
    reset: 'Set password',
    verify: '',
    'add-password': 'Set password'
  })[view]
