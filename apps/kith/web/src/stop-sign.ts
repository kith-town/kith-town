import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, api } from './api.ts'

/** A game's stop sign: up or down, on every site it is on. */
export interface StopNow {
  name: string
  /** It has a GM, not you, who would be told it was you. */
  tellsGm: boolean
  /** `by`, who pressed it, comes to its GM alone. */
  stop: { at: number; mine: boolean; mayLift: boolean; presses: string[]; by?: string } | null
}

/** Asked again while the page is open, so a pause reaches everybody looking. */
const STOP_EVERY_MS = 15_000
const NOT_THEIRS_MS = 60_000

/** The stop sign of the game at `slug`, for somebody in it or with its Discord role; null for anybody else. */
export const useStop = (slug: string | undefined) =>
  useQuery({
    queryKey: ['stop', slug],
    queryFn: () =>
      api<StopNow>(`/api/v1/homes/${encodeURIComponent(slug!)}/stop`, {
        signal: AbortSignal.timeout(15_000)
      }).catch((error: unknown) => {
        // An answer, not a failure: it takes the place of what they saw while it was theirs.
        if (notTheirs(error)) return null
        throw error
      }),
    enabled: slug !== undefined,
    // Offline it fails, rather than wait with nothing on the page: the button shows all the same.
    networkMode: 'always',
    retry: false,
    // Not theirs, it is asked now and then: they may be given the Discord role meanwhile.
    refetchInterval: ({ state }) => (state.data === null ? NOT_THEIRS_MS : STOP_EVERY_MS),
    refetchOnWindowFocus: true
  })

/** Kith said no to it, rather than failed at it or never answered: then it may be up all the same. */
export const refused = (error: unknown): error is ApiError =>
  error instanceof ApiError && error.status < 500

/** Not signed in, or not in the game. */
function notTheirs(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.status === 404)
}

/** Press the stop sign: up on every site, an alert in its Discord with no name, and word to the GM. */
export function useStopSign(slug: string) {
  const client = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: () =>
      api<{
        id: string
        channel: boolean
        posted: boolean
        unconfirmed: boolean
        gmReached: boolean
        toldGm: boolean
        postGaveUp: boolean
      }>(
        `/api/v1/homes/${encodeURIComponent(slug)}/stop`,
        // A phone with no signal says so, rather than wait.
        { method: 'POST', body: {}, signal: AbortSignal.timeout(20_000) }
      ),
    // Up on this page at once, whether or not the next question gets an answer.
    onSuccess: ({ id }) =>
      client.setQueryData<StopNow | null>(['stop', slug], now =>
        now && now.stop === null
          ? {
              ...now,
              stop: { at: Math.floor(Date.now() / 1000), mine: true, mayLift: true, presses: [id] }
            }
          : // Told no before: left for the next answer to put right.
            (now ?? undefined)
      ),
    // Not waited for: what came of the press is said at once.
    onSettled: () => void client.invalidateQueries({ queryKey: ['stop', slug] })
  })
}

/** Take down the presses this page shows, on every site: one made since stays up. */
export function useResume(slug: string) {
  const client = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: (ids: string[]) =>
      api<{ ok: true }>(`/api/v1/homes/${encodeURIComponent(slug)}/stop/lift`, {
        method: 'POST',
        body: { ids }
      }),
    onSettled: () => client.invalidateQueries({ queryKey: ['stop', slug] })
  })
}
