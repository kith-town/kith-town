import { escapeMarkdown } from '../discord/markdown.ts'
import { encodeCustomId } from '../discord/custom-id.ts'
import { ButtonStyle, ComponentType } from '../discord/types.ts'
import type { MessagePayload } from '../attendance/render.ts'

/**
 * The poll post, as a pure function of rows.
 *
 * The same shape `src/attendance/render.ts` proved: the clock arrives as an
 * argument, nothing is fetched, nothing is read back out of a message. What a
 * click renders is exactly what a test can render.
 *
 * **The answer is a select rather than buttons**, and that is a Discord
 * constraint doing the designing: five buttons to a row and five rows means
 * twenty-five, but a poll with ten dates and a yes/no for each is twenty buttons
 * before Refresh, and the post becomes a wall. One `STRING_SELECT` with one
 * option per date says the same thing in one component, and Discord sends back
 * the *complete* selection every time — which is why the write one slice up is a
 * replacement rather than a toggle.
 *
 * `min_values: 0` is load-bearing: an empty selection is a real answer, "none of
 * these work", and a select that cannot be emptied cannot say it.
 */
export const MAX_DATES = 10

export interface PollDateRow {
  id: string
  startsAt: number
  endsAt: number
  /** How many people have said this one works. */
  yes: number
  outcome: 'open' | 'won' | 'lost' | 'withdrawn'
}

export interface PollView {
  poll: {
    id: string
    title: string | null
    status: 'open' | 'closed'
    closesAt: number | null
  }
  dates: PollDateRow[]
  /** How many could answer, so "4 yes" can be read against something. */
  rosterSize: number | null
  /** Its campaign's zone, for the times Discord can't show in each reader's. */
  timeZone: string
  /** What this person has already chosen, so the select comes back prefilled. */
  chosen?: string[]
  asOf: Date
}

export function renderPollPost(view: PollView): MessagePayload {
  const { poll, dates, asOf } = view

  const lines = [`**Which days work?**${poll.title ? ` ${escapeMarkdown(poll.title)}` : ''}`]

  if (poll.status === 'closed') {
    lines.push('-# Closed. These dates won.')
  } else if (poll.closesAt) {
    lines.push(`-# Answers close <t:${poll.closesAt}:R>.`)
  }

  lines.push('')
  lines.push(...dates.map((date, i) => tally(date, i, view.rosterSize)))
  lines.push('', `-# As of <t:${unix(asOf)}:t>. Changed your mind? Answer again; the new one wins.`)

  return {
    content: lines.join('\n'),
    components: poll.status === 'closed' ? [] : components(view),
    // A poll post names nobody. It goes to a channel people are already in, and
    // one that pings the roster every time somebody re-renders it is one people
    // mute.
    allowed_mentions: { parse: [], roles: [] }
  }
}

/**
 * One line per date. `<t:…:F>` renders in each reader's own zone, which is the
 * only way one posted string is right for everybody — and for a question that is
 * entirely about *when*, getting that wrong for half the table is getting the
 * whole post wrong. Numbered as in the menu, whose dates are on the campaign's
 * own clock: that night may be another day here.
 */
function tally(date: PollDateRow, index: number, rosterSize: number | null): string {
  const of = rosterSize === null ? '' : ` of ${rosterSize}`
  const mark = date.outcome === 'won' ? '**✓** ' : date.outcome === 'lost' ? '-# ' : ''
  return `${mark}${index + 1}. <t:${date.startsAt}:F> to <t:${date.endsAt}:t> — ${date.yes}${of}`
}

function components(view: PollView): Record<string, unknown>[] {
  const { poll, dates } = view

  const select = {
    type: ComponentType.STRING_SELECT,
    custom_id: encodeCustomId({ action: 'poll', arg: 'select', target: poll.id }),
    placeholder: 'Which of these work for you?',
    // Zero is an answer. See MAX_DATES above.
    min_values: 0,
    max_values: Math.max(1, Math.min(dates.length, MAX_DATES)),
    /**
     * **No `default`.** It is tempting — "the select comes back prefilled with
     * what this person already said" — and it is wrong on this message, because
     * this message is not this person's.
     *
     * A click answers with UPDATE_MESSAGE, which rewrites the one shared post
     * everybody in the channel is looking at. A `default` computed from the
     * clicker's own rows would be written into that shared post and stay there:
     * the next person to open the select would find somebody else's answer
     * ticked, and clicking Refresh would stamp their own over it. There is no
     * per-viewer rendering of a channel message to hang a prefill on.
     *
     * Each person's answer is in D1, and the tallies above are where it shows.
     * `renderOverride`'s `default` stays as it is — that one renders staged
     * poll-level state, which is the same for every viewer.
     */
    options: dates.slice(0, MAX_DATES).map((date, i) => ({
      label: label(date, i, view.timeZone),
      value: date.id
    }))
  }

  return [
    { type: ComponentType.ACTION_ROW, components: [select] },
    {
      type: ComponentType.ACTION_ROW,
      components: [
        button('Refresh', encodeCustomId({ action: 'poll', arg: 'refresh', target: poll.id })),
        button(
          'Settle the date',
          encodeCustomId({ action: 'poll', arg: 'canon', target: poll.id }),
          ButtonStyle.PRIMARY
        )
      ]
    }
  ]
}

/**
 * A select option's label is plain text (Discord renders no `<t:…>` inside
 * one), so this is the one place in the post that has to name a wall-clock
 * time. It is the campaign's own clock, and says whose; the line above it in
 * the body is in the reader's own zone.
 */
function label(date: PollDateRow, index: number, timeZone: string): string {
  const clock = { hour: 'numeric', minute: '2-digit', timeZone } as const
  const when = new Date(date.startsAt * 1000).toLocaleString('en-US', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...clock
  })
  const until = new Date(date.endsAt * 1000).toLocaleString('en-US', {
    ...clock,
    timeZoneName: 'short'
  })
  return `${index + 1}. ${when} to ${until}`.slice(0, 100)
}

function button(
  label: string,
  customId: string,
  style: number = ButtonStyle.SECONDARY
): Record<string, unknown> {
  return { type: ComponentType.BUTTON, style, label, custom_id: customId }
}

function unix(at: Date): number {
  return Math.floor(at.getTime() / 1000)
}

/**
 * The override view: the rule's answer, preselected, with an Apply button.
 *
 * It replaces the poll post as the organiser's own `UPDATE_MESSAGE` response,
 * which is why it is a rendering of the same message rather than a second one.
 * Everybody else watching the channel sees it change, and that is honest — the
 * poll is being decided in the open.
 *
 * Preselected rather than applied: `win-rule.ts` returns ties whole and this is
 * where a person resolves them. A rule that had no opinion (`organiser_picks`,
 * or nothing reaching a threshold) opens with nothing selected, which reads
 * correctly as "you decide".
 */
export function renderOverride(view: PollView, proposed: string[]): MessagePayload {
  const { poll, dates } = view

  const select = {
    type: ComponentType.STRING_SELECT,
    custom_id: encodeCustomId({ action: 'poll', arg: 'pick', target: poll.id }),
    placeholder: 'Which dates won?',
    min_values: 0,
    max_values: Math.max(1, Math.min(dates.length, MAX_DATES)),
    options: dates.slice(0, MAX_DATES).map((date, i) => ({
      label: label(date, i, view.timeZone),
      value: date.id,
      default: proposed.includes(date.id)
    }))
  }

  return {
    content: [
      `**Closing the poll.**${poll.title ? ` ${escapeMarkdown(poll.title)}` : ''}`,
      dates.length === 0
        ? 'Every date has gone by. Hit Apply to close it with none picked.'
        : proposed.length
          ? 'Kith.town picked the dates below by its rule. Fix them if it got it wrong, then hit Apply.'
          : 'Kith.town’s rule couldn’t pick a winner. Choose the dates yourself, then hit Apply.',
      '',
      ...dates.map((date, i) => tally(date, i, view.rosterSize))
    ].join('\n'),
    components: [
      // Discord takes no select with nothing in it.
      ...(dates.length ? [{ type: ComponentType.ACTION_ROW, components: [select] }] : []),
      {
        type: ComponentType.ACTION_ROW,
        components: [
          button(
            'Apply',
            encodeCustomId({ action: 'poll', arg: 'apply', target: poll.id }),
            ButtonStyle.SUCCESS
          )
        ]
      }
    ],
    allowed_mentions: { parse: [], roles: [] }
  }
}

/**
 * The notice that goes up when answering closes.
 *
 * A **new message** in the poll's channel, not an edit of the poll post: there
 * is nothing to edit under send-only, and no code path here that could. It says
 * where the tallies landed and asks the organiser to settle it, because the poll
 * post itself cannot be disarmed and cannot say so.
 */
export function pollClosedNotice(view: PollView): MessagePayload {
  const { poll, dates } = view
  const best = Math.max(0, ...dates.map(date => date.yes))

  return {
    content: [
      // The button isn't named: a post from before may still call it Canonise.
      `**Answers are in.**${poll.title ? ` ${escapeMarkdown(poll.title)}` : ''}`,
      ...dates.map((date, i) => tally(date, i, view.rosterSize)),
      '',
      best > 0
        ? 'Whoever runs it settles the date, with the last button on the poll above or in their Kith.town Inbox.'
        : 'Nobody can make any of these. Oof. Whoever runs it can close the poll, with its last button or in their Kith.town Inbox, or leave it open.'
    ].join('\n'),
    components: [],
    allowed_mentions: { parse: [], roles: [] }
  }
}
