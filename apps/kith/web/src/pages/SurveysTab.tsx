import { useState, type FormEvent } from 'react'
import { useParams } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import {
  useCloseSurvey,
  useSendSurvey,
  useTableSurveys,
  type NewSurvey,
  type TableSurveys
} from '../api.ts'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { SubmitButton } from '../components/SubmitButton.tsx'
import { onDay } from '../format.ts'
import { TableFrame } from './TablePage.tsx'

/**
 * A table's Surveys tab: private questions for its players, like a session
 * zero doc. Each player gets one in their Inbox and by DM and answers it
 * privately; the answers are read here, by whoever runs the table, and nowhere else.
 */
export function SurveysTab() {
  const { id } = useParams({ from: '/shell/dashboard/tables/$id/surveys' })
  const surveys = useTableSurveys(id)
  return (
    <TableFrame id={id}>
      {surveys.isError ? (
        <div className="notice error">
          <p>{surveys.error.message}</p>
          <GetJarvis />
        </div>
      ) : null}
      {surveys.data ? (
        <>
          <NewSurveyForm key={id} id={id} players={surveys.data.players} />
          {surveys.data.surveys.map(survey => (
            <Results key={survey.id} tableId={id} survey={survey} players={surveys.data.players} />
          ))}
        </>
      ) : null}
    </TableFrame>
  )
}

type DraftQuestion = { prompt: string; kind: 'text' | 'choice'; choices: string }
const blank = (): DraftQuestion => ({ prompt: '', kind: 'text', choices: '' })

function NewSurveyForm({ id, players }: { id: string; players: number }) {
  const send = useSendSurvey(id)
  const [title, setTitle] = useState('')
  const [questions, setQuestions] = useState<DraftQuestion[]>([blank()])
  const [sent, setSent] = useState(false)
  const set = (i: number, change: Partial<DraftQuestion>) => {
    setSent(false)
    setQuestions(qs => qs.map((q, j) => (j === i ? { ...q, ...change } : q)))
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const survey: NewSurvey = {
      title: title.trim(),
      questions: questions.map(q =>
        q.kind === 'text'
          ? { prompt: q.prompt.trim(), kind: 'text' }
          : {
              prompt: q.prompt.trim(),
              kind: 'choice',
              choices: q.choices
                .split('\n')
                .map(c => c.trim())
                .filter(Boolean)
            }
      )
    }
    send.mutate(survey, {
      onSuccess: () => {
        setTitle('')
        setQuestions([blank()])
        setSent(true)
      }
    })
  }
  const ready = title.trim() !== '' && questions.every(q => q.prompt.trim() !== '')
  return (
    <section className="panel">
      <div className="panel-head label">
        <span>Send a survey</span>
      </div>
      <form className="panel-body stack form" style={{ gap: 12 }} onSubmit={submit}>
        <label className="stack" style={{ gap: 4 }}>
          Title
          <input
            value={title}
            maxLength={120}
            placeholder="Session zero"
            onChange={e => (setSent(false), setTitle(e.currentTarget.value))}
          />
        </label>
        {questions.map((q, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: questions are only added at the end, and every field is controlled
          <fieldset key={i} className="stack" style={{ gap: 6 }}>
            <legend>Question {i + 1}</legend>
            <input
              value={q.prompt}
              maxLength={500}
              aria-label={`Question ${i + 1}`}
              onChange={e => set(i, { prompt: e.currentTarget.value })}
            />
            <div className="row">
              <select
                aria-label="Answered by"
                value={q.kind}
                onChange={e => set(i, { kind: e.currentTarget.value as DraftQuestion['kind'] })}
              >
                <option value="text">In their own words</option>
                <option value="choice">By picking one</option>
              </select>
              {questions.length > 1 ? (
                <Button size="sm" onClick={() => setQuestions(qs => qs.filter((_, j) => j !== i))}>
                  Remove
                </Button>
              ) : null}
            </div>
            {q.kind === 'choice' ? (
              <textarea
                rows={3}
                aria-label="Choices, one a line"
                placeholder="One choice a line"
                value={q.choices}
                onChange={e => set(i, { choices: e.currentTarget.value })}
              />
            ) : null}
          </fieldset>
        ))}
        <div className="row">
          <Button
            disabled={questions.length >= 20}
            onClick={() => setQuestions(qs => [...qs, blank()])}
          >
            Add a question
          </Button>
          <SubmitButton variant="primary" disabled={send.isPending || !ready || players === 0}>
            Send to {players} {players === 1 ? 'player' : 'players'}
          </SubmitButton>
        </div>
        {players === 0 ? <p className="muted">The campaign has no players to ask yet.</p> : null}
        {sent ? <p className="notice">Sent. Each player has it in their Inbox and by DM.</p> : null}
        {send.error ? <p className="notice error">{send.error.message}</p> : null}
      </form>
    </section>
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
        <span>{survey.title}</span>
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
            <Button disabled={close.isPending} onClick={() => close.mutate(survey.id)}>
              Close it to answers
            </Button>
            {close.error ? <span className="notice error">{close.error.message}</span> : null}
          </div>
        ) : null}
      </div>
    </section>
  )
}
