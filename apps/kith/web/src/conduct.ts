import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api.ts'

/** Codes of conduct, in Markdown. Mirrors src/api/v1/conduct-routes.ts. */
export interface CampaignConduct {
  /** The campaign's own. */
  campaign: string | null
  /** Its GMs', each shown on every campaign they run. */
  gms: { id: string; name: string; body: string }[]
}
export interface YourConduct {
  yours: string | null
  /** The campaigns you play in that have one. */
  playing: (CampaignConduct & { slug: string; name: string })[]
}

export const CONDUCT_MAX = 8000
const MINE = '/api/v1/me/conduct'
const at = (slug: string) => `/api/v1/homes/${encodeURIComponent(slug)}/conduct`

export const useYourConduct = () =>
  useQuery({ queryKey: ['conduct'], queryFn: () => api<YourConduct>(MINE), retry: false })

export const useCampaignConduct = (slug: string) =>
  useQuery({
    queryKey: ['conduct', slug],
    queryFn: () => api<CampaignConduct>(at(slug)),
    retry: false
  })

/** Writes yours: every campaign's copy is asked for again, since the ones you run show it. */
export function useSaveYourConduct() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: string) => api<YourConduct>(MINE, { method: 'PUT', body: { body } }),
    onSuccess: now => {
      client.setQueryData(['conduct'], now)
      void client.invalidateQueries({
        queryKey: ['conduct'],
        predicate: query => query.queryKey.length > 1
      })
    }
  })
}

export function useSaveCampaignConduct(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: string) =>
      api<CampaignConduct>(`/api/v1/campaigns/${encodeURIComponent(id)}/conduct`, {
        method: 'PUT',
        body: { body }
      }),
    onSuccess: now => {
      client.setQueryData(['conduct', id], now)
      void client.invalidateQueries({ queryKey: ['conduct'], exact: true })
    }
  })
}
