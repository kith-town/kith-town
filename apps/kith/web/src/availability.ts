import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type AwayDates, clashOf } from '../../src/availability/fits.ts'
import { api, useMe } from './api.ts'
import { listed } from './format.ts'
import type { Schemas } from './schemas.ts'
import { shownZone } from './zone.ts'

/** When you can play, as you said it on Account. */
export type Own = Schemas['Availability']

const OWN = ['availability']

export const useAvailability = () =>
  useQuery({
    queryKey: OWN,
    queryFn: () => api<Own>('/api/v1/me/availability'),
    retry: false
  })

/** One part of it, whole. */
type Change = { days: number[]; away?: never } | { away: AwayDates[]; days?: never }

/** Shown at once, one save after another: several days ticked in a row all count. */
export function useSetAvailability() {
  const client = useQueryClient()
  // What wasn't kept, by its part: a later save of the other part says nothing about it.
  const [refused, setRefused] = useState<{ days?: string; away?: string }>({})
  const [, setShown] = useState<Change>()
  const save = useMutation({
    mutationKey: OWN,
    scope: { id: 'availability' },
    mutationFn: (change: Change) =>
      api<Own>('/api/v1/me/availability', {
        method: 'PUT',
        body: { ...change, timezone: shownZone() }
      }),
    onSettled: () => {
      // Read again after the last of several, so none is shown undone meanwhile.
      if (client.isMutating({ mutationKey: OWN }) > 1) return undefined
      return client.invalidateQueries({ queryKey: OWN })
    }
  })
  /** Whether it was kept, once that is known. */
  const say = async (change: Change): Promise<boolean> => {
    // An older read still on its way must not land on top.
    void client.cancelQueries({ queryKey: OWN }, { revert: false })
    client.setQueryData<Own>(OWN, own => own && { ...own, ...change, timezone: shownZone() })
    // The cache tells its readers a moment later: until then a box would show as it was.
    setShown(change)
    const part = change.away ? 'away' : 'days'
    const problem = await save.mutateAsync(change).then(
      () => undefined,
      (error: Error) => error.message
    )
    setRefused(now => ({ ...now, [part]: problem }))
    return problem === undefined
  }
  return { say, refused: refused.away ?? refused.days }
}

export type Party = Schemas['PartyAvailability']

/**
 * When the people of a campaign you run can play. Kept under its plan, so whatever
 * changes its sessions or its people has this read again too.
 */
export const useParty = (campaignId: string | null | undefined) =>
  useQuery({
    queryKey: ['campaign-plan', campaignId, 'availability'],
    enabled: Boolean(campaignId),
    queryFn: () =>
      api<Party>(`/api/v1/campaigns/${encodeURIComponent(campaignId ?? '')}/availability`),
    retry: false,
    refetchOnWindowFocus: false
  })

/** "Sam is away", "Cleo and Bram are away". */
export const awayWords = (names: string[]): string =>
  `${listed(names)} ${names.length === 1 ? 'is' : 'are'} away`

/** What the party said that is in the way of a start then: "Sam is away. Cleo can’t usually play that day." */
export function useClashes(party: Party | undefined): (startsAt: number) => string | null {
  const me = useMe().data
  const you = me?.signedIn ? me.user.id : null
  return startsAt => {
    const found = (kind: 'away' | 'unusual') =>
      (party?.said ?? []).filter(who => clashOf(who, startsAt) === kind)
    const names = (who: Party['said']) => who.filter(one => one.id !== you).map(one => one.name)
    const has = (who: Party['said']) => who.some(one => one.id === you)
    const [away, unusual] = [found('away'), found('unusual')]
    const said = [
      names(away).length ? `${awayWords(names(away))}.` : null,
      has(away) ? 'You’re away.' : null,
      names(unusual).length ? `${listed(names(unusual))} can’t usually play that day.` : null,
      has(unusual) ? 'You can’t usually play that day.' : null
    ].filter(Boolean)
    return said.length ? said.join(' ') : null
  }
}
