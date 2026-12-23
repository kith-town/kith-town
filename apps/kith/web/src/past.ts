import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type Person } from './api.ts'

/** What was written about a session. */
export interface Recap {
  author: Person
  body: string
  writtenAt: number
}

/** A session already played. Mirrors `PastSession` in src/api/v1/schemas.ts. */
export interface PastSession {
  sessionId: string
  number: number | null
  startsAt: number
  title: string | null
  /** Oldest first; empty unless you sit in the campaign or run its circle. */
  recaps: Recap[]
}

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
