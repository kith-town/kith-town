import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api.ts'
import type { Schemas } from './schemas.ts'

/** Who you blocked, and which campaigns you are both in still. */
type Blocked = Schemas['Blocked']

export const useBlocked = () =>
  useQuery({
    queryKey: ['blocks'],
    queryFn: () => api<Blocked>('/api/v1/me/blocks'),
    retry: false
  })

/** Block somebody, or unblock them. Which campaigns, asks and people there are changes with it. */
export function useBlock() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ userId, on }: { userId: string; on: boolean }) =>
      api<Blocked>(`/api/v1/me/blocks/${encodeURIComponent(userId)}`, {
        method: on ? 'PUT' : 'DELETE',
        body: {}
      }),
    onSuccess: data => {
      client.setQueryData(['blocks'], data)
      void client.invalidateQueries()
    }
  })
}

/** Report a campaign to Kith.town: emailed within the hour, with your name. */
export const useReport = (slug: string) =>
  useMutation({
    mutationFn: (text: string) =>
      api<{ ok: true }>(`/api/v1/homes/${encodeURIComponent(slug)}/report`, {
        method: 'POST',
        body: { text }
      })
  })
