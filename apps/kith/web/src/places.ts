import { useQuery } from '@tanstack/react-query'
import { api, type Person } from './api.ts'

/** The voice channels a session of a campaign may meet in, and the one that goes with it. Mirrors `SessionPlaces`. */
export interface SessionPlaces {
  channels: { id: string; name: string }[]
  suggested: string | null
}

export const useSessionPlaces = (id: string) =>
  useQuery({
    queryKey: ['session-places', id],
    queryFn: () => api<SessionPlaces>(`/api/v1/campaigns/${encodeURIComponent(id)}/places`),
    staleTime: 5 * 60_000,
    retry: false
  })

/** A circle's server's channels and roles, for the pickers. `connected` false: no server yet, or Kith can't read it. */
export interface ServerParts {
  connected: boolean
  channels: { id: string; name: string; voice: boolean }[]
  /** `voiceChannelId` is the voice channel that goes with the role, when there is one. */
  roles: { id: string; name: string; voiceChannelId: string | null }[]
}

export function useServerParts(circleId: string | undefined) {
  return useQuery({
    queryKey: ['server-parts', circleId],
    queryFn: () => api<ServerParts>(`/api/v1/circles/${encodeURIComponent(circleId ?? '')}/server`),
    enabled: Boolean(circleId),
    staleTime: 5 * 60_000,
    retry: false
  })
}

/** People in a circle's server or at its tables whose name starts with `q`. */
export function useServerPeople(circleId: string | undefined, q: string) {
  const query = q.trim()
  return useQuery({
    queryKey: ['server-people', circleId, query],
    queryFn: () =>
      api<{ people: Person[] }>(
        `/api/v1/circles/${encodeURIComponent(circleId ?? '')}/server/people?q=${encodeURIComponent(query)}`
      ),
    enabled: Boolean(circleId) && query.length >= 2 && !/^\d{15,22}$/.test(query),
    staleTime: 60_000,
    retry: false
  })
}
