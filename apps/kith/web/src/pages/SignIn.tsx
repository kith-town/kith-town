import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { SignIn, type SignInView } from '@kithtown/ui/kith/react/sign-in'
import { Header } from '../components/Header.tsx'
import '@kithtown/ui/kith/sign-in.css'
import { HAND_OFF_SITE_NAMES } from '../../../src/hand-off-sites.ts'

/** The confirm-your-address page (`EMAIL_PAGES.verify` in src/console/hand-off.ts). */
const VERIFY_PAGE = '/verify-email/'

/**
 * Kith's sign-in pages: the kit's shared one (`<st-sign-in>`), the same on
 * every site. Email and password make a Kith account without Discord; Discord
 * stays Kith's own sign-in (`/console/login`, which reads `to`).
 */
export function SignInPage({ view }: { view: SignInView }) {
  // Google once its client is set (`/auth/methods/`); email and Discord until then.
  const methods = useQuery({
    queryKey: ['sign-in-methods'],
    queryFn: async () => {
      const response = await fetch('/auth/methods/')
      return response.ok ? ((await response.json()) as { methods: string }).methods : null
    },
    staleTime: Number.POSITIVE_INFINITY
  })
  if (methods.isPending) return <Framed busy />
  // Signing in again to attach Discord (Account): by the account's own way in,
  // never Discord itself, which would be somebody else.
  const attaching = (new URLSearchParams(window.location.search).get('to') ?? '').startsWith(
    '/console/login'
  )
  const offered = methods.data ?? 'email discord'
  return (
    <Framed>
      <SignIn
        view={view}
        methods={
          attaching
            ? offered
                .split(' ')
                .filter(method => method !== 'discord')
                .join(' ')
            : offered
        }
        site="Kith.town"
        // Come from a game site (`?site=`), the page reads as that game's.
        sites={HAND_OFF_SITE_NAMES}
        signInHref="/sign-in/"
        signUpHref="/sign-up/"
        forgotHref="/forgot-password/"
        paths={{ discord: '/console/login' }}
        onStSignedIn={event => {
          // An account by email is nobody on Kith.town, and gets no game site
          // pass, until its address is confirmed: every sign-in goes by its
          // page, which waits for that, or goes straight on.
          // Confirming the address is where its page goes once signed in.
          if (event.detail.to.startsWith(VERIFY_PAGE)) return
          event.preventDefault()
          window.location.assign(`/signed-in/?${new URLSearchParams({ to: event.detail.to })}`)
        }}
      />
    </Framed>
  )
}

/** The site header over the form, as on every page. */
function Framed({ busy = false, children }: { busy?: boolean; children?: ReactNode }) {
  return (
    <>
      <Header />
      <main className="page" aria-busy={busy}>
        {children}
      </main>
    </>
  )
}
