import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { instantOf } from '../../src/campaigns/recurrence.ts'
import { api } from './api.ts'
import type { Schemas } from './schemas.ts'
import { shownZone } from './zone.ts'

/** What was written about a session. */
export type Recap = Schemas['Recap']

/** A session already played. */
export type PastSession = Schemas['PastSession']

/** The episode's name, given after the fact. */
export function useNameSession() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ sessionId, title }: { sessionId: string; title: string }) =>
      api(`/api/v1/sessions/${encodeURIComponent(sessionId)}/title`, {
        method: 'PUT',
        body: { title }
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['home'] })
    }
  })
}

/** One session your campaigns have played, on your calendar. */
export type PastEntry = Schemas['PastEntry']

/** "2026-12" plus `by` months. */
export function shiftMonth(month: string, by: number): string {
  const [year, index] = month.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(year, index - 1 + by, 1)).toISOString().slice(0, 7)
}

/** When a month begins, by the clock the site shows. */
function startOf(month: string): number {
  const [year, index] = month.split('-').map(Number) as [number, number]
  return instantOf({ year, month: index, day: 1, hour: 0, minute: 0, second: 0 }, shownZone())
}

/** What your campaigns played in a month, and whether they played before it. Asked for no month still to come. */
export const usePastMonth = (month: string, asked: boolean) =>
  useQuery({
    queryKey: ['agenda', 'past', month, shownZone()],
    queryFn: () =>
      api<Schemas['PastAgenda']>(
        `/api/v1/agenda/past?from=${startOf(month)}&to=${startOf(shiftMonth(month, 1))}`
      ),
    enabled: asked,
    // The last month's answer stands meanwhile, so the way back is never switched off under a finger.
    placeholderData: keepPreviousData
  })
