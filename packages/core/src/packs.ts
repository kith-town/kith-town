/**
 * Game packs: what players write for a game (a hack's playbooks, a mech
 * pattern, a set of factions) and may share with everyone on the site. The
 * kit holds the envelope, never the content: a site's pack is
 * `PackMeta & { ...its own fields }`, and the kit checks only what every pack
 * needs before it is listed.
 *
 * A pack is listed for everyone only when all three hold: it is shared by
 * link (`Visibility` `link`), its maker opted in to the listing, and the
 * licence is ticked. Withdrawing the link withdraws the listing; a site admin
 * can still hide a listed pack (`@kithtown/worker/kith/packs`), and re-listing does
 * not undo that.
 *
 * Imports nothing but the share model, so a bot or a browser bundle can read it.
 */

import type { Visibility } from './share'

/**
 * The maker's licence tick: the words of the licence they share it under, and
 * that they made it or may share it. A tick is only good while `tickedAt` is set.
 */
export interface LicenceTick {
  /** The licence in the maker's words or a site's list: `CC BY 4.0`. */
  licence: string
  /** When the maker ticked "I made this, or have the right to share it", or null. */
  tickedAt: number | null
}

/** The fields every pack carries, whatever its game. */
export interface PackMeta {
  id: string
  name: string
  /** Who made it, as they want to be credited. */
  author: string
  licence: LicenceTick
}

/** The words the licence tick asks the maker to agree to. */
export function licenceTickText(licence: string): string {
  const named = licence.trim()
  return named.length === 0
    ? 'I made this, or have the right to share it.'
    : `I made this, or have the right to share it, under ${named}.`
}

/** A blank, unticked licence. */
export function untickedLicence(licence = ''): LicenceTick {
  return { licence, tickedAt: null }
}

/** Whether the maker has ticked the licence and named one. */
export function isLicenceTicked(tick: LicenceTick): boolean {
  return tick.tickedAt !== null && tick.licence.trim().length > 0
}

/** Why a pack cannot be listed: each a key of {@link PACK_REFUSALS}. */
export type PackRefusal = 'not-shared' | 'no-name' | 'no-author' | 'no-licence' | 'unticked'

/** Each refusal as the maker reads it. */
export const PACK_REFUSALS: Readonly<Record<PackRefusal, string>> = {
  'not-shared': 'Share it with anyone who has the link first',
  'no-name': 'Give it a name',
  'no-author': 'Say who made it',
  'no-licence': 'Name the licence you share it under',
  unticked: 'Tick that you made it, or have the right to share it'
}

/**
 * Every reason `pack` cannot be listed for everyone yet, in the order a maker
 * fixes them; empty when it can.
 */
export function packListingRefusals(pack: PackMeta, visibility: Visibility): PackRefusal[] {
  const refusals: PackRefusal[] = []
  if (visibility !== 'link') refusals.push('not-shared')
  if (pack.name.trim().length === 0) refusals.push('no-name')
  if (pack.author.trim().length === 0) refusals.push('no-author')
  if (pack.licence.licence.trim().length === 0) refusals.push('no-licence')
  if (pack.licence.tickedAt === null) refusals.push('unticked')
  return refusals
}

/**
 * Whether a pack shows in the site's listing: its maker opted in, it may be
 * listed, and no admin hid it.
 */
export function isPackListed(args: {
  pack: PackMeta
  visibility: Visibility
  optedIn: boolean
  hidden: boolean
}): boolean {
  return (
    args.optedIn && !args.hidden && packListingRefusals(args.pack, args.visibility).length === 0
  )
}

/** A report's reason, at most this long once trimmed. */
export const REPORT_REASON_MAX = 500

/** Why a report was refused: each a key of {@link REPORT_REFUSALS}. */
export type ReportRefusal = 'not-listed' | 'own' | 'empty' | 'too-long'

/** Each report refusal as the reader reads it; a site may word `not-listed` for its own kind. */
export const REPORT_REFUSALS: Readonly<Record<ReportRefusal, string>> = {
  'not-listed': 'That is not shared with everyone',
  own: 'You cannot report your own',
  empty: 'Say what is wrong with it',
  'too-long': `Keep the reason under ${REPORT_REASON_MAX} characters`
}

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
