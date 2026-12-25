import { CatchBoundary, type ErrorComponentProps, Link } from '@tanstack/react-router'
import { useEffect } from 'react'
import { Header } from '../components/Header.tsx'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { NobodyHere } from '../components/Stage.tsx'
import { captureException } from '../observability.ts'
import { usePageTitle } from '../title.ts'

/** A wrong address, under the site header like any other page. */
export function NotFoundPage() {
  usePageTitle('Page not found')
  return (
    <>
      <Header />
      <NobodyHere title="There’s no page here.">
        <p className="muted">That link is wrong, or the page moved.</p>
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
      <NobodyHere title="This page didn’t load.">
        <p className="muted">Try again.</p>
        <Link to="/" className="btn primary">
          Back to Kith.town
        </Link>
        <GetJarvis />
      </NobodyHere>
    </>
  )
}
