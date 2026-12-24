/**
 * Component ids: everything a button or menu press needs rides in its
 * `custom_id`, so a bot keeps no state between the reply and the press.
 *
 * An id is `<namespace>:<action>:<payload>`, or `<action>:<payload>` for a bot
 * that never namespaced its ids. Posted buttons live forever, so an action is
 * never reused once it is retired: list it in `retired` and an old press is
 * told so instead of failing.
 *
 * `r:` belongs to @randsum/discord's reroll buttons, which the kit serves
 * before a command sees the press, so neither a namespace nor an action may be
 * `r`.
 */

/**
 * Discord's cap on a component id: a longer one gets the whole message
 * rejected. @randsum/discord's CUSTOM_ID_LIMIT, written out so this entry
 * loads no Discord library.
 */
export const CUSTOM_ID_MAX: number = 100

/** An action or namespace name: lower case, digits and hyphens. */
const NAME = /^[a-z][a-z0-9-]*$/

/** The prefix @randsum/discord's rerolls use. */
const RESERVED = 'r'

export interface CustomIdOptions<Action extends string> {
  /** Prefix every id with this, to keep the bot's ids apart from anything else. */
  readonly namespace?: string
  /** The actions a press can carry. */
  readonly actions: readonly Action[]
  /** Actions that old messages may still carry but nothing answers any more. */
  readonly retired?: readonly string[]
}

/**
 * A press read back. `retired` is an id this bot posted but no longer answers:
 * a listed retired action, or, under a namespace, any action it does not know.
 * Answer it with "no longer supported", never "interaction failed". `foreign`
 * is an id that is not this bot's: leave it for whoever owns it. Without a
 * namespace only listed actions are this bot's, so an unknown action is
 * foreign.
 */
export type ParsedCustomId<Action extends string> =
  | { readonly kind: 'press'; readonly action: Action; readonly payload: string }
  | { readonly kind: 'retired'; readonly action: string }
  | { readonly kind: 'foreign' }

export interface CustomIds<Action extends string> {
  /** The id for a press, or null when it would not fit: leave the button off, never truncate. */
  readonly make: (action: Action, payload: string) => string | null
  readonly parse: (customId: string) => ParsedCustomId<Action>
}

/** @internal */
export class CustomIdError extends Error {
  override readonly name = 'CustomIdError'
}

function checkName(name: string, what: string): void {
  if (!NAME.test(name)) throw new CustomIdError(`${what} "${name}" must match ${NAME}`)
  if (name === RESERVED) throw new CustomIdError(`${what} "r" is @randsum/discord's reroll prefix`)
}

/** The id scheme for one bot. Throws at startup on a name it could never parse back. */
export function customIds<const Action extends string>(
  options: CustomIdOptions<Action>
): CustomIds<Action> {
  const { namespace, actions, retired = [] } = options
  if (namespace !== undefined) checkName(namespace, 'Namespace')
  for (const action of [...actions, ...retired]) checkName(action, 'Action')
  const live = new Set<string>(actions)
  const gone = new Set<string>(retired)
  for (const action of retired) {
    if (live.has(action)) throw new CustomIdError(`Action "${action}" is both live and retired`)
  }
  const prefix = namespace === undefined ? '' : `${namespace}:`

  const isAction = (action: string): action is Action => live.has(action)

  return {
    make(action, payload) {
      const id = `${prefix}${action}:${payload}`
      return id.length <= CUSTOM_ID_MAX ? id : null
    },
    parse(customId) {
      if (!customId.startsWith(prefix) || customId.startsWith(`${RESERVED}:`)) {
        return { kind: 'foreign' }
      }
      const rest = customId.slice(prefix.length)
      const colon = rest.indexOf(':')
      const action = colon === -1 ? rest : rest.slice(0, colon)
      if (action === '') return { kind: 'foreign' }
      if (!isAction(action)) {
        return namespace !== undefined || gone.has(action)
          ? { kind: 'retired', action }
          : { kind: 'foreign' }
      }
      return { kind: 'press', action, payload: colon === -1 ? '' : rest.slice(colon + 1) }
    }
  }
}

/** A payload field: `null` is written `-`, a boolean `1` or `0`. */
export type Field = string | number | boolean | null

/** A whole number read from a field, or null when the field is `-`, missing, malformed or out of range. */
export function readInt(
  field: string | undefined,
  range: { readonly min?: number; readonly max?: number } = {}
): number | null {
  if (field === undefined || !/^-?\d{1,16}$/.test(field)) return null
  const n = Number(field)
  if (!Number.isSafeInteger(n)) return null
  if (range.min !== undefined && n < range.min) return null
  if (range.max !== undefined && n > range.max) return null
  return n
}
