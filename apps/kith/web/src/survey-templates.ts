import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api.ts'
import type { NewSurvey } from './survey-question.ts'

/** What a survey can start from. Mirrors `SurveyTemplate` in src/api/v1/survey-template-routes.ts. */
export interface SurveyTemplate extends NewSurvey {
  id: string
  /** Kith.town's own only: which campaigns it is for. */
  about?: string
  /** Kith.town's own: copied, never changed. */
  builtIn: boolean
}
interface SurveyTemplates {
  templates: SurveyTemplate[]
}

const KEY = ['survey-templates']
const PATH = '/api/v1/me/survey-templates'
const one = (id: string) => `${PATH}/${encodeURIComponent(id)}`

export const useSurveyTemplates = () =>
  useQuery({ queryKey: KEY, queryFn: () => api<SurveyTemplates>(PATH), retry: false })

/** Save a template: over the one named, or as a new one. */
export function useSaveTemplate() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, survey }: { id: string | null; survey: NewSurvey }) =>
      api<SurveyTemplate>(id === null ? PATH : one(id), {
        method: id === null ? 'POST' : 'PUT',
        body: survey
      }),
    // In the list at once, so the picker can name it; its place there comes with the refetch.
    onSuccess: saved => {
      client.setQueryData<SurveyTemplates>(KEY, old =>
        old ? { templates: [...old.templates.filter(t => t.id !== saved.id), saved] } : old
      )
      void client.invalidateQueries({ queryKey: KEY })
    }
  })
}

export function useDeleteTemplate() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api<SurveyTemplates>(one(id), { method: 'DELETE', body: {} }),
    onSuccess: left => client.setQueryData(KEY, left)
  })
}
