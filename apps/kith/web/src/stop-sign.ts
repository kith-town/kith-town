import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, api } from './api.ts'

/** A game's stop sign: up or down, on every site it is on. */
export interface StopNow {
  name: string
  /** It has a GM, not you, who would be told it was you. */
  tellsGm: boolean
  /** You can see it and aren't in it: asked whether you're at the table, and shown no press but your own. */
  visitor?: boolean
  /** `by`, who pressed it, comes to its GM alone. */
  stop: { at: number; mine: boolean; mayLift: boolean; presses: string[]; by?: string } | null
}

/** Asked again while the page is open, so a pause reaches everybody looking. */
const STOP_EVERY_MS = 15_000

/** The stop sign of the game at `slug`; a 404 is somebody who can't see it. */
export const useStop = (slug: string | undefined) =>
  useQuery({
    queryKey: ['stop', slug],
    queryFn: () =>
      api<StopNow>(`/api/v1/homes/${encodeURIComponent(slug!)}/stop`, {
        signal: AbortSignal.timeout(15_000)
      }),
    enabled: slug !== undefined,
    // Offline it fails, rather than wait with nothing on the page: the button shows all the same.
    networkMode: 'always',
    retry: false,
    refetchInterval: ({ state }) => (notTheirs(state.error) ? false : STOP_EVERY_MS),
    refetchOnWindowFocus: true
  })

/** Kith said no to it, rather than failed at it or never answered: then it may be up all the same. */
export const refused = (error: unknown): error is ApiError =>
  error instanceof ApiError && error.status < 500

/** Not signed in, or can't see the game. */
export const notTheirs = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 401 || error.status === 404)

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
      client.setQueryData<StopNow>(['stop', slug], now =>
        now && now.stop === null
          ? {
              ...now,
              stop: { at: Math.floor(Date.now() / 1000), mine: true, mayLift: true, presses: [id] }
            }
          : now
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
