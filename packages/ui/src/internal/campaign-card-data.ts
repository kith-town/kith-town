// What `<st-campaign-card>` is handed. Types only: `campaign-card.ts` exports them.

/** One campaign, as Kith.town shows it to anybody: its public directory entry. */
export interface CampaignCardData {
  readonly slug: string
  readonly name: string
  /** RUNNING, FORMING (still finding its players) or HIATUS (on a break). */
  readonly state: 'RUNNING' | 'FORMING' | 'HIATUS'
  /** It has concluded, for good: the member card says so, and offers nothing to set up. */
  readonly concluded?: boolean | undefined
  /** The reader is the GM who may play again with its group. */
  readonly again?: boolean | undefined
  /** Takes signups right now. */
  readonly open: boolean
  /** The game it plays: "Daggerheart". */
  readonly system: string | null
  readonly tagline: string | null
  /** The pitch as plain text, shown when there is no tagline. */
  readonly description?: string | null | undefined
  /** Where the card links: the campaign's page. */
  readonly url: string
  /** The art across its top. */
  readonly imageUrl: string | null
  /** Its logo, worn over the art; without one, its initial. */
  readonly logoUrl: string | null
  /** Unix seconds of its next session, if one is on the calendar. */
  readonly next: number | null
  readonly players: number
  readonly capacity: number | null
  /** How many sessions it has played, said of one that has concluded. */
  readonly played?: number | undefined
  /** Its GM's name, where the reader may know it. The public directory names no people. */
  readonly lead?: string | null | undefined
  /** The reader is in it: the card is tagged. */
  readonly mine?: boolean | undefined
  /** The reader asked to join and waits for its GM: the card is tagged with that. */
  readonly asked?: boolean | undefined

  // What only the people on the table see: the `member` variant reads these.

  /** The reader's place at the table: a GM gets "set it up" words where a player would get none. */
  readonly role?: 'gm' | 'player' | undefined
  /** Has a seat at it, so is offered reminders by email when it has no channel. */
  readonly seated?: boolean | undefined
  /** The number of the next session: "Session 12". */
  readonly session?: number | null | undefined
  /** What the next session is called, said in place of its number: "Session 0". */
  readonly sessionName?: string | undefined
  /** Its GM's word to the party about the next session: "Level up before Saturday". */
  readonly note?: string | null | undefined
  /** Who is at the table and their answer for the next session. */
  readonly attendance?: readonly CampaignCardSeat[] | undefined
  /** How many said each answer, when the names are not given (`attendance` wins). */
  readonly tally?: CampaignCardTally | undefined
  /**
   * The reader's own answer for the next session. `null` is no answer yet;
   * left out, the reader cannot answer (no session, or not seated) and the
   * buttons are not drawn.
   */
  readonly answer?: CampaignCardAnswer | null | undefined
  /** What the reader said, shown as words when `answer` is left out: answers are closed. */
  readonly said?: CampaignCardAnswer | null | undefined
  /** The table's Discord channel; `null` when it has none yet. */
  readonly channel?: CampaignCardChannel | null | undefined
  /**
   * How the next session stands: being played right now, `locked` (going ahead,
   * and answers are closed), on hold (it may move or be called off), or `short` of the
   * answers it `needs`. Left out, it is simply on the calendar.
   */
  readonly standing?: CampaignCardStanding | undefined
  /** How many more Ins a `short` session needs. */
  readonly needs?: number | undefined
  /** Silence counts as In at this table: said beside the buttons until the reader answers. */
  readonly countedIn?: boolean | undefined
  /** Unix seconds of sessions called off before the next one. */
  readonly calledOff?: readonly number[] | undefined
  /** Unix seconds of the sessions after the next one. */
  readonly upcoming?: readonly number[] | undefined
  /** The last recap; `null` when there is none. */
  readonly recap?: CampaignCardRecap | null | undefined
}

export type CampaignCardVariant = 'public' | 'member'

export type CampaignCardStanding = 'now' | 'locked' | 'hold' | 'short'

/**
 * Why the member card has no campaign to show: still being read, still being
 * set up on Kith.town, Kith.town not answering, or no seat at its table.
 */
export type CampaignCardWaiting = 'loading' | 'setup' | 'away' | 'unseated'

/** An answer for a session: coming, perhaps, or not. */
export type CampaignCardAnswer = 'in' | 'maybe' | 'out'

/** One person at the table and their answer for the next session. */
export interface CampaignCardSeat {
  readonly name: string
  readonly answer: CampaignCardAnswer | null
}

/** How many answered in, maybe and out. */
export interface CampaignCardTally {
  readonly in: number
  readonly maybe: number
  readonly out: number
}

export interface CampaignCardChannel {
  /** "the-long-haul", without the #; left out, the card says `channel-name-label`. */
  readonly name?: string | null | undefined
  /** The Discord server it is on. */
  readonly server?: string | null | undefined
  readonly url: string
}

export interface CampaignCardRecap {
  readonly session?: number | null | undefined
  /** Plain text, shown whole. */
  readonly text: string
}
