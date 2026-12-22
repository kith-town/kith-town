import { useQuery } from '@tanstack/react-query'
import { api, type Person } from './api.ts'

/** Everybody at the tables you run (`/me/people`). Mirrors `PersonAtYourTables` in src/api/v1/people-routes.ts. */
export interface PersonAtYourTables {
  person: Person
  /** `signedUp`: to a campaign still forming, with no seat there yet. */
  tables: {
    id: string
    name: string
    role: 'gm' | 'player'
    ghost: boolean
    signedUp: boolean
  }[]
  played: number
  attended: number
  lastOut: { sessionId: string; tableId: string; startsAt: number; note: string | null } | null
  dms: 'open' | 'closed' | 'unknown'
  botDms: boolean
  bot: boolean
  characters: string[]
}

export const usePeople = () =>
  useQuery({
    queryKey: ['people'],
    queryFn: () => api<{ people: PersonAtYourTables[] }>('/api/v1/me/people'),
    select: data => data.people,
    retry: false,
    // Asks Discord once per circle, like the Tables list.
    staleTime: 60_000
  })
