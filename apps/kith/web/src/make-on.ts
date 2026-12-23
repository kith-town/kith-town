import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from './api.ts'

/** The game sites a table can be made on too. Mirrors `SITES` in src/sites.ts. */
export const GAME_SITES = [
  { id: 'salvageunion', name: 'SalvageUnion.io' },
  { id: 'duality-town', name: 'Duality.town' }
] as const
export type GameSite = (typeof GAME_SITES)[number]['id']

/** A forming table just made, and, when it was asked for, what the game site said. */
export interface MadeTable {
  id: string
  also?: AlsoMade
}
export type AlsoMade =
  | { site: GameSite; url: string }
  | { site: GameSite; refusal: string; slow?: true }

export function useMakeTable(circleId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: { name: string; gameId?: string; alsoOn?: GameSite }) =>
      api<MadeTable>(`/api/v1/circles/${encodeURIComponent(circleId)}/campaigns`, {
        method: 'POST',
        body: input
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['my-tables'] })
      void client.invalidateQueries({ queryKey: ['me'] })
      void client.invalidateQueries({ queryKey: ['homes'] })
      void client.invalidateQueries({ queryKey: ['people'] })
      void client.invalidateQueries({ queryKey: ['circle-games', circleId] })
      void client.invalidateQueries({ queryKey: ['games'] })
    }
  })
}

/** Make a campaign you have here on a game site too. */
export function useMakeOn(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (site: GameSite) =>
      api<AlsoMade>(`/api/v1/campaigns/${encodeURIComponent(id)}/sites`, {
        method: 'POST',
        body: { site }
      }),
    // Its page there is one of its links now.
    onSuccess: async made => {
      if ('url' in made) void client.invalidateQueries()
      // Still being made, perhaps: the plan says so.
      else await client.invalidateQueries({ queryKey: ['campaign-plan', id] })
    }
  })
}
