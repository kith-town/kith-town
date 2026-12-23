import { useParams } from '@tanstack/react-router'
import { useCloseSurvey, useTableSurveys, type TableSurveys } from '../api.ts'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { NewSurveyForm } from '../components/NewSurveyForm.tsx'
import { onDay } from '../format.ts'
import { useDraftKey } from '../kept-edit.ts'
import { SendButton } from '../components/SendButton.tsx'

/**
 * A table's Surveys tab: private questions for its players, like a session
 * zero doc. Each player gets one in their Inbox and by DM and answers it
 * privately; the answers are read here, by whoever runs the table, and nowhere else.
 */
export function SurveysTab() {
  const { id } = useParams({ from: '/shell/dashboard/campaign/tables/$id/surveys' })
  const surveys = useTableSurveys(id)
  const kept = useDraftKey('survey', id)
  return (
    <>
      {surveys.isError ? (
        <div className="notice error">
          <p>{surveys.error.message}</p>
          <GetJarvis />
        </div>
      ) : null}
      {surveys.data ? (
        <>
          <NewSurveyForm key={kept} id={id} kept={kept} players={surveys.data.players} />
          {surveys.data.surveys.map(survey => (
            <Results key={survey.id} tableId={id} survey={survey} players={surveys.data.players} />
          ))}
        </>
      ) : null}
    </>
  )
}

function Results({
  tableId,
  survey,
  players
}: {
  tableId: string
  survey: TableSurveys['surveys'][number]
  players: number
}) {
  const close = useCloseSurvey(tableId)
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>{survey.title}</h2>
        <span className="muted num">
          {survey.answered} of {players} answered · sent {onDay(survey.createdAt)}
          {survey.closedAt ? ` · closed ${onDay(survey.closedAt)}` : ''}
        </span>
      </div>
      <div className="panel-body stack" style={{ gap: 12 }}>
        {survey.questions.map(q => (
          <div key={q.id} className="stack" style={{ gap: 4 }}>
            <strong>{q.prompt}</strong>
            {survey.answers.filter(a => a.answers[q.id]).length === 0 ? (
              <p className="muted">No answers yet.</p>
            ) : null}
            <ul className="plan-list">
              {survey.answers
                .filter(a => a.answers[q.id])
                .map(a => (
                  <li key={a.person.id}>
                    <span>{a.person.name}</span>
                    <span>{a.answers[q.id]}</span>
                  </li>
                ))}
            </ul>
          </div>
        ))}
        {survey.closedAt === null ? (
          <div className="row">
            <SendButton sending={close.isPending} onClick={() => close.mutate(survey.id)}>
              Close it to answers
            </SendButton>
            {close.error ? <span className="notice error">{close.error.message}</span> : null}
          </div>
        ) : null}
      </div>
    </section>
  )
}
