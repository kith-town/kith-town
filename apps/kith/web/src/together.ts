import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { type Query, useQueryClient } from '@tanstack/react-query'
import { useRouterState } from '@tanstack/react-router'

/** One slow answer holds a page no longer than this: then what is in shows. */
const LONGEST_MS = 4_000

/**
 * Being asked now, or waiting for a connection to ask with. Only what something on the page reads:
 * a question left over from the last page, or switched off, holds nothing. The inbox is asked for
 * the header's count, which moves nothing, so only the page that lists it waits for it. The stop
 * sign's answer is waited for: a stop that is up goes above everything.
 */
const unanswered = (query: Query, inbox: boolean) =>
  query.state.status === 'pending' &&
  query.state.fetchStatus !== 'idle' &&
  query.isActive() &&
  (inbox || query.queryKey[0] !== 'inbox')

/** What the element holding a page's parts wears (styles.css): held is unseen, late is shown with more to come. */
export interface Together {
  'aria-busy': boolean
  'data-waiting'?: 'held' | 'late'
}

const HELD: Together = { 'aria-busy': true, 'data-waiting': 'held' }
const LATE: Together = { 'aria-busy': true, 'data-waiting': 'late' }
const WHOLE: Together = { 'aria-busy': false }

/** For a page that knows what it waits on: its parts are held until then. */
export function useHeldWhile(waiting: boolean): Together {
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => setLate(true), LONGEST_MS)
    return () => clearTimeout(timer)
  }, [waiting])
  if (!waiting) return WHOLE
  return late ? LATE : HELD
}

/**
 * Shows a page's parts together. Spread on the element the parts are in: until every question the
 * page first asks has its answer they are laid out but not seen, so none lands late and pushes the
 * others down. An answer that leads to another question waits for that one too. Once shown it
 * stays so, whatever is asked again. `page` names what is in the element, for one that outlives
 * its page (a campaign's tabs); `inbox` is for the one that lists it.
 */
export function useTogether(page = '', inbox = false): Together {
  const cache = useQueryClient().getQueryCache()
  const count = () => cache.findAll({ predicate: query => unanswered(query, inbox) }).length
  const asking = useSyncExternalStore(changed => cache.subscribe(changed), count)
  // The page whose wait is over, and whether every answer was in by then.
  const [shown, setShown] = useState<{ page: string; whole: boolean }>()
  const waiting = shown?.page !== page
  const late = !waiting && !shown.whole

  // All read before, as on the way back to a page: shown in its first frame. The page's parts ask
  // as they mount, after this; setting `mounted` has React do that, and come back, before it paints.
  const [mounted, setMounted] = useState<string>()
  useLayoutEffect(() => {
    if (!waiting) return
    if (mounted !== page) setMounted(page)
    else if (cache.findAll({ predicate: query => unanswered(query, inbox) }).length === 0)
      setShown({ page, whole: true })
  }, [cache, inbox, mounted, page, waiting])

  useEffect(() => {
    if (!(waiting || late) || asking > 0) return
    // A moment later, and asked again: an answer's own parts may just have asked something.
    const timer = setTimeout(() => {
      if (cache.findAll({ predicate: query => unanswered(query, inbox) }).length === 0)
        setShown({ page, whole: true })
    })
    return () => clearTimeout(timer)
  }, [asking, cache, inbox, late, page, waiting])

  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => setShown({ page, whole: false }), LONGEST_MS)
    return () => clearTimeout(timer)
  }, [page, waiting])

  if (waiting) return HELD
  return late ? LATE : WHOLE
}

/** {@link useTogether} for a frame that stays while the page inside it changes. */
export function useTogetherInside(): Together {
  // The page that is drawn, not the address: that changes first, with the last page still up.
  return useTogether(useRouterState({ select: state => state.matches.at(-1)?.pathname }))
}
