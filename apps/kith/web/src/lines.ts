import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api.ts'

/** A campaign's lines and veils: nobody is ever told who added one. */
export interface Lines {
  lines: { id: string; kind: 'line' | 'veil'; body: string }[]
  mayRemove: boolean
}

const at = (slug: string) => `/api/v1/homes/${encodeURIComponent(slug)}/lines`

/** The list, for somebody in the campaign; a 404 is somebody who isn't. */
export const useLines = (slug: string) =>
  useQuery({ queryKey: ['lines', slug], queryFn: () => api<Lines>(at(slug)), retry: false })

/** Add one, or take one off: either answers with the list as it is now. */
export function useLineEdits(slug: string) {
  const client = useQueryClient()
  const onSuccess = (now: Lines) => client.setQueryData(['lines', slug], now)
  const add = useMutation({
    mutationFn: (input: { kind: 'line' | 'veil'; body: string }) =>
      api<Lines>(at(slug), { method: 'POST', body: input }),
    onSuccess
  })
  const remove = useMutation({
    mutationFn: (id: string) =>
      api<Lines>(`${at(slug)}/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        body: {},
        keepalive: true
      }),
    onSuccess
  })
  return { add, remove }
}
