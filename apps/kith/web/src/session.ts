import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api.ts'
import type { Schemas } from './schemas.ts'

/** A session, for whoever runs its table. */
export type SessionPlan = Schemas['SessionPlan']

/** Whoever said they can't make it, of those who count. */
export const outOf = (plan: SessionPlan) =>
  plan.roster.filter(r => r.intent === 'out' && r.onRoster && !r.ghost).map(r => r.name)

export const useSessionPlan = (id: string | undefined) =>
  useQuery({
    queryKey: ['session-plan', id],
    queryFn: () => api<SessionPlan>(`/api/v1/sessions/${encodeURIComponent(id ?? '')}/plan`),
    enabled: Boolean(id),
    retry: false
  })

/** Another time or place. Without a `place`, it stays where it is; an empty one is its campaign's usual. */
export interface SessionChange {
  /** When it was as the form has it: changed since, Kith.town refuses. */
  seen: { startsAt: number; endsAt: number }
  startsAt: number
  endsAt: number
  place?: { location?: string; voiceChannelId?: string }
}

export type SessionAct =
  | { act: 'lock' }
  | { act: 'unlock' }
  | { act: 'play'; out: string }
  | { act: 'restore' }
  | { act: 'note'; note: string }
  | ({ act: 'change' } & SessionChange)
  | { act: 'cancel'; played?: boolean }
  | { act: 'poll'; slots: { startsAt: number; endsAt: number }[] }

/** Whether somebody came. Shown at once, and put back if Kith.town won't have it. */
export function useCame(id: string, campaignId: string | null) {
  const client = useQueryClient()
  const key = ['session-plan', id]
  const mutationKey = ['came', id]
  return useMutation({
    mutationKey,
    // One after another: two presses on one person end as the last one says.
    scope: { id: `came:${id}` },
    mutationFn: (said: { userId: string; came: boolean | null }) =>
      api(`/api/v1/sessions/${encodeURIComponent(id)}/came`, { method: 'POST', body: said }),
    onMutate: async ({ userId, came }) => {
      await client.cancelQueries({ queryKey: key })
      const before = client.getQueryData<SessionPlan>(key)?.roster.find(r => r.userId === userId)
      client.setQueryData<SessionPlan>(
        key,
        plan =>
          plan && {
            ...plan,
            roster: plan.roster.map(r =>
              r.userId === userId ? { ...r, attended: came, corrected: true } : r
            )
          }
      )
      return before
    },
    onError: (_error, { userId }, before) => {
      if (!before) return
      const { attended, corrected } = before
      client.setQueryData<SessionPlan>(
        key,
        plan =>
          plan && {
            ...plan,
            roster: plan.roster.map(r => (r.userId === userId ? { ...r, attended, corrected } : r))
          }
      )
    },
    onSettled: () => {
      // Read again after the last of several presses, so none is shown undone meanwhile.
      if (client.isMutating({ mutationKey }) > 1) return
      void client.invalidateQueries({ queryKey: key })
      void client.invalidateQueries({ queryKey: ['campaign-record', campaignId] })
      void client.invalidateQueries({ queryKey: ['people'] })
    }
  })
}

/** A session's own actions; afterwards the session, its table and the agenda are read again. */
export function useSessionAct(id: string, campaignId: string | null) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (action: SessionAct) => {
      const { act, ...body } = action
      return api<unknown>(`/api/v1/sessions/${encodeURIComponent(id)}/${act}`, {
        method: act === 'note' ? 'PUT' : 'POST',
        body
      })
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ['session-plan', id] })
      void client.invalidateQueries({ queryKey: ['agenda'] })
      void client.invalidateQueries({ queryKey: ['home'] })
      void client.invalidateQueries({ queryKey: ['homes'] })
      void client.invalidateQueries({ queryKey: ['inbox'] })
      if (campaignId) {
        void client.invalidateQueries({ queryKey: ['campaign-plan', campaignId] })
        void client.invalidateQueries({ queryKey: ['campaign-record', campaignId] })
        void client.invalidateQueries({ queryKey: ['listing', 'campaign', campaignId] })
        void client.invalidateQueries({ queryKey: ['table', 'campaign', campaignId] })
        void client.invalidateQueries({ queryKey: ['my-tables'] })
      }
    }
  })
}
