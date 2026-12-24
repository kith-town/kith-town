import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { SignIn, type SignInView } from '@kithtown/ui/kith/react/sign-in'
import { useHome } from '../campaign.ts'
import { signInQuery, wayTo } from '../signin.ts'
import { usePageTitle } from '../title.ts'
import { Header } from '../components/Header.tsx'
import { Stage } from '../components/Stage.tsx'
import '@kithtown/ui/kith/sign-in.css'
import { HAND_OFF_SITE_NAMES } from '../../../src/hand-off-sites.ts'

/** The confirm-your-address page (`EMAIL_PAGES.verify` in src/console/hand-off.ts). */
const VERIFY_PAGE = /^\/verify-email\/?(?:\?|$)/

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
  // The form is the way in, so the header offers no other; a reset or a confirmed address still needs it.
  const wayIn = view !== 'sign-in' && view !== 'sign-up'
  const purpose = usePurpose(!wayIn)
  usePageTitle(purpose.heading)
  if (methods.isPending || purpose.waiting) return <Framed wayIn={wayIn} busy />
  // Signing in again to change how they sign in (Account): by a way in the account
  // has already, never the one being linked, which would be somebody else.
  const to = signInQuery('to') ?? ''
  const linking = to.startsWith('/console/login')
    ? 'discord'
    : to.startsWith('/console/link/google')
      ? 'google'
      : undefined
  const own = signInQuery('with')?.split(' ')
  const all = methods.data ?? 'email discord'
  const offered =
    all
      .split(' ')
      .filter(method => method !== linking && (!own || own.includes(method)))
      .join(' ') || all
  return (
    <Framed wayIn={wayIn}>
      <SignIn
        view={view}
        methods={offered}
        site="Kith.town"
        heading={purpose.heading}
        reason={own || linking ? 'Sign in again to change how you sign in.' : purpose.reason}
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
          if (VERIFY_PAGE.test(event.detail.to)) return
          event.preventDefault()
          window.location.assign(`/signed-in/?${new URLSearchParams({ to: event.detail.to })}`)
        }}
      />
    </Framed>
  )
}

/** What signing in is on the way to, when it is something: said over the form. */
function usePurpose(asks: boolean): { heading?: string; reason?: string; waiting?: boolean } {
  // A game site's own sign-in says its own.
  const way = asks && signInQuery('site') === null ? wayTo(signInQuery('to')) : null
  const slug = way && 'campaign' in way ? way.campaign : undefined
  const home = useHome(slug ?? '', slug !== undefined)
  if (!way) return {}
  if ('run' in way)
    return { heading: 'Run a campaign', reason: 'Create an account or sign in. It’s free.' }
  if (home.isPending) return { waiting: true }
  const listing = home.data?.home.listing
  if (!listing) return {}
  const gm = listing.lead?.name ?? 'its GM'
  return way.action === 'in'
    ? {
        heading: `Join ${listing.name}`,
        reason: `Create an account or sign in, and Kith.town asks ${gm} for you.`
      }
    : {
        heading: `Interested in ${listing.name}?`,
        reason: `Create an account or sign in, and Kith.town lets ${gm} know.`
      }
}

/** The site header over the form, as on every page. */
function Framed({
  wayIn,
  busy = false,
  children
}: {
  wayIn: boolean
  busy?: boolean
  children?: ReactNode
}) {
  return (
    <>
      <Header wayIn={wayIn} />
      <Stage busy={busy}>{children}</Stage>
    </>
  )
}
