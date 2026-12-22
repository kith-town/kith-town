import { SAFETY_CREDITS, type SafetyCredit } from '../../../src/safety-credits.ts'

/** Whose idea a safety tool is: its name, linked to its own page, and who made it. */
export function SafetyCreditLine({ id }: { id: SafetyCredit }) {
  const { name, by, href } = SAFETY_CREDITS[id]
  return (
    <>
      <a href={href} target="_blank" rel="noreferrer">
        {name}
      </a>{' '}
      by {by}
    </>
  )
}
