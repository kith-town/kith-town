// The sign-in routes `<st-sign-in>` calls (`../kith/sign-in`, which publishes them).

/** The sign-in routes it calls, each a path on this site. */
export interface SignInPaths {
  readonly discord: string
  readonly google: string
  readonly passwordSignIn: string
  readonly signUp: string
  readonly forgotPassword: string
  readonly resetPassword: string
  readonly verifyEmail: string
  readonly addPassword: string
}

/** `createAuth`'s own paths, which a site keeps unless it moved them. */
export const SIGN_IN_PATHS: SignInPaths = {
  discord: '/auth/sign-in/',
  google: '/auth/google/sign-in/',
  passwordSignIn: '/auth/password/sign-in/',
  signUp: '/auth/sign-up/',
  forgotPassword: '/auth/password/forgot/',
  resetPassword: '/auth/password/reset/',
  verifyEmail: '/auth/email/verify/',
  addPassword: '/auth/password/add/'
}
