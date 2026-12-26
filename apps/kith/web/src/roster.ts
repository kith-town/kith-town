import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api.ts'
import { useWaiting } from './in-turn.ts'
import type { PersonAtYourTables } from './people.ts'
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

/** A change to somebody's seat in a campaign: out of it, or who they are there. */
export interface SeatChange {
  campaignId: string
  userId: string
  remove?: boolean
  role?: 'gm' | 'player'
  characterName?: string | null
  ghost?: boolean
}

const SEATS = ['seat-change']

/** What changes a roster is sent one after another, an ask let in too: each answer has them all. */
export const ROSTER = { id: 'roster' }

/** The changes still being saved, for whichever page shows the seats they are to. */
export const useSeatChanges = () => useWaiting<SeatChange>(SEATS)

/** A seat with a change made to it, or nothing once they are out. */
const seatAfter = <S extends { role: 'gm' | 'player'; ghost: boolean }>(
  seat: S,
  { remove, role = seat.role, ghost = seat.ghost }: SeatChange
): S[] => (remove ? [] : [{ ...seat, role, ghost }])

/** A campaign's roster with changes made to it. */
export const rosterAfter = <S extends { person: { id: string } }>(
  seats: S[],
  changes: SeatChange[],
  made: (seat: S, change: SeatChange) => S[]
): S[] =>
  changes.reduce(
    (now, change) =>
      now.flatMap(seat => (seat.person.id === change.userId ? made(seat, change) : [seat])),
    seats
  )

/** Its members so, and whoever has signed up, who can only be taken out. */
export const membersAfter = (members: RosterMember[], changes: SeatChange[]) =>
  rosterAfter(members, changes, seatAfter)
export const signupsAfter = (signups: RosterSignup[], changes: SeatChange[]) =>
  rosterAfter(signups, changes, (seat, { remove }) => (remove ? [] : [seat]))

/** Everybody at your tables, so. Nobody without a seat left is among them. */
export const peopleAfter = (people: PersonAtYourTables[], changes: SeatChange[]) =>
  rosterAfter(people, changes, (person, change) => {
    const tables = person.tables.flatMap(table =>
      table.id === change.campaignId ? seatAfter(table, change) : [table]
    )
    return tables.length ? [{ ...person, tables }] : []
  })

/** Change a seat, from the Party tab or People. */
export function useSeatChange() {
  const client = useQueryClient()
  return useMutation({
    mutationKey: SEATS,
    scope: ROSTER,
    mutationFn: ({ campaignId, userId, remove, ...edit }: SeatChange) =>
      api<RosterList>(
        `/api/v1/campaigns/${encodeURIComponent(campaignId)}/members/${encodeURIComponent(userId)}`,
        {
          method: remove ? 'DELETE' : 'PUT',
          body: remove ? {} : edit
        }
      ),
    onSuccess: async (data, change) => {
      const id = change.campaignId
      // A read begun before the change would put the old seat back.
      await Promise.all(
        [['roster-members', id], ['people']].map(queryKey => client.cancelQueries({ queryKey }))
      )
      client.setQueryData(['roster-members', id], data)
      client.setQueryData<{ people: PersonAtYourTables[] }>(
        ['people'],
        now => now && { people: peopleAfter(now.people, [change]) }
      )
      void client.invalidateQueries({ queryKey: ['campaign-plan', id] })
      void client.invalidateQueries({ queryKey: ['home', id] })
      void client.invalidateQueries({ queryKey: ['my-tables'] })
      void client.invalidateQueries({ queryKey: ['table', 'campaign', id] })
      void client.invalidateQueries({ queryKey: ['campaign-record', id] })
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
