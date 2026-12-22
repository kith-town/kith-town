import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Intent } from './api.ts'

/** A session, for whoever runs its table. Mirrors `SessionPlan` in src/api/v1/session-schema.ts. */
export interface SessionPlan {
  sessionId: string
  title: string
  /** Its title without its campaign: "Session 4". */
  name: string
  startsAt: number
  endsAt: number
  state: string
  location: string | null
  /** Whether that is its own, or its campaign's usual one. */
  placeSaid: boolean
  voiceChannelId: string | null
  campaignId: string | null
  quorum: {
    rule: 'quorum' | 'unanimous'
    required: number | null
    saidIn: number
    saidOut: number
    roster: number
    met: boolean
    confirmed: boolean
    state: string
    slipped: boolean
  }
  roster: {
    userId: string
    name: string
    intent: Intent | null
    /** Neither a ghost nor somebody off the roster is counted. */
    ghost: boolean
    onRoster: boolean
    /** Out, and the GM already plays without them. */
    excused: boolean
    attended: boolean | null
    corrected: boolean
    note: string | null
  }[]
  threadUrl: string | null
  eventUrl: string | null
  sync: {
    state: 'not-projected' | 'synced' | 'failing'
    syncedAt: number | null
    lastError: string | null
  }
  logs: { id: number; author: string; authorName: string; body: string; createdAt: number }[]
  can: {
    poll: boolean
    lock: boolean
    /** Somebody is out and holds it up, or was and a date poll for it is still open. */
    playWithout: boolean
    /** To come: another time or place. Locked, only its closing time and place. */
    change: boolean
    cancel: boolean
    /** Called off, and still to come. */
    restore: boolean
    neverHappened: boolean
  }
  /** Whether what happens to it is posted in Discord. */
  tellsDiscord: boolean
  /** Marks exactly who holds it up now. */
  outKey: string
  openPollIds: string[]
}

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
  | { act: 'play'; out: string }
  | { act: 'restore' }
  | ({ act: 'change' } & SessionChange)
  | { act: 'cancel'; played?: boolean }
  | { act: 'poll'; slots: { startsAt: number; endsAt: number }[] }

/** A session's own actions; afterwards the session, its table and the agenda are read again. */
export function useSessionAct(id: string, campaignId: string | null) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (action: SessionAct) => {
      const { act, ...body } = action
      return api<unknown>(`/api/v1/sessions/${encodeURIComponent(id)}/${act}`, {
        method: 'POST',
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
