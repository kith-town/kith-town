import type { SafetyCredit } from '../../src/safety-credits.ts'

/** A question as it is written. */
export interface NewQuestion {
  prompt: string
  kind: 'text' | 'choice'
  choices?: string[]
  /** Whose tools it uses, credited at the survey’s foot. */
  credits?: SafetyCredit[] | undefined
}

export interface NewSurvey {
  title: string
  questions: NewQuestion[]
}
