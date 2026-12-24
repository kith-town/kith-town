import { useState } from 'react'
import { useIsMutating } from '@tanstack/react-query'
import { Button } from '@kithtown/ui/react/button'
import { Confirm } from '@kithtown/ui/react/confirm'
import { SafetyCredits } from './SafetyCredits.tsx'
import { StillHere } from './StillHere.tsx'
import { readText } from '../drafts.ts'
import { land, useKeeping, useLanding } from '../kept-edit.ts'
import { SAFETY_CREDITS } from '../../../src/safety-credits.ts'
import { surveySend, useSendSurvey } from '../sending.ts'
import type { NewQuestion, NewSurvey } from '../survey-question.ts'
import {
  useDeleteTemplate,
  useSaveTemplate,
  useSurveyTemplates,
  type SurveyTemplate
} from '../survey-templates.ts'
import { useMissing } from '../missing.tsx'
import { useKeepsPlace } from '../said.ts'
import { SendButton } from './SendButton.tsx'
import { Failed } from './Notice.tsx'

/** As the API holds them (src/surveys/index.ts, src/api/v1/survey-routes.ts). */
const MAX_QUESTIONS = 20
const MAX_TITLE = 120

type DraftQuestion = Omit<NewQuestion, 'choices'> & {
  choices: string
  /** Rewritten, and its writer says it no longer uses the tools it credited. */
  uncredited?: boolean
}
type Draft = { title: string; questions: DraftQuestion[] }
const blankQuestion = (): DraftQuestion => ({ prompt: '', kind: 'text', choices: '' })
const blank = (): Draft => ({ title: '', questions: [blankQuestion()] })

const draftOf = (survey: NewSurvey): Draft => ({
  title: survey.title,
  questions: survey.questions.map(q => ({ ...q, choices: (q.choices ?? []).join('\n') }))
})

const creditsOf = (q: DraftQuestion) => (q.credits && !q.uncredited ? { credits: q.credits } : {})

const surveyOf = (draft: Draft): NewSurvey => ({
  title: draft.title.trim(),
  questions: draft.questions.map(q =>
    q.kind === 'text'
      ? { prompt: q.prompt.trim(), kind: 'text', ...creditsOf(q) }
      : {
          prompt: q.prompt.trim(),
          kind: 'choice',
          choices: q.choices
            .split('\n')
            .map(c => c.trim())
            .filter(Boolean),
          ...creditsOf(q)
        }
  )
})

const same = (a: Draft, b: Draft) => JSON.stringify(surveyOf(a)) === JSON.stringify(surveyOf(b))

/** A survey left unsent, and the template it was filled from. */
interface Unsent {
  draft: Draft
  from: SurveyTemplate | null
}
const unsentAt = (key: string): Unsent | undefined => {
  try {
    const kept = JSON.parse(readText(key) ?? 'null') as Unsent | null
    return kept?.draft?.questions?.length ? kept : undefined
  } catch {
    return undefined
  }
}

/**
 * Write a survey and send it: from nothing, from one of Kith.town's templates,
 * or from one of your own. What is sent is whatever the form holds, so changing
 * it for one campaign leaves the template alone until you save it.
 */
export function NewSurveyForm({
  id,
  kept,
  players
}: {
  id: string
  /** Where this browser keeps one not sent yet. */
  kept: string
  players: number
}) {
  const send = useSendSurvey(id)
  const templates = useSurveyTemplates()
  const save = useSaveTemplate()
  const remove = useDeleteTemplate()
  const [unsent] = useState(() => unsentAt(kept))
  const [draft, setDraft] = useState<Draft>(() => unsent?.draft ?? blank())
  /** The template the form was filled from, as it was then. */
  const [from, setFrom] = useState<SurveyTemplate | null>(unsent?.from ?? null)
  /** What to start from instead, waiting for a yes to losing the changes made. */
  const [swap, setSwap] = useState<{ to: SurveyTemplate | null } | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [said, setSaid] = useState('')
  /** Which buttons were pressed last, the template's or the form's: what came of it shows beside them. */
  const [at, setAt] = useState<'template' | 'foot'>('foot')

  // Sent from this form or from one left since: not to be sent twice.
  const sending = useIsMutating({ mutationKey: surveySend(id) }) > 0
  const busy = sending || save.isPending || remove.isPending
  // Its template was rewritten or deleted since: this is a survey of its own then, and saves over nothing.
  const [checked, setChecked] = useState(!unsent?.from)
  if (!checked && !busy && templates.isSuccess && !templates.isFetching) {
    setChecked(true)
    const now = templates.data.templates.find(t => t.id === from?.id)
    if (from && !(now && same(draftOf(now), draftOf(from)))) setFrom(null)
  }
  const quiet = () => {
    setSaid('')
    send.reset()
    save.reset()
    remove.reset()
  }
  /** Nothing changes while an answer is on its way: it would be lost, and the same thing sent twice. */
  const change = (next: Partial<Draft>) => {
    if (busy) return
    quiet()
    setDraft(d => ({ ...d, ...next }))
  }
  const set = (i: number, next: Partial<DraftQuestion>) =>
    change({ questions: draft.questions.map((q, j) => (j === i ? { ...q, ...next } : q)) })
  const start = (template: SurveyTemplate | null) => {
    quiet()
    setFrom(template)
    setDraft(template ? draftOf(template) : blank())
  }

  const changed = !same(draft, from ? draftOf(from) : blank())
  const text = JSON.stringify({ draft, from } satisfies Unsent)
  useKeeping(kept, changed ? text : undefined)
  useLanding(kept, ({ text: sent }) => {
    if (text !== sent) return
    setFrom(null)
    setDraft(blank())
  })
  const [here, setHere] = useState(unsent !== undefined)
  if (here && !changed) setHere(false)
  const pick = (templateId: string) => {
    const to = templates.data?.templates.find(t => t.id === templateId) ?? null
    if (changed) setSwap({ to })
    else start(to)
  }

  const store = (template: SurveyTemplate | null, survey: NewSurvey) => {
    quiet()
    save.mutate(
      { id: template?.id ?? null, survey },
      {
        onSuccess: saved => {
          setFrom(saved)
          setDraft(draftOf(saved))
          setSaid(`Saved to your templates as “${saved.title}”.`)
        }
      }
    )
  }
  /** The form as it is now, as a new template: a copy says so, unless it was given its own title. */
  const copy = (pressed: 'template' | 'foot') => {
    setAt(pressed)
    const survey = surveyOf(draft)
    const title =
      from && survey.title === from.title
        ? `Copy of ${from.title}`.slice(0, MAX_TITLE)
        : survey.title
    store(null, { ...survey, title })
  }

  /** Only its button sends it: Enter in the title, renaming a copy, must not reach every player. */
  const sendIt = () => {
    quiet()
    setAt('foot')
    send
      .mutateAsync(surveyOf(draft), {
        onSuccess: () => setSaid('Sent. Each player has it in their Inbox and by DM.')
      })
      .then(
        () => land(kept, { text }),
        () => {} // Refused: said below.
      )
  }

  /** Reworded, only its writer knows if a question still uses the tool it credits. */
  const asKithWroteIt = (q: DraftQuestion) =>
    builtIn.some(t =>
      draftOf(t).questions.some(
        o =>
          o.prompt === q.prompt.trim() &&
          o.kind === q.kind &&
          (q.kind === 'text' || o.choices === q.choices.trim())
      )
    )

  const needs = useMissing({
    'survey-title': !draft.title.trim() && 'Give it a title.',
    ...Object.fromEntries(
      draft.questions.map((q, i) => [`survey-q${i}`, !q.prompt.trim() && 'Write the question.'])
    )
  })
  const full = draft.questions.length >= MAX_QUESTIONS
  const own = from !== null && !from.builtIn
  const place = useKeepsPlace<HTMLDivElement>(!own || changed)
  const builtIn = templates.data?.templates.filter(t => t.builtIn) ?? []
  const yours = templates.data?.templates.filter(t => !t.builtIn) ?? []
  const error = send.error ?? save.error ?? remove.error ?? templates.error
  const outcome = (
    <div role="status" ref={place}>
      {said ? <p className="notice">{said}</p> : null}
      {error ? <Failed>{error.message}</Failed> : null}
    </div>
  )
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>Send a survey</h2>
      </div>
      <form
        className="panel-body stack form"
        style={{ gap: 12 }}
        onSubmit={e => e.preventDefault()}
      >
        <StillHere left={here ? { discard: () => start(from) } : null} busy={busy} />
        <label className="stack" style={{ gap: 4 }}>
          Start from
          <select
            value={from?.id ?? ''}
            disabled={!templates.data || busy}
            onChange={e => pick(e.currentTarget.value)}
          >
            <option value="">A blank survey</option>
            <optgroup label="Kith.town’s templates">
              {builtIn.map(t => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </optgroup>
            {yours.length > 0 ? (
              <optgroup label="Your templates">
                {yours.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
        </label>
        {from ? (
          <div className="stack" style={{ gap: 8 }}>
            <p className="muted" style={{ margin: 0 }}>
              {from.about ? `${from.about} ` : ''}
              {from.builtIn
                ? 'Change anything before you send it. To keep your version for next time, make a copy.'
                : 'Change anything before you send it. The template stays as it is until you save it.'}
            </p>
            <div className="row">
              <SendButton
                size="sm"
                sending={busy}
                onClick={() => needs.ready() && copy('template')}
              >
                Make a copy
              </SendButton>
              {from.builtIn ? null : (
                <SendButton size="sm" sending={busy} onClick={() => setDeleting(true)}>
                  Delete this template
                </SendButton>
              )}
            </div>
          </div>
        ) : null}
        {at === 'template' ? outcome : null}
        <div className="stack" style={{ gap: 4 }}>
          <label htmlFor="survey-title">Title</label>
          <input
            id="survey-title"
            {...needs.mark('survey-title')}
            value={draft.title}
            maxLength={MAX_TITLE}
            placeholder="Session zero"
            onChange={e => change({ title: e.currentTarget.value })}
          />
          {needs.say('survey-title')}
        </div>
        {draft.questions.map((q, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: every field is controlled, so a question holds nothing of its own
          <fieldset key={i} className="stack" style={{ gap: 6 }}>
            <legend>Question {i + 1}</legend>
            <textarea
              id={`survey-q${i}`}
              {...needs.mark(`survey-q${i}`)}
              rows={1}
              style={{ minHeight: 0, fieldSizing: 'content' }}
              value={q.prompt}
              maxLength={500}
              aria-label={`Question ${i + 1}`}
              onChange={e => set(i, { prompt: e.currentTarget.value })}
            />
            {needs.say(`survey-q${i}`)}
            <div className="row">
              <select
                aria-label="Answered by"
                value={q.kind}
                onChange={e => set(i, { kind: e.currentTarget.value as DraftQuestion['kind'] })}
              >
                <option value="text">In their own words</option>
                <option value="choice">By picking one</option>
              </select>
              {draft.questions.length > 1 ? (
                <Button
                  size="sm"
                  label={`Remove question ${i + 1}`}
                  onClick={() => change({ questions: draft.questions.filter((_, j) => j !== i) })}
                >
                  Remove
                </Button>
              ) : null}
            </div>
            {q.credits && (q.uncredited || !asKithWroteIt(q)) ? (
              <label className="row">
                <input
                  type="checkbox"
                  checked={!q.uncredited}
                  onChange={e => set(i, { uncredited: !e.currentTarget.checked })}
                />
                Credit {q.credits.map(c => SAFETY_CREDITS[c]?.name ?? c).join(', ')}
              </label>
            ) : null}
            {q.kind === 'choice' ? (
              <textarea
                rows={Math.max(3, q.choices.split('\n').length)}
                aria-label="Choices, one a line"
                placeholder="One choice a line"
                value={q.choices}
                onChange={e => set(i, { choices: e.currentTarget.value })}
              />
            ) : null}
          </fieldset>
        ))}
        <div className="row">
          {full ? null : (
            <Button onClick={() => change({ questions: [...draft.questions, blankQuestion()] })}>
              Add a question
            </Button>
          )}
          {own ? (
            changed ? (
              <SendButton
                sending={busy}
                onClick={() => {
                  if (!needs.ready()) return
                  setAt('foot')
                  store(from, surveyOf(draft))
                }}
              >
                Save changes to the template
              </SendButton>
            ) : null
          ) : (
            <SendButton sending={busy} onClick={() => needs.ready() && copy('foot')}>
              Save as a template
            </SendButton>
          )}
          {players > 0 ? (
            <SendButton variant="primary" sending={busy} onClick={() => needs.ready() && sendIt()}>
              Send to {players} {players === 1 ? 'player' : 'players'}
            </SendButton>
          ) : null}
        </div>
        {full ? (
          <p className="muted">That’s {MAX_QUESTIONS} questions, the most one takes.</p>
        ) : null}
        {players === 0 ? <p className="muted">The campaign has no players to ask yet.</p> : null}
        {at === 'foot' ? outcome : null}
        <SafetyCredits questions={surveyOf(draft).questions} />
      </form>
      <Confirm
        open={swap !== null}
        heading="Replace what you’ve written?"
        message="Your changes to this survey aren’t saved."
        confirmLabel="Replace survey"
        cancelLabel="Keep writing"
        danger
        onStConfirm={() => {
          start(swap?.to ?? null)
          setSwap(null)
        }}
        onStCancel={() => setSwap(null)}
      />
      <Confirm
        open={deleting}
        heading={from ? `Delete “${from.title}”?` : ''}
        message="It leaves your templates for good. Surveys you already sent from it stay."
        confirmLabel="Delete template"
        cancelLabel="Cancel"
        danger
        onStConfirm={() => {
          setDeleting(false)
          if (!from) return
          const { id: gone, title } = from
          quiet()
          setAt('template')
          remove.mutate(gone, {
            onSuccess: () => {
              setFrom(null)
              // Questions changed for this campaign are kept, as a survey of its own.
              if (!changed) setDraft(blank())
              setSaid(`Deleted “${title}”.`)
            }
          })
        }}
        onStCancel={() => setDeleting(false)}
      />
    </section>
  )
}
