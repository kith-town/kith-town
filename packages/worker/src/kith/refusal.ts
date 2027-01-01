// Why Kith's gateway, asked by a site, didn't do it (see ./index.ts).
import { KithError } from '@kithtown/client'

/**
 * Why a Kith call refused, as the kit's own steps have it (a site is told a {@link CampaignRefusal}):
 *
 *   - `unreachable`: no binding, or Kith away;
 *   - `notLinked`: the site's game has no Kith table;
 *   - `notNext`: not the table's next session;
 *   - `kith`: Kith's own refusal (`status` below 500), its words in `message`.
 */
export type KithRefusalCode = 'unreachable' | 'notLinked' | 'notNext' | 'kith'

export class KithRefusal extends Error {
  override name = 'KithRefusal'
  readonly code: KithRefusalCode
  /** Kith's status, for `kith`; otherwise what an HTTP answer would say. */
  readonly status: number

  constructor(code: KithRefusalCode, status: number, message: string = code) {
    super(message)
    this.code = code
    this.status = status
  }
}

/** The status a code answers with over HTTP. */
const STATUS: Record<Exclude<KithRefusalCode, 'kith'>, number> = {
  unreachable: 503,
  notLinked: 404,
  notNext: 409
}

export const refuse = (code: Exclude<KithRefusalCode, 'kith'>): KithRefusal =>
  new KithRefusal(code, STATUS[code])

/** Kith's own refusal passed on, or `unreachable` for anything else. */
export const passOn = (error: unknown): KithRefusal =>
  error instanceof KithError && error.status < 500
    ? new KithRefusal('kith', error.status, error.message)
    : refuse('unreachable')

/** Why a campaign could not be made or linked: Kith shows the GM the message. */
export class ProvisionRefusal extends Error {
  override name = 'ProvisionRefusal'
}

/** Why one of `kithCampaigns`'s steps won't do what it was asked. */
export type CampaignRefusalCode =
  | 'startAway'
  | 'linkFirst'
  | 'noAccount'
  | 'notFree'
  | 'startUnsure'
  | 'full'
  | 'deleted'
  | 'noName'
  | 'missing'
  | 'notGm'
  | 'gmStays'
  | 'notIn'
  | 'unknownThere'
  | 'badInvite'
  | 'noInvite'
  | 'away'
  | 'unsure'
  | 'gone'
  | 'theirs'
  | 'waitlisted'
  | 'behind'
  | 'behindGm'
  | 'behindInvite'
  | 'partWay'
  | 'unreachable'
  | 'notLinked'
  | 'unmet'
  | 'notNext'
  | 'badAnswer'
  | 'badWay'
  | 'badLine'
  | 'notBrought'
  | 'notYourStop'
  | 'refused'

/** What a site is refused with: the status an HTTP answer has, and the words. */
const WORDS: Readonly<Record<CampaignRefusalCode, readonly [status: number, words: string]>> = {
  // Starting one.
  startAway: [503, 'Kith.town is down, so you can’t start a campaign right now. Try again soon.'],
  linkFirst: [
    403,
    'Campaigns are kept on Kith.town: reload this page, then link your account to start one.'
  ],
  noAccount: [403, 'Sign in at kith.town first. Then sign out here and back in.'],
  notFree: [
    409,
    'That campaign can’t be linked: you don’t run it on Kith.town, it has ended, or it is on a game site already.'
  ],
  startUnsure: [
    503,
    'Kith.town couldn’t link that campaign just now, so nothing was started. Try again later.'
  ],
  full: [409, 'You can’t have any more campaigns here.'],
  deleted: [409, 'That campaign was deleted. Start another.'],
  noName: [400, 'A campaign needs a name'],
  // Changing one.
  missing: [404, 'No such campaign'],
  notGm: [403, 'Only the GM can do that'],
  gmStays: [409, 'You run this campaign. Hand it over first, or delete it.'],
  notIn: [409, 'They aren’t in this campaign any more, so they can’t be handed it.'],
  unknownThere: [
    409,
    'Kith.town doesn’t know them yet, so they can’t be handed this campaign. Ask them to sign in to Kith.town first.'
  ],
  badInvite: [404, 'That invite doesn’t work any more'],
  noInvite: [409, 'This campaign isn’t taking new players, so it has no invite link just now.'],
  away: [503, 'Kith.town can’t be reached, so nothing was changed. Try again in a few minutes.'],
  unsure: [504, 'Kith.town didn’t answer. This might have worked. Check in a minute.'],
  gone: [409, 'This campaign isn’t linked to Kith.town any more. Reload the page and try again.'],
  theirs: [
    409,
    'Kith.town has somebody else running this campaign, so its name and GM can only be changed there.'
  ],
  waitlisted: [
    409,
    'The campaign is full, so you’re on its waiting list on Kith.town. It shows here once you have a seat.'
  ],
  behind: [503, 'Kith.town has you in this campaign, but it isn’t here yet. Reload in a minute.'],
  behindGm: [503, 'Kith.town has handed it over, but it isn’t here yet. Reload in a minute.'],
  behindInvite: [
    503,
    'The new link is made on Kith.town, but it isn’t here yet. Reload in a minute to copy it.'
  ],
  partWay: [
    503,
    'Some of the campaigns you ran are already off your account, but Kith.town can’t take the rest. Your account was not deleted. Try again in a few minutes.'
  ],
  // What Kith keeps of one.
  unreachable: [503, 'Kith.town can’t be reached just now. Try again in a moment.'],
  notLinked: [404, 'This campaign is not linked to Kith.town'],
  unmet: [404, 'Kith.town doesn’t have you in this campaign yet. Ask your GM for its invite.'],
  notNext: [409, 'That is not the campaign’s next session on Kith.town'],
  badAnswer: [400, 'Say in, maybe or out'],
  badWay: [400, 'Pick email, Discord or Kith.town'],
  notBrought: [409, 'Kith.town wouldn’t link this campaign. Ask feedback@kith.town about it.'],
  badLine: [400, 'Write something first, and keep it short'],
  notYourStop: [403, 'Only whoever pressed it, or the GM, can take it down'],
  // Kith's own no: its words, never a site's.
  refused: [409, 'Kith.town said no']
}

/** A site's own words for some of them, over the kit's. */
export type CampaignWords = Readonly<Partial<Record<CampaignRefusalCode, string>>>

/**
 * The one error everything in `kithCampaigns` throws when it won't do what it was asked: `message`
 * is for the reader, in the site's words where it has its own (`CampaignSite.words`). A site's own
 * steps may throw one too. Anything else thrown is a defect.
 */
export class CampaignRefusal extends Error {
  override name = 'CampaignRefusal'
  readonly code: CampaignRefusalCode
  /** What an HTTP answer would say. */
  readonly status: number

  constructor(code: CampaignRefusalCode, message?: string, status?: number) {
    super(message ?? WORDS[code][1])
    this.code = code
    this.status = status ?? WORDS[code][0]
  }
}
