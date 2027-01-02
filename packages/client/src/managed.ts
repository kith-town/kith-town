import type { AfterSession, AgendaEntry, KithClient, PastSession } from './index'
import { KITH_SITE } from './origin'

/** A Discord channel, as a game site's bot posts to it. */
export interface KithChannel {
  readonly guildId: string
  readonly channelId: string
}

const CHANNEL_URL = /^https:\/\/discord\.com\/channels\/(\d{17,20})\/(\d{17,20})$/

/** The channel a `https://discord.com/channels/<guild>/<channel>` link names, or `null`. */
export function kithChannel(url: string | null | undefined): KithChannel | null {
  const match = CHANNEL_URL.exec(url ?? '')
  return match?.[1] === undefined || match[2] === undefined
    ? null
    : { guildId: match[1], channelId: match[2] }
}

/** How many played sessions, with their recaps, a site's panel is given. */
export const MANAGED_RECENT = 3

/** How many sessions after the next one a site's panel is given. */
export const MANAGED_UPCOMING = 3

/** Sessions in these states won't be played again. */
const OVER: ReadonlySet<string> = new Set(['CANCELLED', 'PLAYED'])

/** A campaign's page on kith.town. */
export function kithCampaignUrl(campaignId: string): string {
  return `${KITH_SITE}/campaigns/${encodeURIComponent(campaignId)}`
}

/** What a game site shows of a table managed on Kith, for the person it asked as. */
export interface ManagedTable {
  readonly campaignId: string
  /** The campaign's name on Kith. */
  readonly name: string
  /** Its page on kith.town. */
  readonly url: string
  /** Whether the person has a seat at it. */
  readonly member: boolean
  /** Whether the person runs it, so may link a site's game to it or unlink it. */
  readonly runs: boolean
  /** Whether the person schedules it: its GM, or whoever runs its circle. */
  readonly gm: boolean
  /** Whether it has concluded, for good: nothing is next, whatever is still on its calendar. */
  readonly concluded: boolean
  /** The session being played now, else the next still to play; `null` when there is none. */
  readonly next: AgendaEntry | null
  /** One whose time came while it was on hold, until its end: the table may be playing it anyway. */
  readonly held?: AgendaEntry
  /** Sessions called off before `next` (all of them when there is none), soonest first. */
  readonly calledOff: readonly AgendaEntry[]
  /** The sessions on the calendar after `next`, soonest first (up to `MANAGED_UPCOMING`). */
  readonly upcoming: readonly AgendaEntry[]
  /**
   * Its Discord channel, for the person at it or running its circle, so the
   * site's bot posts the table's rolls there; `null` when it has none or the
   * person may not see it.
   */
  readonly channel: KithChannel | null
  /**
   * Its last few played sessions, newest first, each with its recaps (empty
   * unless the person sits at it or runs its circle).
   */
  readonly recent: readonly PastSession[]
  /**
   * The last session, for two weeks or until another is being played: for its GM what is left to
   * do after it (`writeUrl`, `dateUrl`), for anybody in it its recap and the next date.
   */
  readonly after?: AfterSession
  /** It has concluded, and they are the GM who may play again with its group, and hasn't yet. */
  readonly again?: true
  /** The concluded campaign its GM made it from, for somebody who was in that one. */
  readonly follows?: { readonly id: string; readonly name: string }
}

/** Why there is no table to show: Kith can't be asked just now, or it won't show this person one. */
export type ManagedTableMissing = 'away' | 'refused'

/** The refusals that are about the person asking: anything else is Kith having trouble. */
const REFUSED: ReadonlySet<unknown> = new Set(['unauthenticated', 'forbidden', 'not_found'])

/**
 * A table managed on Kith, as a game site's Worker shows it beside its own game,
 * read through KithGateway (`kithGateway(env.KITH, discordId)`), or why there is
 * none, so the site can say which. Its game plays on either way.
 *
 * A bad request (`invalid`) still throws, since that is the site's bug, and so
 * does an answer not in the shape the contract promises.
 */
export async function readManagedTable(
  kith: KithClient,
  campaignId: string
): Promise<ManagedTable | ManagedTableMissing> {
  let read: Awaited<ReturnType<KithClient['campaignTable']>>
  try {
    read = await kith.campaignTable(campaignId)
  } catch (error) {
    // A KithError, read by its shape: index.ts re-exports this file, so it can't import the class.
    const code = error instanceof Error && 'code' in error ? error.code : undefined
    if (code === 'invalid') throw error
    if (REFUSED.has(code)) return 'refused'
    // The page only leaves its section out: said where somebody is told of it.
    console.error('Kith.town could not be asked for a campaign', campaignId, error)
    return 'away'
  }
  const { campaign, sessions } = read
  const concluded = campaign.listing.state === 'CONCLUDED'
  // Concluding leaves the sessions it still had on the calendar as they are.
  const upcoming = concluded ? [] : sessions.upcoming
  const coming = upcoming.filter(session => !OVER.has(session.state))
  // Kith lets the same people name a campaign's sessions as schedule them.
  const gm = campaign.canEdit || campaign.canName
  const next = (concluded ? null : sessions.underway) ?? coming.shift() ?? null
  return {
    campaignId: campaign.id,
    name: campaign.listing.name,
    url: kithCampaignUrl(campaign.id),
    member: campaign.member,
    runs: campaign.canEdit,
    gm,
    concluded,
    next,
    ...(sessions.held && !concluded ? { held: sessions.held } : {}),
    calledOff: upcoming.filter(
      session =>
        session.state === 'CANCELLED' && (next === null || session.startsAt < next.startsAt)
    ),
    upcoming: coming.slice(0, MANAGED_UPCOMING),
    channel: kithChannel(campaign.listing.channelUrl),
    // Kith's past holds everything begun, the one being played with it.
    recent: sessions.past
      .filter(session => session.sessionId !== sessions.underway?.sessionId)
      .slice(0, MANAGED_RECENT),
    ...(sessions.after ? { after: sessions.after } : {}),
    ...(campaign.again ? { again: true as const } : {}),
    ...(campaign.follows ? { follows: campaign.follows } : {})
  }
}

/** `readManagedTable` for a site that only leaves its panel out: `null` whatever the reason. */
export async function managedTable(
  kith: KithClient,
  campaignId: string
): Promise<ManagedTable | null> {
  const table = await readManagedTable(kith, campaignId)
  return typeof table === 'string' ? null : table
}
