import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useParams } from '@tanstack/react-router'
import { useAnswerSurvey, useMySurvey, type MySurvey } from '../api.ts'
import { SafetyCredits } from '../components/SafetyCredits.tsx'
import { SubmitButton } from '../components/SubmitButton.tsx'
import { stamp } from '../format.ts'
import { usePageTitle } from '../title.ts'
import { GhostMain, GhostName, Ghosts } from '../components/Ghosts.tsx'
import { useTogether } from '../together.ts'
import { Failed, Unloaded } from '../components/Notice.tsx'
import { SplitPage } from '../components/SplitPage.tsx'

/** A survey your GM sent you: answered here, read only by whoever runs the table. */
export function SurveyPage() {
  const { id } = useParams({ from: '/shell/surveys/$id' })
  const survey = useMySurvey(id)
  usePageTitle(survey.data?.title)
  const together = useTogether(id)
  return (
    <SurveyFrame name={survey.isPending ? <GhostName /> : (survey.data?.title ?? 'Survey')}>
      <div className="stack halves-main" {...together}>
        <Ghosts when={together} of="words" />
        {survey.data ? <p className="muted">From {survey.data.table}</p> : null}
        <Unloaded what="This survey" query={survey} />
        {survey.data ? <Answers key={id} survey={survey.data} /> : null}
      </div>
    </SurveyFrame>
  )
}

const SurveyFrame = ({ name, children }: { name: ReactNode; children: ReactNode }) => (
  <SplitPage
    over={
      <Link to="/inbox" className="halves-back">
        Inbox
      </Link>
    }
    name={name}
  >
    {children}
  </SplitPage>
)

/** A survey before its answers. */
export const SurveyBlank = () => (
  <SurveyFrame name={<GhostName />}>
    <GhostMain of="words" />
  </SurveyFrame>
)

function Answers({ survey }: { survey: MySurvey }) {
  const answer = useAnswerSurvey(survey.id)
  const [draft, setDraft] = useState<Record<string, string>>(() => survey.answers ?? {})
  const [saved, setSaved] = useState(false)
  const closed = survey.closedAt !== null
  const set = (questionId: string, value: string) => {
    setSaved(false)
    setDraft(d => ({ ...d, [questionId]: value }))
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    answer.mutate(draft, { onSuccess: () => setSaved(true) })
  }
  return (
    <form className="panel" onSubmit={submit}>
      <div className="panel-body stack survey-answers gap-16">
        <p className="muted">
          Only the GM of {survey.table} and its circle’s GM see your answers. Skip any you’d rather
          not answer.
        </p>
        {survey.questions.map(q =>
          q.kind === 'text' ? (
            <div key={q.id} className="field">
              <label htmlFor={`answer-${q.id}`}>{q.prompt}</label>
              <textarea
                id={`answer-${q.id}`}
                rows={3}
                maxLength={2000}
                disabled={closed}
                value={draft[q.id] ?? ''}
                onChange={e => set(q.id, e.currentTarget.value)}
              />
            </div>
          ) : (
            <fieldset key={q.id} className="stack gap-8" disabled={closed}>
              <legend>{q.prompt}</legend>
              {(q.choices ?? []).map(choice => (
                <label key={choice} className="check">
                  <input
                    type="radio"
                    name={q.id}
                    checked={draft[q.id] === choice}
                    onChange={() => set(q.id, choice)}
                  />{' '}
                  {choice}
                </label>
              ))}
            </fieldset>
          )
        )}
        {closed ? (
          <p className="muted">It’s closed, so your GM isn’t taking answers any more.</p>
        ) : (
          <div className="row">
            <SubmitButton variant="primary" sending={answer.isPending}>
              {survey.answers ? 'Change my answers' : 'Send my answers'}
            </SubmitButton>
            {survey.answeredAt ? (
              <span className="muted">Last sent {stamp(survey.answeredAt)}</span>
            ) : null}
          </div>
        )}
        {saved ? (
          <p className="notice" role="status">
            Sent to the GM of {survey.table}. You can change your answers until it closes.
          </p>
        ) : null}
        {answer.error ? <Failed>{answer.error.message}</Failed> : null}
        <SafetyCredits questions={survey.questions} />
      </div>
    </form>
  )
}
