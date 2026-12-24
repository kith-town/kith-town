/**
 * Reporting a pack a player shared with everyone (`@kithtown/worker/kith/packs`):
 * the reason a reader gives, and why one is refused.
 *
 * Imports nothing, so a bot or a browser bundle can read it.
 */

/** A report's reason, at most this long once trimmed. */
export const REPORT_REASON_MAX = 500

/** Why a report was refused. */
export type ReportRefusal = 'not-listed' | 'own' | 'empty' | 'too-long'

/** A report's reason trimmed, or why it is refused. */
export function reportReason(
  reason: string,
  max: number = REPORT_REASON_MAX
): { reason: string } | { refusal: 'empty' | 'too-long' } {
  const trimmed = reason.trim()
  if (trimmed.length === 0) return { refusal: 'empty' }
  if (trimmed.length > max) return { refusal: 'too-long' }
  return { reason: trimmed }
}
