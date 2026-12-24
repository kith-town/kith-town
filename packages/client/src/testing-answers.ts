import type { ErrorBody } from './index'

/** The answers a fake Kith gives (`./testing.ts`). */
export function json<T>(body: T, status = 200): Response {
  return Response.json(body, { status })
}

const REFUSALS = {
  invalid: 'Kith.town can’t read that.',
  unauthenticated: 'Sign in first.',
  forbidden: 'You are not a player there.',
  not_found: 'No such table.',
  conflict: 'That campaign already has a Kith table run by another GM.'
} as const

export const refuse = (status: number, code: keyof typeof REFUSALS): Response =>
  json<ErrorBody>({ error: { code, message: REFUSALS[code] } }, status)
