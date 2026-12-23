/**
 * Component ids, on the kit's `customIds` (`@kithtown/bot/custom-id`).
 * Namespaced and versioned so that Hermuz's old posts — whose ids Kith knows
 * nothing about — fall through to the retired-post handler instead of showing
 * "interaction failed".
 *
 *   o1:attend:in:<sessionId>
 *   ^  ^      ^   ^
 *   |  |      |   target id
 *   |  |      argument
 *   |  action
 *   namespace + schema version
 *
 * The kit's payload is `<arg>:<target>`, trailing empties dropped, so every
 * id Kith has ever posted reads back as it did.
 */
import { customIds } from '@kithtown/bot/custom-id'

export const NAMESPACE = 'o1'

/**
 * Every action a press or a modal can carry. An action is never reused once retired:
 * `door` (letting somebody into the server, until December 2026) is one.
 */
const ACTIONS = [
  'attend',
  'attend-note',
  'attended',
  'correction',
  'gm',
  'join',
  'nogame',
  'ping',
  'poll',
  'poll-open',
  'privacy',
  'recap',
  'recap-body',
  'stop',
  'suggest'
] as const

export type Action = (typeof ACTIONS)[number]

const ids = customIds({ namespace: NAMESPACE, actions: ACTIONS })

export interface CustomId {
  action: Action
  arg?: string
  target?: string
}

export function encodeCustomId({ action, arg, target }: CustomId): string {
  const payload = [arg ?? '', target ?? ''].join(':').replace(/:+$/, '')
  const id = ids.make(action, payload)
  if (id === null) throw new Error(`custom_id too long: ${NAMESPACE}:${action}:${payload}`)
  // `make` always writes the payload's colon; an id without one ends at the action.
  return id.replace(/:$/, '')
}

/** Returns undefined for anything Kith did not mint or no longer answers — including every Hermuz id. */
export function decodeCustomId(raw: string): CustomId | undefined {
  const id = ids.parse(raw)
  if (id.kind !== 'press') return undefined
  const colon = id.payload.indexOf(':')
  const arg = colon === -1 ? id.payload : id.payload.slice(0, colon)
  const target = colon === -1 ? '' : id.payload.slice(colon + 1)
  return {
    action: id.action,
    ...(arg ? { arg } : {}),
    ...(target ? { target } : {})
  }
}
