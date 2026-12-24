import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from './api.ts'
import type { Schemas } from './schemas.ts'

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
