import { Link } from '@tanstack/react-router'
import { useCampaign } from '../campaign.ts'
import { useTableSurveys, type TableSurveys } from '../api.ts'
import { NewSurveyForm } from '../components/NewSurveyForm.tsx'
import { useDraftKey } from '../kept-edit.ts'
import { dates, tally } from './SurveyResults.tsx'
import { Unloaded } from '../components/Notice.tsx'

/**
 * A table's Surveys tab: private questions for its players, like a session
 * zero doc. Each player gets one in their Inbox and by DM and answers it
 * privately; the answers are read by whoever runs the table, each survey's on a page of
 * its own (`SurveyResults`), and nowhere else.
 */
export function SurveysTab() {
  const { slug: id } = useCampaign()
  const surveys = useTableSurveys(id)
  const kept = useDraftKey('survey', id)
  return (
    <>
      <Unloaded what="This campaign’s surveys" query={surveys} />
      {surveys.data ? (
        <>
          <Sent slug={id} data={surveys.data} />
          <NewSurveyForm key={kept} id={id} kept={kept} players={surveys.data.players} />
        </>
      ) : null}
    </>
  )
}

/** The surveys sent, each a way to its answers. */
function Sent({ slug, data: { surveys, players } }: { slug: string; data: TableSurveys }) {
  if (surveys.length === 0) return null
  return (
    <section className="stack">
      <h2 className="label">Sent</h2>
      <ul className="table-list">
        {surveys.map(survey => (
          <li key={survey.id}>
            <Link
              to="/games/$slug/surveys/$surveyId"
              params={{ slug, surveyId: survey.id }}
              className="sent-survey"
            >
              <span className="table-list-words">
                <span className="table-list-name">{survey.title}</span>
                <span className="muted num">
                  {tally(survey, players)} · {dates(survey)}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
