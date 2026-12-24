import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api.ts'
import type { Schemas } from './schemas.ts'

/** Who is in a campaign, and the invite link that brings them in: the Party tab and the invite's page. */

export type RosterList = Schemas['RosterMembers']

/** Somebody on a table's roster, for its Party tab. */
export type RosterMember = RosterList['members'][number]

/** The players on its roster: each counts as signed up while it forms. */
export const playersOf = (members: RosterMember[]): RosterMember[] =>
  members.filter(m => m.role === 'player' && !m.ghost)

/** Somebody signed up to a campaign still forming, not on its roster yet. */
export type RosterSignup = RosterList['signups'][number]

/** Somebody asking to join, until whoever runs it answers (`useAskAnswer`). */
export type RosterAsk = RosterList['joining'][number]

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
      void client.invalidateQueries({ queryKey: ['home', id] })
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
      void client.invalidateQueries({ queryKey: ['home', tableId] })
      void client.invalidateQueries({ queryKey: ['table', 'campaign', tableId] })
      sessionsMoved(client)
    }
  })
}

/** A table's invite link, for whoever runs it (Party tab). */
export type InviteLink = Schemas['InviteLink']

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

/** What an invite opens onto, read by anybody holding it. The contract still names `held`, which is never answered. */
export type InvitePreview = Omit<Schemas['InvitePreview'], 'mine'> & {
  mine: Exclude<Schemas['InvitePreview']['mine'], 'held'>
}

export const useInvite = (code: string) =>
  useQuery({
    queryKey: ['invite', code],
    queryFn: () => api<InvitePreview>(`/api/v1/invites/${encodeURIComponent(code)}`),
    retry: false
  })

type InviteTaken = Omit<Schemas['InviteJoined'], 'outcome'> & {
  outcome: Exclude<Schemas['InviteJoined']['outcome'], 'held'>
}

/** Follow an invite: a player's seat at its table. */
export function useJoinInvite(code: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () =>
      api<InviteTaken>(`/api/v1/invites/${encodeURIComponent(code)}`, {
        method: 'POST',
        body: {}
      }),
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
