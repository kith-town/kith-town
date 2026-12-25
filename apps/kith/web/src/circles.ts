import { useCircles, type Circle } from './api.ts'

/** The circles you run: the ones you are the GM of, which are the ones you own. */
export function useCirclesIRun(): {
  circles: Circle[]
  /**
   * Worth telling somebody of. A circle is made with their first campaign and does nothing for them to
   * see until it has a Discord server or there is another beside it.
   */
  shown: boolean
  loaded: boolean
  error: Error | null
  /** The latest read failed, whether or not an earlier list stands. */
  failed: Error | null
  retry: () => Promise<unknown>
  query: ReturnType<typeof useCircles>
} {
  const circles = useCircles()
  const own = (circles.data ?? []).filter(c => c.role !== 'member')
  return {
    circles: own,
    shown: own.length > 1 || own.some(c => c.connected || c.staging),
    loaded: !circles.isPending,
    // Only when there is no list at all: one read before stands while a later read fails.
    error: circles.isLoadingError ? circles.error : null,
    failed: circles.error,
    retry: circles.refetch,
    query: circles
  }
}
