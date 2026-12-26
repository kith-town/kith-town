import type { PersonId } from '../people.ts'

/** Every step on the way in, as one JSON line, so Workers Logs can be searched for `"funnel"`. */
export type Step =
  | 'signin.start'
  | 'signin.cancelled'
  | 'signin.failed'
  | 'signin.done'
  | 'signup.asked'
  | 'signup.made'
  | 'door.let-in'
  | 'door.asked'
  | 'door.invite-revoke-failed'
  | 'door.joined'
  | 'role.given'
  | 'role.failed'

export function track(
  step: Step,
  {
    userId = null,
    target = null,
    detail = null
  }: { userId?: PersonId | null; target?: string | null; detail?: string | null } = {}
): void {
  console.log(JSON.stringify({ funnel: step, userId, target, detail }))
}

export function campaignTarget(id: string): string {
  return `campaign:${id}`
}
/** A `door.` event's circle, whose server it is about: invited there, not able to be, arrived. */
export function circleTarget(id: string): string {
  return `circle:${id}`
}
