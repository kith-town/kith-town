import { useState } from 'react'
import { useIsMutating } from '@tanstack/react-query'
import { suggestionSend, useSuggestion } from '../sending.ts'
import { readText } from '../drafts.ts'
import { land, useDraftKey, useKeeping, useLanding } from '../kept-edit.ts'
import { SafetyCreditLine } from './SafetyCreditLine.tsx'
import { StillHere } from './StillHere.tsx'
import { useMissing } from '../missing.tsx'
import { SubmitButton } from './SubmitButton.tsx'
import { Failed } from './Notice.tsx'

/** The suggestion box: words for the organiser, with your name or without it. Nothing goes to Discord. */
export function SuggestionBox({ slug }: { slug: string }) {
  const kept = useDraftKey('suggestion', slug)
  return <Box key={kept} slug={slug} kept={kept} />
}

/** Words not left in the box yet are kept in this tab alone: they go with it, and with signing out. */
function Box({ slug, kept }: { slug: string; kept: string }) {
  const suggest = useSuggestion(slug)
  const [text, setText] = useState(() => readText(kept, 'session') ?? '')
  const [here, setHere] = useState(text !== '')
  useKeeping(kept, text || undefined, 'session')
  useLanding(kept, ({ text: sent }) => {
    if (text === sent) setText('')
  })
  // Left in from this box or from one closed since: not to go in twice.
  const busy = useIsMutating({ mutationKey: suggestionSend(slug) }) > 0
  if (here && !text) setHere(false)
  const [anonymous, setAnonymous] = useState(true)
  const [left, setLeft] = useState<'named' | 'anonymous' | null>(null)
  const needs = useMissing({ suggestion: !text.trim() && 'Write your suggestion first.' })

  return (
    <section className="panel" id="suggestions">
      <h2 className="panel-head label">Suggestion box</h2>
      <form
        className="panel-body"
        onSubmit={e => {
          e.preventDefault()
          const body = text.trim()
          if (!needs.ready()) return
          suggest
            .mutateAsync(
              { body, anonymous },
              { onSuccess: () => setLeft(anonymous ? 'anonymous' : 'named') }
            )
            .then(
              () => land(kept, { text }, 'session'),
              () => {} // Refused: said below.
            )
        }}
      >
        <p className="muted" style={{ margin: 0 }}>
          Something you loved, or something you’d like to see next? Only the GM reads these.
        </p>
        <StillHere left={here ? { discard: () => setText('') } : null} busy={busy} />
        <div className="field" style={{ flex: 'none' }}>
          <label className="visually-hidden" htmlFor="suggestion">
            Your suggestion
          </label>
          <textarea
            id="suggestion"
            {...needs.mark('suggestion')}
            value={text}
            maxLength={2000}
            readOnly={busy}
            onChange={e => {
              setText(e.target.value)
              setLeft(null)
            }}
          />
          {needs.say('suggestion')}
        </div>
        <label className="row" style={{ gap: 8 }}>
          <input
            type="checkbox"
            checked={anonymous}
            onChange={e => setAnonymous(e.target.checked)}
          />
          <span>Leave it anonymously</span>
        </label>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          {anonymous
            ? 'Kith.town keeps no name with it, only the day, so nobody can tell it was you.'
            : 'Your name goes with it.'}
        </p>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          Based on <SafetyCreditLine id="stars-and-wishes" />.
        </p>
        {suggest.error ? <Failed>{suggest.error.message}</Failed> : null}
        {left ? (
          <p className="notice">
            Thanks. It’s in the box{left === 'anonymous' ? ', with no name on it' : ''}.
          </p>
        ) : null}
        <div className="row">
          <SubmitButton variant="primary" sending={busy}>
            {busy ? 'Leaving it…' : 'Leave a suggestion'}
          </SubmitButton>
        </div>
      </form>
    </section>
  )
}
