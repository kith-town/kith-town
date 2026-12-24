import type { Person } from '../api.ts'
import { initials } from '../format.ts'

/** Somebody's picture, or their initials, at the start of their row. */
export function Face({ person }: { person: Person }) {
  return (
    <span className="avatar face" aria-hidden="true">
      {person.avatarUrl ? <img src={person.avatarUrl} alt="" /> : initials(person.name)}
    </span>
  )
}
