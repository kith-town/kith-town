import { CatchBoundary, type ErrorComponentProps, Link } from '@tanstack/react-router'
import { useEffect } from 'react'
import { Header } from '../components/Header.tsx'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { captureException } from '../observability.ts'
import { usePageTitle } from '../title.ts'

/** A wrong address, under the site header like any other page. */
export function NotFoundPage() {
  usePageTitle('Page not found')
  return (
    <>
      <Header />
      <main className="page">
        <h1>Well, there’s nothing here</h1>
        <p className="muted">
          Kith.town doesn’t have a page at this address. <Link to="/">Back to the front page</Link>
        </p>
        <GetJarvis />
      </main>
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
      <main className="page">
        <h1>Huh. That broke.</h1>
        <p className="muted">
          This page didn’t load, so give it a sec and try again, or{' '}
          <Link to="/">go back to the front page</Link>.
        </p>
        <GetJarvis />
      </main>
    </>
  )
}
