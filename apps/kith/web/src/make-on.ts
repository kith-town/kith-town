import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from './api.ts'

/** The game sites a table can be made on too. Mirrors `SITES` in src/sites/index.ts. */
export const GAME_SITES = [
  { id: 'salvageunion', name: 'SalvageUnion.io', game: 'Salvage Union' },
  { id: 'duality-town', name: 'Duality.town', game: 'Daggerheart' }
] as const
export type GameSite = (typeof GAME_SITES)[number]['id']

/** A forming table just made, and, when it was asked for, what the game site said. */
export interface MadeTable {
  id: string
  also?: AlsoMade
}
export type AlsoMade =
  { site: GameSite; url: string } | { site: GameSite; refusal: string; slow?: true }

/** Makes a campaign in this circle, or, for somebody with none, in the one that comes with their first. */
export function useMakeTable(circleId: string | undefined) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: { name: string; system?: string; alsoOn?: GameSite }) =>
      api<MadeTable>(
        circleId
          ? `/api/v1/circles/${encodeURIComponent(circleId)}/campaigns`
          : '/api/v1/campaigns',
        {
          method: 'POST',
          body: input
        }
      ),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['my-tables'] })
      void client.invalidateQueries({ queryKey: ['me'] })
      void client.invalidateQueries({ queryKey: ['homes'] })
      void client.invalidateQueries({ queryKey: ['people'] })
      void client.invalidateQueries({ queryKey: ['circles'] })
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
