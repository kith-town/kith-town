import { escapeMarkdown, placeText } from '../discord/markdown.ts'
import { sessionTitle, type ProjectionTarget } from '../projection/target.ts'
import type { MessagePayload } from './render.ts'

/** What the table is told when its GM decides: it goes ahead, it's off, or it's back on. */

/**
 * The GM plays without whoever is out. No names: the table can see who, and a
 * post that names them reads as blame.
 */
export function goesAheadNotice(target: ProjectionTarget): MessagePayload {
  const { session, campaign } = target
  return {
    content: `**It’s on.** ${escapeMarkdown(sessionTitle(target))} goes ahead as planned.\n<t:${session.startsAt}:F>`,
    components: [],
    allowed_mentions: { parse: [], roles: campaign?.discordRoleId ? [campaign.discordRoleId] : [] }
  }
}

/**
 * "It's off." One new message in the session's thread.
 *
 * Never an edit of the attendance post. That post renders from D1, so the next
 * click on it shows the new state on its own — and under send-only there is no
 * rewriting it from outside anyway. This is what "anything changing from outside
 * posts a new notice" means for a cancellation.
 */
export function cancelledSessionNotice(
  target: ProjectionTarget,
  /** The last start the table heard of, where it was changed since and not told. */
  toldStartsAt = target.session.startsAt
): MessagePayload {
  const { session, campaign } = target
  return {
    content: [
      `**It’s off.** ${escapeMarkdown(sessionTitle(target))} isn’t happening.`,
      `It was ${toldStartsAt === session.startsAt ? '' : `<t:${toldStartsAt}:F>, and had just moved to `}<t:${session.startsAt}:F>${session.location ? `, ${placeText(session.location)}` : ''}.`,
      '',
      '-# Its calendar entries are gone.'
    ].join('\n'),
    components: [],
    // The roster, because they were going to turn up. Nothing else can fire.
    allowed_mentions: { parse: [], roles: campaign?.discordRoleId ? [campaign.discordRoleId] : [] }
  }
}

/** It was called off, and is on again after all. */
export function restoredSessionNotice(
  target: ProjectionTarget,
  /** Whether nobody's answer was cleared by a change they have still to hear of. */
  answersStand = true
): MessagePayload {
  const { session, campaign } = target
  return {
    content: [
      `**It’s back on.** ${escapeMarkdown(sessionTitle(target))} is happening after all.`,
      `<t:${session.startsAt}:F>${session.location ? `, ${placeText(session.location)}` : ''}.`,
      ...(answersStand ? ['', '-# What you said about it still stands.'] : [])
    ].join('\n'),
    components: [],
    allowed_mentions: { parse: [], roles: campaign?.discordRoleId ? [campaign.discordRoleId] : [] }
  }
}
