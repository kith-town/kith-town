import { CatchBoundary, type ErrorComponentProps, Link } from '@tanstack/react-router'
import { useEffect } from 'react'
import { Header } from '../components/Header.tsx'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { NobodyHere } from '../components/Stage.tsx'
import { useMe } from '../api.ts'
import { captureException } from '../observability.ts'
import { usePageTitle } from '../title.ts'

/** A wrong address, under the site header like any other page. */
export function NotFoundPage() {
  usePageTitle('Page not found')
  const signedIn = useMe().data?.signedIn === true
  return (
    <>
      <Header />
      <NobodyHere title="Nobody’s at this table.">
        <p className="muted">
          The page you followed has moved, or never was.
          {signedIn ? ' Your campaigns are where you left them.' : ''}
        </p>
        <Link to="/" className="btn primary">
          Back to Kith.town
        </Link>
        <GetJarvis />
      </NobodyHere>
    </>
  )
}

/**
 * What a page shows when it throws while loading or rendering. The router
 * catches that error, so the window never hears it: it is reported here.
 */
export function Broken({ error }: ErrorComponentProps) {
  useEffect(() => captureException(error), [error])
  return (
    <>
      {/* Should the header be what broke, the page still says so without it. */}
      <CatchBoundary getResetKey={() => 'header'} errorComponent={() => null}>
        <Header />
      </CatchBoundary>
      <NobodyHere title="Huh. That broke.">
        <p className="muted">This page didn’t load, so give it a sec and try again.</p>
        <Link to="/" className="btn primary">
          Back to Kith.town
        </Link>
        <GetJarvis />
      </NobodyHere>
    </>
  )
}
