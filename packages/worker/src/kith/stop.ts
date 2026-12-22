// The stop sign on a game site, as every site's live room runs it (see ./index.ts).
//
// Kith.town runs the stop sign for a linked campaign: it keeps the presses,
// posts the alert, tells the GM who, and tells each game site whenever the sign
// goes up or comes down (`KithSite.stopped`). A site's room keeps a copy, so the
// pause is on every open screen at once and still works while Kith.town is away.
//
// Each press has an id from the moment it is made, so the two copies meet in
// whatever order they hear of each other: a press taken down here is remembered,
// and what Kith.town says of it later never puts it back up.
import type { KithClient } from '@kithtown/client'
import type { KithPersonInput } from './names'
import { kithNames } from './names'
import { KITH_CAMPAIGN_ID } from './told'

/** A stop sign's press, as a site's room keeps it. */
export interface StopPress {
  readonly id: string
  /** The site's own id for whoever pressed it; null for somebody with no account here. */
  readonly account: string | null
  /** Their name, for the GM alone. Blank once they have left. */
  readonly name: string
  /** The site's id for whoever was GM when it was pressed: the only one ever told the name. */
  readonly gm: string | null
  /** Kith.town has it too, so it comes down here when it does there. */
  readonly onKith: boolean
}

/** One campaign's stop sign, as a site's room keeps it: plain JSON. */
export interface StopState {
  /** When the pause went up (ms); null while the sign is down. */
  readonly at: number | null
  readonly presses: readonly StopPress[]
  /** The presses taken down lately. */
  readonly lifted: readonly string[]
  /** When the last pause to be over went up; 0 for none. */
  readonly over: number
  /** The newest word from Kith.town (`StoppedInput.rev`). */
  readonly heard: number
}

/** A campaign whose stop sign was never pressed. */
export const NO_STOP: StopState = { at: null, presses: [], lifted: [], over: 0, heard: 0 }

/** How many taken-down presses are remembered. */
const LIFTED_KEPT = 50

/** Whoever is looking at the campaign, or pressing. */
export interface StopViewer {
  readonly account: string
  /** They run the campaign. */
  readonly runs: boolean
}

/** The sign while it is up, as one person sees it. Send `by` to nobody but the GM. */
export interface StopSeen {
  readonly at: number
  readonly mine: boolean
  readonly mayLift: boolean
  /** Who pressed it, for the GM alone: never the GM themselves. */
  readonly by?: string
}

/** Each pause has a time of its own, later than the last one's. */
const upSince = (state: StopState, now: number): number => state.at ?? Math.max(now, state.over + 1)

const down = (state: StopState, ids: readonly string[]): StopState => ({
  ...state,
  at: null,
  presses: [],
  lifted: [...new Set([...state.lifted, ...ids])].slice(-LIFTED_KEPT),
  over: state.at ?? state.over
})

/** Somebody presses it. Pressed again by them while it is up, it is the same press (its `id` is answered). */
export function pressStop(
  state: StopState,
  press: Omit<StopPress, 'account' | 'onKith'> & { readonly account: string },
  now: number
): { state: StopState; id: string } {
  const before =
    state.at === null ? undefined : state.presses.find(p => p.account === press.account)
  if (before) return { state, id: before.id }
  const presses = [...(state.at === null ? [] : state.presses), { ...press, onKith: false }]
  return { state: { ...state, at: upSince(state, now), presses }, id: press.id }
}

/** Kith.town took the press `id`, as `kithId`: another where it had one of theirs already. */
export function stopTaken(state: StopState, id: string, kithId: string): StopState {
  if (!state.presses.some(p => p.id === id)) return state
  const known = id !== kithId && state.presses.some(p => p.id === kithId)
  return {
    ...state,
    // Theirs from before, taken down here since: it stands for this one now.
    lifted: state.lifted.filter(gone => gone !== kithId),
    presses: state.presses.flatMap(p =>
      p.id !== id ? [p] : known ? [] : [{ ...p, id: kithId, onKith: true }]
    )
  }
}

/** The GM may take it down, and whoever pressed it, until somebody else has too: then it is the GM's. */
function mayLift({ presses }: StopState, { account, runs }: StopViewer): boolean {
  return runs || (presses.length > 0 && presses.every(p => p.account === account))
}

/**
 * Take down the pause the viewer saw go up at `at`: a newer one stays up. The
 * presses it was, for Kith.town ({@link resumeKithStop}), or null when it isn't theirs to take down.
 */
export function liftStop(
  state: StopState,
  viewer: StopViewer,
  at: number
): { state: StopState; ids: readonly string[] } | null {
  if (state.at === null || state.at !== at) return { state, ids: [] }
  if (!mayLift(state, viewer)) return null
  const ids = state.presses.map(p => p.id)
  return { state: down(state, ids), ids }
}

/** The sign as `viewer` sees it, or null while it is down. */
export function stopSeen(state: StopState, viewer: StopViewer): StopSeen | null {
  if (state.at === null) return null
  const others = state.presses.filter(p => p.account !== viewer.account)
  const told = others.filter(p => viewer.runs && p.gm === viewer.account)
  const names = [...new Set(told.map(p => p.name).filter(Boolean))]
  return {
    at: state.at,
    mine: others.length < state.presses.length,
    mayLift: mayLift(state, viewer),
    ...(names.length > 0 ? { by: names.join(' and ') } : {})
  }
}

/** Somebody left the campaign, or their account is gone: the pause stays up, with nothing left of whose it was. */
export function forgetStopPresser(state: StopState, account: string): StopState {
  return {
    ...state,
    presses: state.presses.map(p => (p.account === account ? { ...p, account: null, name: '' } : p))
  }
}

/** One press that is up on Kith.town. */
export interface StopUp {
  id: string
  /** Who pressed it, as Kith names people to a site. */
  person: KithPersonInput
  /** Their name, for `gm` alone. */
  name: string
  /** The one person told: the campaign's GM on Kith when it was pressed. Null, and nobody is. */
  gm: KithPersonInput | null
}

/**
 * A Kith campaign's stop sign, for `KithSite.stopped`: every press that is up,
 * none when it is down. Told on every change, and again until the site
 * answers, so taking the same word twice changes nothing.
 */
export interface StoppedInput {
  kithCampaignId: string
  /** When this was so: an older word than the last one heard is let go. */
  rev: number
  up: StopUp[]
}

/** What a site answers {@link StoppedInput} with. */
export interface StoppedAnswer {
  ok: true
  /** The presses Kith.town still has up that were taken down on the site ({@link hearKithStop}). */
  lifted: string[]
}

/** {@link StoppedInput}, checked: each person by the names a site finds them by. */
export interface StopTold {
  readonly kithCampaignId: string
  readonly rev: number
  readonly up: readonly {
    readonly id: string
    readonly names: string[]
    readonly name: string
    /** The GM the name is for; none, and nobody is shown it. */
    readonly gm: string[]
  }[]
}

const PRESS_ID = /^[A-Za-z0-9_-]{1,64}$/
const UP_MAX = 50

/** `stopped`'s input, checked, or null when it is ill-formed. */
export function stoppedOf(raw: unknown): StopTold | null {
  const { kithCampaignId, rev, up } = (raw ?? {}) as Partial<Record<keyof StoppedInput, unknown>>
  if (typeof kithCampaignId !== 'string' || !KITH_CAMPAIGN_ID.test(kithCampaignId)) return null
  if (typeof rev !== 'number' || !Number.isFinite(rev) || !Array.isArray(up)) return null
  const presses: StopTold['up'][number][] = []
  for (const press of up.slice(0, UP_MAX) as Partial<Record<keyof StopUp, unknown>>[]) {
    if (typeof press?.id !== 'string' || !PRESS_ID.test(press.id)) return null
    const name = typeof press.name === 'string' ? press.name.slice(0, 100) : ''
    presses.push({ id: press.id, names: kithNames(press.person), name, gm: kithNames(press.gm) })
  }
  return { kithCampaignId, rev, up: presses }
}

/**
 * What Kith.town says of the sign, taken: up or down here as it is there. A
 * press made here that Kith.town has not taken yet stays up. `lifted` is what it
 * still has up that was taken down here, which the site answers Kith.town with.
 */
export function hearKithStop(
  state: StopState,
  told: {
    readonly rev: number
    readonly up: readonly Pick<StopPress, 'id' | 'account' | 'name' | 'gm'>[]
  },
  now: number
): { state: StopState; lifted: string[] } {
  const over = new Set(state.lifted)
  const lifted = told.up.filter(p => over.has(p.id)).map(p => p.id)
  if (told.rev < state.heard) return { state, lifted }
  const up = told.up.filter(p => !over.has(p.id))
  const ids = new Set(up.map(p => p.id))
  const had = new Set(state.presses.map(p => p.id))
  const kept = state.presses.filter(p => ids.has(p.id) || !p.onKith)
  const gone = state.presses.filter(p => !kept.includes(p)).map(p => p.id)
  const presses = [
    ...kept.map(p => {
      const theirs = up.find(({ id }) => id === p.id)
      // Kith.town's GM is who was told, whoever runs it here.
      return theirs ? { ...p, gm: theirs.gm, onKith: true } : p
    }),
    ...up
      .filter(p => !had.has(p.id))
      .map(({ id, account, name, gm }) => ({ id, account, name, gm, onKith: true }))
  ]
  const heard = { ...state, heard: told.rev }
  if (presses.length === 0) return { state: state.at === null ? heard : down(heard, gone), lifted }
  return {
    state: {
      ...heard,
      at: upSince(state, now),
      presses,
      lifted: [...state.lifted, ...gone].slice(-LIFTED_KEPT)
    },
    lifted
  }
}

/** What came of the alert in Discord, for whoever pressed it. */
export interface StopAlert {
  readonly posted: boolean
  /** Sent, but Discord never said so: it may be up. */
  readonly unconfirmed: boolean
  /** Kith.town has it and keeps trying. */
  readonly trying: boolean
}

/** The client's answer to a press. */
type Pressed = Awaited<ReturnType<KithClient['stop']>>

/**
 * A press told off the site: to Kith.town, which runs the alert, and only where
 * Kith.town can't be told or has no channel for the campaign, by the site's own
 * bot (`post`). Where Kith.town doesn't answer in time the bot posts all the
 * same: a table told twice is better than one not told. Never throws.
 */
export async function tellStop({
  press,
  post
}: {
  /** The press sent to Kith.town ({@link pressKithStop}); null for a campaign not linked there. */
  press: (() => Promise<Pressed>) | null
  /** The site's bot, to the channel it has for the campaign: posted, surely not, or it can't tell. */
  post: () => Promise<'sent' | 'unsure' | 'no'>
}): Promise<StopAlert & { kithId: string | null }> {
  const failed = (what: string) => (error: unknown) => {
    console.error(`[stop sign] ${what}`, error)
    return null
  }
  const taken = press && (await press().catch(failed('Kith.town did not take the press')))
  const kithId = taken?.id ?? null
  if (taken) {
    const { channel, posted, unconfirmed, postGaveUp } = taken
    if (posted || unconfirmed || (channel && !postGaveUp))
      return { kithId, posted, unconfirmed, trying: !posted && !unconfirmed }
  }
  const how = (await post().catch(failed('the site’s bot did not post'))) ?? 'no'
  return { kithId, posted: how === 'sent', unconfirmed: how === 'unsure', trying: false }
}
