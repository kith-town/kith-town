import type {
  CampaignCardAnswer,
  CampaignCardData,
  CampaignCardStanding,
  CampaignCardTally
} from './campaign-card-data'

/**
 * A table on Kith as a game site's Worker reads it (`ManagedTable` from
 * `@kithtown/client`'s `managedTable`): the fields `memberCampaign` reads.
 */
export interface MemberTable {
  readonly campaignId: string
  readonly name: string
  readonly url: string
  readonly runs: boolean
  /** Whether it has concluded; left out, it is still going. */
  readonly concluded?: boolean | undefined
  /** Whether they may play again with its group, now it has concluded. */
  readonly again?: boolean | undefined
  /** Whether they are its GM; left out, `runs` says. */
  readonly gm?: boolean | undefined
  /** Whether they have a seat at it. */
  readonly member?: boolean | undefined
  readonly next: {
    readonly startsAt: number
    /** As Kith writes it on a calendar: the campaign's name, then the session's own. */
    readonly title?: string | undefined
    readonly campaignName?: string | null | undefined
    /** Its GM's word to the party. */
    readonly note?: string | null | undefined
    readonly canAnswer: boolean
    readonly myIntent: CampaignCardAnswer | null
    readonly tally: CampaignCardTally
    readonly endsAt?: number | undefined
    readonly state?: string | undefined
    readonly inJeopardy?: boolean | undefined
    readonly quorum?:
      | {
          readonly rule: string
          readonly met: boolean
          readonly confirmed: boolean
          readonly required: number | null
          readonly saidIn: number
        }
      | undefined
  } | null
  readonly calledOff?: readonly { readonly startsAt: number }[] | undefined
  readonly upcoming?: readonly { readonly startsAt: number }[] | undefined
  readonly channel: { readonly guildId: string; readonly channelId: string } | null
  readonly recent: readonly {
    readonly number: number | null
    /** Oldest first, as Kith lists them. */
    readonly recaps: readonly { readonly body: string; readonly byPlayer?: boolean }[]
  }[]
}

/**
 * A site's Kith table as the member card's `campaign`: next session, tally,
 * the reader's answer (when they may give one), channel, the sessions after
 * it and the newest recap. The public fields it has no word for are left
 * empty; the member card does not draw them. Call it where the card renders:
 * this module defines the element, so a Worker hands the table through instead.
 */
export function memberCampaign(table: MemberTable): CampaignCardData {
  const next = table.next
  const now = Date.now() / 1000
  const quorum = next?.quorum
  const played = table.recent.find(session => session.recaps.length > 0)
  // Kith lists a session's recaps oldest first: the card shows its GM's latest, or a player's.
  const recap = played?.recaps.filter(one => !one.byPlayer).at(-1) ?? played?.recaps.at(-1)
  const channel = table.channel
  return {
    slug: table.campaignId,
    name: table.name,
    state: 'RUNNING',
    concluded: table.concluded,
    again: table.again,
    open: false,
    system: null,
    tagline: null,
    url: table.url,
    imageUrl: null,
    logoUrl: null,
    next: next?.startsAt ?? null,
    sessionName: next ? nameOf(next) : undefined,
    note: next?.note,
    players: 0,
    capacity: null,
    role: (table.gm ?? table.runs) ? 'gm' : 'player',
    tally: next?.tally,
    seated: table.member,
    // A page read before it began still says it takes answers.
    answer: next?.canAnswer && next.startsAt > now ? next.myIntent : undefined,
    said: next?.myIntent,
    channel: channel
      ? { url: `https://discord.com/channels/${channel.guildId}/${channel.channelId}` }
      : null,
    standing: next ? standingOf(next, now) : undefined,
    needs: quorum?.required != null ? Math.max(0, quorum.required - quorum.saidIn) : undefined,
    countedIn: next?.quorum?.rule === 'unanimous',
    calledOff: table.calledOff?.map(session => session.startsAt),
    upcoming: table.upcoming?.map(session => session.startsAt),
    recap: played && recap ? { session: played.number, text: recap.body } : null
  }
}

/** The session's own name: its calendar title less the campaign's, which the card says already. */
function nameOf({ title, campaignName }: NonNullable<MemberTable['next']>): string | undefined {
  const lead = `${campaignName} — `
  return campaignName && title?.startsWith(lead) ? title.slice(lead.length) : undefined
}

function standingOf(
  next: NonNullable<MemberTable['next']>,
  now: number
): CampaignCardStanding | undefined {
  const begun = next.endsAt !== undefined && next.startsAt <= now && now < next.endsAt
  if (begun && !next.inJeopardy) return 'now'
  const { rule, met, required, confirmed } = next.quorum ?? {}
  // Counting heads, the players' own answers settle it, whether or not Kith has marked it.
  const short = rule === 'quorum' && required != null && !met
  // An Out while another date is being voted on is a hold Kith hasn't marked.
  const objected = rule === 'unanimous' && met === false
  if (objected || (next.inJeopardy && !short)) return 'hold'
  if (next.state === 'LOCKED') return 'locked'
  return short && !confirmed ? 'short' : undefined
}
