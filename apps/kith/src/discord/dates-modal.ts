import { targetZone } from '../campaigns/clock.ts'
import type { Env } from '../env.ts'
import { type ParsedDate, parseDates } from '../polls/parse-dates.ts'
import type { ProjectionTarget } from '../projection/target.ts'
import { ephemeral, type Json } from './replies.ts'
import {
  ComponentType,
  InteractionResponseType,
  type Interaction,
  TextInputStyle
} from './types.ts'

const DATES_INPUT = 'dates'

/**
 * One paragraph, one date per line. A modal takes five text inputs and a poll
 * takes ten dates, so five boxes would be both too few and too fiddly.
 */
export function datesModal(customId: string, title: string, days = ''): Json {
  return {
    type: InteractionResponseType.MODAL,
    data: {
      custom_id: customId,
      title: `Another day for ${title}`.slice(0, 45),
      components: [
        {
          type: ComponentType.ACTION_ROW,
          components: [
            {
              type: ComponentType.TEXT_INPUT,
              custom_id: DATES_INPUT,
              style: TextInputStyle.PARAGRAPH,
              label: 'Which days might work? One per line.',
              placeholder: '2026-10-01 19:00\nThu 8 Oct 7pm\n15 Oct 19:00',
              ...(days ? { value: days } : {}),
              max_length: 500,
              required: true
            }
          ]
        }
      ]
    }
  }
}

/** The days they typed, each as long as the session is, or what to say of the lines that can't be read. */
export async function submittedDates(
  env: Env,
  interaction: Interaction,
  target: ProjectionTarget
): Promise<{ dates: ParsedDate[] } | { refused: Json }> {
  const text =
    interaction.data?.components
      ?.flatMap(row => row.components)
      .find(input => input.custom_id === DATES_INPUT)?.value ?? ''
  const parsed = parseDates({
    text,
    timeZone: await targetZone(env, target),
    durationSeconds: target.session.endsAt - target.session.startsAt,
    now: new Date()
  })
  // The same day typed twice is one to answer.
  if (parsed.ok)
    return { dates: [...new Map(parsed.dates.map(date => [date.startsAt, date])).values()] }
  return {
    refused: ephemeral(
      parsed.tooMany
        ? `That’s ${parsed.tooMany} dates, and a poll takes ten. Trim it and try again.`
        : [
            'Kith.town couldn’t make sense of these lines, so nothing changed:',
            ...parsed.unreadable.map(line => `- \`${line}\``),
            '',
            'Try `2026-10-01 19:00`, `Thu 8 Oct 7pm`, or `15 Oct 19:00`.'
          ].join('\n')
    )
  }
}
