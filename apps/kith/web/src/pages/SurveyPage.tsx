import { useState, type FormEvent } from 'react'
import { useParams } from '@tanstack/react-router'
import { useAnswerSurvey, useMySurvey, type MySurvey } from '../api.ts'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { SafetyCredits } from '../components/SafetyCredits.tsx'
import { SubmitButton } from '../components/SubmitButton.tsx'
import { stamp } from '../format.ts'
import { usePageTitle } from '../title.ts'
import { useTogether } from '../together.ts'

/** A survey your GM sent you: answered here, read only by whoever runs the table. */
export function SurveyPage() {
  const { id } = useParams({ from: '/shell/dashboard/surveys/$id' })
  const survey = useMySurvey(id)
  usePageTitle(survey.data?.title)
  const together = useTogether(id)
  return (
    <div className="stack halves-main" {...together}>
      <div className="page-head">
        <div className="stack" style={{ gap: 4 }}>
          {survey.data ? <span className="muted">{survey.data.table}</span> : null}
          <h1>{survey.data?.title ?? 'Survey'}</h1>
        </div>
      </div>
      {survey.isError ? (
        <div className="notice error">
          <p>{survey.error.message}</p>
          <GetJarvis />
        </div>
      ) : null}
      {survey.data ? <Answers key={id} survey={survey.data} /> : null}
    </div>
  )
}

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
      <div className="panel-body stack" style={{ gap: 16 }}>
        <p className="muted">
          Only whoever runs the campaign sees your answers. Skip any you’d rather not answer.
        </p>
        {survey.questions.map(q => (
          <fieldset key={q.id} className="stack" style={{ gap: 6 }} disabled={closed}>
            <legend>{q.prompt}</legend>
            {q.kind === 'text' ? (
              <textarea
                rows={3}
                maxLength={2000}
                value={draft[q.id] ?? ''}
                onChange={e => set(q.id, e.currentTarget.value)}
              />
            ) : (
              (q.choices ?? []).map(choice => (
                <label key={choice} className="check">
                  <input
                    type="radio"
                    name={q.id}
                    checked={draft[q.id] === choice}
                    onChange={() => set(q.id, choice)}
                  />{' '}
                  {choice}
                </label>
              ))
            )}
          </fieldset>
        ))}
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
        {saved ? <p className="notice">Sent.</p> : null}
        {answer.error ? <p className="notice error">{answer.error.message}</p> : null}
        <SafetyCredits questions={survey.questions} />
      </div>
    </form>
  )
}
