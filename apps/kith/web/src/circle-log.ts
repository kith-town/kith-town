import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { api } from './api.ts'
import type { Schemas } from './schemas.ts'

/** One change in a circle. */
export type CircleChange = Schemas['CircleChange']

export const useCircleChanges = (id: string) =>
  useInfiniteQuery({
    queryKey: ['circle-changes', id],
    initialPageParam: '',
    queryFn: ({ pageParam }) =>
      api<{ rows: CircleChange[]; cursor: string | null }>(
        `/api/v1/circles/${encodeURIComponent(id)}/changes${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ''}`
      ),
    getNextPageParam: last => last.cursor ?? undefined,
    retry: false
  })

/** Where people get stuck on the way in. */
export type SignupFunnel = Schemas['SignupFunnel']

export const useCircleSignups = (id: string, ask = true) =>
  useQuery({
    queryKey: ['circle-signups', id],
    enabled: ask,
    queryFn: () => api<SignupFunnel>(`/api/v1/circles/${encodeURIComponent(id)}/signups`),
    retry: false
  })
