import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { TableSurveys } from './api.ts'
import { api } from './call.ts'
import type { NewSurvey } from './survey-question.ts'

/** What is sent once and can't be taken back. Each has a key, so a form opened since knows it is still on its way. */
export const suggestionSend = (slug: string) => ['suggestion', slug]

/** The suggestion box. Anonymous keeps no name at all. */
export function useSuggestion(slug: string) {
  return useMutation({
    mutationKey: suggestionSend(slug),
    mutationFn: (input: { body: string; anonymous: boolean }) =>
      api<{ ok: true }>(`/api/v1/homes/${encodeURIComponent(slug)}/suggestions`, {
        method: 'POST',
        body: input
      })
  })
}

export const surveySend = (id: string) => ['send-survey', id]

export function useSendSurvey(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationKey: surveySend(id),
    mutationFn: (survey: NewSurvey) =>
      api<TableSurveys>(`/api/v1/campaigns/${encodeURIComponent(id)}/surveys`, {
        method: 'POST',
        body: survey
      }),
    onSuccess: surveys => client.setQueryData(['table-surveys', id], surveys)
  })
}
