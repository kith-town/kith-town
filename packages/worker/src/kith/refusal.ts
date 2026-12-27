// Why Kith's gateway, asked by a site, didn't do it (see ./index.ts).
import { KithError } from '@kithtown/client'

/**
 * Why a Kith call refused, as a code the site words its own way:
 *
 *   - `notALink`: not a Kith table's address;
 *   - `unreachable`: no binding, or Kith away;
 *   - `notFound`: Kith shows the viewer no such table;
 *   - `notYours`: the viewer doesn't run it, so may not link to it;
 *   - `notLinked`: the site's game has no Kith table;
 *   - `notNext`: not the table's next session;
 *   - `kith`: Kith's own refusal (`status` below 500), its words in `message`.
 */
export type KithRefusalCode =
  'notALink' | 'unreachable' | 'notFound' | 'notYours' | 'notLinked' | 'notNext' | 'kith'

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
  notALink: 400,
  unreachable: 503,
  notFound: 404,
  notYours: 403,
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
