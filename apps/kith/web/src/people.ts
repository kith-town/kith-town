import { useQuery } from '@tanstack/react-query'
import { api } from './api.ts'
import type { Schemas } from './schemas.ts'

/** Everybody at the tables you run (`/me/people`). */
export type PersonAtYourTables = Schemas['PersonAtYourTables']

export const usePeople = () =>
  useQuery({
    queryKey: ['people'],
    queryFn: () => api<{ people: PersonAtYourTables[] }>('/api/v1/me/people'),
    select: data => data.people,
    retry: false,
    // Asks Discord once per circle, like the Tables list.
    staleTime: 60_000
  })
