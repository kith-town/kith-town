import type { PersonId } from '../people.ts'
import { encodeCustomId } from '../discord/custom-id.ts'
import { escapeMarkdown } from '../discord/markdown.ts'
import { ButtonStyle, ComponentType, type Interaction } from '../discord/types.ts'
import { sessionTitle, type ProjectionTarget } from '../projection/target.ts'
import { LIMIT, type MessagePayload } from './render.ts'

/** One row of the register, as the correction post shows it. */
export interface RegisterRow {
  userId: PersonId
  name: string
  attended: boolean
  /** Whether a person said so, as opposed to Kith having assumed it. */
  corrected: boolean
  /**
   * What they played on a multi day, in whoever ran it's own words. Null
   * everywhere else, and null on a multi day nobody has filled it in for —
   * which is most of them, because it is optional and meant to be.
   */
  tablesPlayed?: string | null
}

/**
 * The correction post: the register, and one toggle per person.
 *
 * Kith assumed this from what people said, and the assumption is wrong often
 * enough to be worth a post — somebody says in and does not come, somebody turns
 * up who never clicked. The toggles are the organiser's, and each click rewrites
 * this message as its own response, which is the one rewrite send-only allows.
 *
 * Discord gives five buttons a row and five rows, so twenty-five people fit. A
 * bigger table than that says so rather than silently dropping the rest — the
 * whole point of this post is that the register is complete.
 */
/**
 * Twenty, not twenty-five, and **Recap** is why.
 *
 * Discord gives five buttons a row and five rows. Twenty-five toggles is all
 * five rows, which left nothing for a button underneath — fine while there was
 * no button underneath. Every correction post now carries one, so the toggles
 * get four rows and the sixth row that twenty-five would need does not exist:
 * Discord rejects the message outright rather than truncating it.
 *
 * Dropping five names rather than dropping the button is the right way round,
 * and for the reason the multi-day case already gave: the console corrects a
 * register and there is a line on the post saying so, but nothing else writes a
 * recap or records what somebody played.
 *
 * One number, because the toggles and the row under them share the post's
 * component budget.
 */
const MAX_TOGGLES = 20

export function correctionPost(
  target: ProjectionTarget,
  register: RegisterRow[],
  asOf: Date
): MessagePayload {
  const shown = register.slice(0, MAX_TOGGLES)
  const dropped = register.length - shown.length

  // The same three-pass ladder the attendance post and the signup post climb,
  // and for the same reason: over two thousand characters is not a post that
  // reads badly, it is a post Discord rejects — and `attendance.assume` would
  // retry it into the identical 400 for ever. Twenty free-text lines of a
  // hundred and forty characters each is three and a half thousand on their
  // own, so this is reachable on a long roster.
  //
  // What is shed: the list of names. The count and the toggles are what the
  // post is for, and they survive.
  let content = correctionBody(target, register, dropped, asOf, { names: true })
  if (content.length > LIMIT) {
    content = correctionBody(target, register, dropped, asOf, { names: false })
  }

  return {
    content,
    components: [
      ...rowsOf(shown.map(row => toggle(target.session.id, row))),
      afterRow(target.session.id)
    ],
    allowed_mentions: { parse: [], roles: [] }
  }
}

function correctionBody(
  target: ProjectionTarget,
  register: RegisterRow[],
  dropped: number,
  asOf: Date,
  detail: { names: boolean }
): string {
  const came = register.filter(row => row.attended)
  const names =
    detail.names && came.length > 0
      ? ` — ${came.map(row => escapeMarkdown(row.name)).join(', ')}`
      : ''
  const lines = [
    `**Who came?** ${escapeMarkdown(sessionTitle(target))}`,
    `${came.length} of ${register.length}${names}`,
    '',
    'Kith.town guessed this from what people said. Tap anybody it got wrong.'
  ]

  if (dropped > 0) {
    lines.push(
      `-# ${dropped} more on the roster than there are buttons; correct those on the session’s page on the site.`
    )
  }
  lines.push(`-# As of <t:${Math.floor(asOf.getTime() / 1000)}:R>.`)

  return lines.join('\n')
}

/**
 * The row under the toggles: **Recap**, and **Game was cancelled**.
 *
 * One row rather than two, because a row holds five buttons and the toggles
 * above have already spent most of the post's component budget — a second row
 * for one button would cost a toggle.
 */
export function afterRow(sessionId: string): Record<string, unknown> {
  return {
    type: ComponentType.ACTION_ROW,
    components: [
      {
        type: ComponentType.BUTTON,
        style: ButtonStyle.SECONDARY,
        label: 'Recap',
        custom_id: encodeCustomId({ action: 'recap', target: sessionId })
      },
      // The GM's own post (it goes to them by DM), so the GM's own answer: it
      // never happened.
      {
        type: ComponentType.BUTTON,
        style: ButtonStyle.DANGER,
        label: GAME_WAS_CANCELLED,
        custom_id: encodeCustomId({ action: 'nogame', target: sessionId })
      }
    ]
  }
}

export const GAME_WAS_CANCELLED = 'Game was cancelled'

/**
 * How a toggle names a person: by the end of their id, which with a session's
 * could pass Discord's 100 characters whole. An id from before #360 is a
 * Discord's, named whole, or `account:<id>`, with the colon a custom id is
 * split on.
 */
export const toggleKey = (person: PersonId): string =>
  /^\d+$/.test(person) ? person : person.replaceAll(':', '-').slice(-12)

function toggle(sessionId: string, row: RegisterRow): Record<string, unknown> {
  return {
    type: ComponentType.BUTTON,
    // Green for came, grey for did not. A corrected row keeps the tick that says
    // a person decided it rather than Kith guessing.
    style: row.attended ? ButtonStyle.SUCCESS : ButtonStyle.SECONDARY,
    label: `${row.attended ? '✓' : '✗'} ${row.name}`.slice(0, 80),
    custom_id: encodeCustomId({ action: 'attended', arg: toggleKey(row.userId), target: sessionId })
  }
}

/** Whether the button just tapped had them down as there: the site may have said otherwise since. */
export function shownAsCame({ message, data }: Interaction): boolean | undefined {
  const button = message?.components
    ?.flatMap(row => row.components ?? [])
    .find(one => one.custom_id === data?.custom_id)
  return button && button.style === ButtonStyle.SUCCESS
}

/** Five to a row, which is all Discord allows. */
function rowsOf(buttons: Record<string, unknown>[]): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = []
  for (let i = 0; i < buttons.length; i += 5) {
    rows.push({ type: ComponentType.ACTION_ROW, components: buttons.slice(i, i + 5) })
  }
  return rows
}
