import { useState, type CSSProperties, type ReactNode } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { ApiError } from '../api.ts'
import { GetJarvis } from './GetJarvis.tsx'

/**
 * The two red boxes, and the only places that may draw one (test/error-boxes.test.ts):
 * what a press came to is spoken at once, and a page that didn't load says so quietly,
 * since several parts of one page can fail together.
 */
export function Failed({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <div className="notice error" role="alert" style={style}>
      {children}
    </div>
  )
}

/** What {@link Unloaded} reads of a query. */
interface Loading {
  data: unknown
  error: Error | null
  errorUpdateCount: number
  isFetching: boolean
  refetch: () => Promise<unknown>
}

/** Whether asking again may help: Kith.town was out of reach or in trouble, rather than saying no. */
const mayPass = (error: Error) =>
  !(error instanceof ApiError) || error.status >= 500 || error.status === 429

/**
 * Something a page reads didn't load: what, why, and a way to ask again without
 * leaving the page. It stays while it is asked again, so the button is never pulled
 * from under the keyboard, and gives an address to write to once that has failed too.
 */
export function Unloaded({ what, query }: { what: string; query: Loading }) {
  // Asked again, a query forgets why it failed until it answers, or for good while offline.
  const [last, setLast] = useState(query.error)
  if (query.error && query.error !== last) setLast(query.error)
  const [asked, setAsked] = useState(0)
  const stillOut =
    query.error ?? (query.data === undefined && query.errorUpdateCount > 0 ? last : null)
  if (!stillOut) return null
  if (!mayPass(stillOut))
    return (
      <div className="notice error" role="status">
        {stillOut.message}
      </div>
    )
  return (
    <div className="notice error stack" role="status" style={{ gap: 8 }}>
      <p>
        <strong>
          {query.data === undefined
            ? `${what} didn’t load.`
            : `${what} may be out of date: the latest didn’t load.`}
        </strong>{' '}
        {stillOut instanceof ApiError
          ? 'The trouble is on Kith.town’s side.'
          : 'Kith.town couldn’t be reached. Check your connection.'}
      </p>
      <div className="row">
        <Button
          busy={query.isFetching}
          label={`Try again: ${what}`}
          onClick={() => {
            setAsked(n => n + 1)
            void query.refetch()
          }}
        >
          Try again
        </Button>
      </div>
      {asked > 0 && !query.isFetching ? <GetJarvis /> : null}
    </div>
  )
}
