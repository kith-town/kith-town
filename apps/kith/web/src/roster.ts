import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Person } from './api.ts'

/** Who is in a campaign, and the invite link that brings them in: the Party tab and the invite's page. */

/** A table's roster, for its Party tab. Mirrors `RosterMembers` in src/api/v1/roster-schema.ts. */
export interface RosterMember {
  person: Person
  role: 'gm' | 'player'
  characterName: string | null
  /** Holds the seat but no longer plays: left out of everything that reaches the table. */
  ghost: boolean
  /** Discord says this account is a bot. */
  bot: boolean
}

/** The players on its roster: each counts as signed up while it forms. */
export const playersOf = (members: RosterMember[]): RosterMember[] =>
  members.filter(m => m.role === 'player' && !m.ghost)

/** Somebody signed up to a campaign still forming, not on its roster yet. */
export interface RosterSignup {
  person: Person
  characterName: string | null
  state: 'in' | 'waitlisted' | 'interested'
}

/** Somebody asking to join, until whoever runs it answers (`useAskAnswer`). */
export interface RosterAsk {
  id: string
  person: Person
  askedAt: number
}

export interface RosterList {
  members: RosterMember[]
  /** Which of its GMs is asked when a player can’t make it. */
  asks: string | null
  signups: RosterSignup[]
  joining: RosterAsk[]
  /** Every seat is taken. */
  full: boolean
  /** People may ask to join from its page. The invite link works either way. */
  acceptingSignups: boolean
}

export const useRosterMembers = (id: string, enabled = true) =>
  useQuery({
    queryKey: ['roster-members', id],
    queryFn: () => api<RosterList>(`/api/v1/campaigns/${encodeURIComponent(id)}/members`),
    enabled,
    retry: false
  })

export function useRosterEdit(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({
      userId,
      remove,
      ...edit
    }: {
      userId: string
      remove?: boolean
      role?: 'gm' | 'player'
      characterName?: string | null
      ghost?: boolean
    }) =>
      api<RosterList>(
        `/api/v1/campaigns/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`,
        {
          method: remove ? 'DELETE' : 'PUT',
          body: remove ? {} : edit
        }
      ),
    onSuccess: data => {
      client.setQueryData(['roster-members', id], data)
      void client.invalidateQueries({ queryKey: ['campaign-plan', id] })
      void client.invalidateQueries({ queryKey: ['my-tables'] })
      void client.invalidateQueries({ queryKey: ['table', 'campaign', id] })
      void client.invalidateQueries({ queryKey: ['people'] })
      sessionsMoved(client)
    }
  })
}

/** A change of who counts can take a session off hold, or put it on: everything that shows one is stale. */
function sessionsMoved(client: QueryClient) {
  for (const queryKey of [['agenda'], ['inbox'], ['session-plan']])
    void client.invalidateQueries({ queryKey })
}

/** Whether people may ask to join from the campaign's page. */
export function useAccepting(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (acceptingSignups: boolean) =>
      api<{ acceptingSignups: boolean }>(`/api/v1/campaigns/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: { acceptingSignups }
      }),
    onSuccess: ({ acceptingSignups }) => {
      client.setQueryData<RosterList>(
        ['roster-members', id],
        now => now && { ...now, acceptingSignups }
      )
      for (const queryKey of [
        ['campaign-plan', id],
        ['listing', 'campaign', id],
        ['home'],
        ['homes']
      ])
        void client.invalidateQueries({ queryKey })
    }
  })
}

/** Make somebody a ghost at one of your tables, or bring them back, from People. */
export function useGhostEdit() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ tableId, userId, ghost }: { tableId: string; userId: string; ghost: boolean }) =>
      api<{ members: RosterMember[] }>(
        `/api/v1/campaigns/${encodeURIComponent(tableId)}/members/${encodeURIComponent(userId)}`,
        {
          method: 'PUT',
          body: { ghost }
        }
      ),
    onSuccess: (data, { tableId }) => {
      client.setQueryData(['roster-members', tableId], data)
      void client.invalidateQueries({ queryKey: ['people'] })
      void client.invalidateQueries({ queryKey: ['campaign-plan', tableId] })
      void client.invalidateQueries({ queryKey: ['table', 'campaign', tableId] })
      sessionsMoved(client)
    }
  })
}

/** A table's invite link, for whoever runs it (Party tab). */
export type InviteLink = { code: string; url: string }

export const useInviteLink = (id: string) =>
  useQuery({
    queryKey: ['invite-link', id],
    queryFn: () => api<InviteLink>(`/api/v1/campaigns/${encodeURIComponent(id)}/invite`),
    retry: false
  })

/** Replace a table's invite link: the old one stops working. */
export function useResetInvite(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () =>
      api<InviteLink>(`/api/v1/campaigns/${encodeURIComponent(id)}/invite`, {
        method: 'POST',
        body: {}
      }),
    onSuccess: data => client.setQueryData(['invite-link', id], data)
  })
}

/** What an invite opens onto, read by anybody holding it. */
export type InvitePreview = {
  campaign: { id: string; name: string }
  gm: string | null
  game: string | null
  /** Its regular time, when it has one. */
  when: { startsAt: number; intervalWeeks: number } | null
  /** Null is no limit. */
  seatsLeft: number | null
  /** What joining would do now. */
  joining: 'seat' | 'waitlist' | 'full'
  /** Your own place, when you have one already. */
  mine: 'in' | 'waitlisted' | null
}

export const useInvite = (code: string) =>
  useQuery({
    queryKey: ['invite', code],
    queryFn: () => api<InvitePreview>(`/api/v1/invites/${encodeURIComponent(code)}`),
    retry: false
  })

/** Follow an invite: a player's seat at its table. */
export function useJoinInvite(code: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () =>
      api<{ campaignId: string; outcome: 'seated' | 'waitlisted' | 'already' }>(
        `/api/v1/invites/${encodeURIComponent(code)}`,
        {
          method: 'POST',
          body: {}
        }
      ),
    onSuccess: data => {
      // Everything a new seat changes: the table's page, its listing and your agenda.
      for (const queryKey of [
        ['home'],
        ['homes'],
        ['agenda'],
        ['inbox'],
        ['me'],
        ['table', 'campaign', data.campaignId],
        ['listing', 'campaign', data.campaignId]
      ])
        void client.invalidateQueries({ queryKey })
    },
    // Your place and the seats left are on the invite itself, whichever way it went.
    onSettled: () => client.invalidateQueries({ queryKey: ['invite', code] })
  })
}
