import { Fragment } from 'react'
import { SAFETY_CREDIT_IDS, SAFETY_CREDITS } from '../../../src/safety-credits.ts'
import type { NewQuestion } from '../survey-question.ts'

/** Whose tools a survey's questions use, once each, at its foot: "Lines and Veils by Ron Edwards", linked. */
export function SafetyCredits({
  questions
}: {
  questions: readonly Pick<NewQuestion, 'credits'>[]
}) {
  const used = new Set(questions.flatMap(q => q.credits ?? []))
  const known = SAFETY_CREDIT_IDS.filter(id => used.has(id))
  if (known.length === 0) return null
  return (
    <small className="muted">
      With thanks to{' '}
      {known.map((id, i) => {
        const { name, by, href } = SAFETY_CREDITS[id]
        return (
          <Fragment key={id}>
            {i === 0 ? '' : i === known.length - 1 ? ' and ' : ', '}
            <a href={href} target="_blank" rel="noreferrer">
              {name}
            </a>{' '}
            by {by}
          </Fragment>
        )
      })}
    </small>
  )
}
