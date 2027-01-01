import { Link, useParams, useSearch } from '@tanstack/react-router'
import { useCloseSurvey, useTableSurveys, type TableSurveys } from '../api.ts'
import { GhostLines, GhostMain, GhostName, Ghosts } from '../components/Ghosts.tsx'
import { Failed, Unloaded } from '../components/Notice.tsx'
import { SendButton } from '../components/SendButton.tsx'
import { SideNav } from '../components/SideNav.tsx'
import { SplitPage } from '../components/SplitPage.tsx'
import { onDay, stamp } from '../format.ts'
import { usePageTitle } from '../title.ts'
import { useTogether } from '../together.ts'

type Survey = TableSurveys['surveys'][number]
type Question = Survey['questions'][number]
type Answer = Survey['answers'][number]

/**
 * One survey's answers, on a page of their own for whoever runs the campaign: every question with
 * what each player said under it, or one player's answers from first to last.
 */
export function SurveyResults() {
  const { slug, surveyId } = useParams({ from: '/shell/campaigns/$slug/surveys/$surveyId' })
  const { player } = useSearch({ from: '/shell/campaigns/$slug/surveys/$surveyId' })
  const surveys = useTableSurveys(slug)
  const together = useTogether(surveyId)
  const survey = surveys.data?.surveys.find(one => one.id === surveyId)
  usePageTitle(survey?.title)
  const back = <Back slug={slug} campaign={surveys.data?.campaign} />
  if (surveys.data && !survey)
    return (
      <SplitPage over={back} name="No such survey">
        <div className="stack halves-main">
          <p className="muted">It isn’t one of this campaign’s surveys.</p>
        </div>
      </SplitPage>
    )
  const one = survey?.answers.find(answer => answer.person.id === player)
  return (
    <SplitPage
      over={back}
      name={survey ? survey.title : surveys.isPending ? <GhostName /> : 'Survey'}
      sideLabel="The survey"
      side={
        survey && surveys.data ? (
          <Side slug={slug} survey={survey} players={surveys.data.players} one={one} />
        ) : (
          <GhostLines />
        )
      }
      actions={
        survey && survey.closedAt === null ? <Close slug={slug} id={survey.id} /> : undefined
      }
    >
      <div className="stack halves-main" {...together}>
        <Ghosts when={together} of="words" />
        <Unloaded what="This survey" query={surveys} />
        {survey ? one ? <ByPlayer survey={survey} answer={one} /> : <All survey={survey} /> : null}
      </div>
    </SplitPage>
  )
}

const Back = ({ slug, campaign }: { slug: string; campaign: string | undefined }) => (
  <Link to="/campaigns/$slug/surveys" params={{ slug }} className="halves-back">
    {campaign ? `${campaign} surveys` : 'Surveys'}
  </Link>
)

/** The answers before they come. */
export const SurveyResultsBlank = () => (
  <SplitPage name={<GhostName />} side={<GhostLines />}>
    <GhostMain of="words" />
  </SplitPage>
)

function Side({
  slug,
  survey,
  players,
  one
}: {
  slug: string
  survey: Survey
  players: number
  one: Answer | undefined
}) {
  const to = {
    to: '/campaigns/$slug/surveys/$surveyId',
    params: { slug, surveyId: survey.id }
  } as const
  return (
    <>
      <div className="beside-only">
        <p className="side-line">{tally(survey, players)}</p>
        <p className="side-line">{dates(survey)}</p>
      </div>
      {survey.answers.length ? (
        <SideNav label="Whose answers">
          <div>
            <h2>Answers</h2>
            <Link
              {...to}
              search={{}}
              activeOptions={{ exact: true }}
              aria-current={one ? undefined : 'true'}
            >
              Everyone
            </Link>
            {survey.answers.map(({ person }) => (
              <Link
                key={person.id}
                {...to}
                search={{ player: person.id }}
                aria-current={person.id === one?.person.id ? 'true' : undefined}
              >
                {person.name}
              </Link>
            ))}
          </div>
        </SideNav>
      ) : null}
      {survey.waiting.length ? (
        <div>
          <h2 className="side-head">
            {survey.closedAt === null ? 'Not answered yet' : 'Didn’t answer'}
          </h2>
          <p className="side-line">{survey.waiting.map(person => person.name).join(', ')}</p>
        </div>
      ) : null}
    </>
  )
}

/** How many of its players have answered: "3 of 5 answered". */
export const tally = (survey: Survey, players: number): string =>
  `${survey.answered} of ${players} answered`

export const dates = (survey: Survey): string =>
  `Sent ${onDay(survey.createdAt)}${survey.closedAt ? `, closed ${onDay(survey.closedAt)}` : ''}`

function Close({ slug, id }: { slug: string; id: string }) {
  const close = useCloseSurvey(slug)
  return (
    <>
      <SendButton sending={close.isPending} onClick={() => close.mutate(id)}>
        Close survey
      </SendButton>
      {close.error ? <Failed>{close.error.message}</Failed> : null}
    </>
  )
}

function All({ survey }: { survey: Survey }) {
  if (survey.answers.length === 0)
    return (
      <p className="empty">
        Nobody’s answered yet. Each player has it in their Inbox until they do.
      </p>
    )
  return survey.questions.map(q => {
    const said = survey.answers.filter(a => a.answers[q.id])
    const skipped = survey.answers.filter(a => !a.answers[q.id])
    return (
      <section key={q.id} className="panel answers">
        <h2>{q.prompt}</h2>
        {said.length === 0 ? (
          <p className="muted">Nobody answered this one.</p>
        ) : q.kind === 'choice' ? (
          <Choices question={q} said={said} skipped={skipped} />
        ) : (
          <dl>
            {said.map(a => (
              <div key={a.person.id}>
                <dt>{a.person.name}</dt>
                <dd>{a.answers[q.id]}</dd>
              </div>
            ))}
            {skipped.map(a => (
              <div key={a.person.id}>
                <dt>{a.person.name}</dt>
                <dd className="muted">Skipped</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
    )
  })
}

/** Each choice with how many picked it, a bar as long as their share, and who they are. */
function Choices({
  question,
  said,
  skipped
}: {
  question: Question
  said: Answer[]
  skipped: Answer[]
}) {
  return (
    <ul className="choices">
      {(question.choices ?? []).map(choice => {
        const by = said.filter(a => a.answers[question.id] === choice)
        return (
          <li key={choice} className={by.length ? undefined : 'none'}>
            <span className="choice">{choice}</span>
            <span className="num">{by.length}</span>
            <span className="share" aria-hidden="true">
              <span style={{ width: `${(by.length / said.length) * 100}%` }} />
            </span>
            {by.length ? (
              <span className="muted">{by.map(a => a.person.name).join(', ')}</span>
            ) : null}
          </li>
        )
      })}
      {skipped.length ? (
        <li className="none">
          <span className="choice">Skipped</span>
          <span className="num">{skipped.length}</span>
          <span className="muted">{skipped.map(a => a.person.name).join(', ')}</span>
        </li>
      ) : null}
    </ul>
  )
}

function ByPlayer({ survey, answer }: { survey: Survey; answer: Answer }) {
  return (
    <section className="panel answers">
      <h2>{answer.person.name}</h2>
      <p className="muted">Answered {stamp(answer.at)}</p>
      <dl className="one">
        {survey.questions.map(q => (
          <div key={q.id}>
            <dt>{q.prompt}</dt>
            <dd className={answer.answers[q.id] ? undefined : 'muted'}>
              {answer.answers[q.id] ?? 'Skipped'}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
