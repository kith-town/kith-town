import { escapeMarkdown } from '../discord/markdown.ts'
import { type ProjectionTarget, sessionTitle } from '../projection/target.ts'
import type { DecisionResult } from './gm-call.ts'

/**
 * The same answer on Kith.town, where a campaign may have no channel for a poll
 * to go up in or slash command to add dates with.
 */
export function siteDecisionWords(
  target: ProjectionTarget | undefined,
  result: DecisionResult
): string {
  const title = target ? `**${escapeMarkdown(sessionTitle(target))}**` : 'That session'
  switch (result.outcome) {
    case 'cancelled':
      return `${title} is off, and it’s coming off everybody’s calendar.`
    case 'moving':
      return `On it: finding another date for ${title}. A poll with the next few evenings reaches everybody’s inbox within the minute.`
    case 'asking':
      return `The table is asked about ${daysOf(result.days)} for ${title}, each in their inbox. You settle it from yours.`
    case 'poll-open':
      return `A date poll for ${title} is already open. Settle it on the campaign’s Sessions tab, or in your inbox once the answers are in.`
    case 'no-dates':
      return `Kith.town’s out of evenings to offer for ${title}. Open a date poll with your own on its Sessions tab, or call it off.`
    default:
      return decisionWords(target, result)
  }
}

const daysOf = (days: number) => (days === 1 ? '1 day' : `${days} days`)

/** What the DM is rewritten to once the GM has tapped a button. */
export function decisionWords(
  target: ProjectionTarget | undefined,
  result: DecisionResult
): string {
  const title = target ? `**${escapeMarkdown(sessionTitle(target))}**` : 'That session'
  switch (result.outcome) {
    case 'cancelled':
      return `${title} is off. The Discord event’s coming down, and Kith.town tells everybody within the minute.`
    case 'moving':
      return `On it: finding another date for ${title}. A poll with the next few evenings goes out to everybody within the minute.`
    case 'pick-days':
      return `Which days might work for ${title}?`
    case 'asking':
      return `On it: the table is asked about ${daysOf(result.days)} for ${title} within the minute.`
    case 'playing':
      return `${title} is on, ${result.without ? 'without them' : 'as planned'}.${target?.campaign?.discordChannelId && target.session.startsAt > Date.now() / 1000 ? ' The table’s told in the campaign’s channel within the minute.' : ''}`
    case 'already-off':
      return `${title} was already called off.`
    case 'played':
      return `${title} has already been played.`
    case 'moved':
      return `${title} has moved since this was sent, so this question’s stale. Nothing changed.`
    case 'nothing-to-decide':
      return `Everybody’s back in for ${title}, so there’s nothing to decide. It’s on.`
    case 'busy':
      return 'A date poll is just being opened or settled for it. Give it a minute, then look again.'
    case 'out-changed':
      return `Who can’t make it has changed: it’s ${result.names.map(escapeMarkdown).join(', ')} now. Have another look at ${title}.`
    case 'on-without':
      return `${title} is on already, without whoever can’t make it.`
    case 'paused':
      return `${escapeMarkdown(target?.campaign?.name ?? 'The campaign')} is on a break, so there’s nothing to decide about ${title} unless it’s running again by then. You can still call it off.`
    case 'counting':
      return `${title} needs enough people to say yes now, so one person out doesn’t decide it. Nothing changed.`
    case 'poll-open':
      return `A date poll for ${title} is already open. Settle it on the campaign’s Sessions tab on Kith.town, or in your inbox there.`
    case 'locked':
      return `${title} is locked. To move it, unlock the date on Kith.town first. You can still call it off.`
    case 'no-dates':
      return `Kith.town’s out of evenings to offer for ${title}. Use \`/reschedule\` to suggest dates, or call it off.`
    case 'gone':
      return 'That session’s gone.'
    case 'not-gm':
      return 'Only the GM can answer this.'
  }
}
