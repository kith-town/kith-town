import { useState } from 'react'
import { useSuggestion } from '../api.ts'
import { SafetyCreditLine } from './SafetyCreditLine.tsx'
import { SubmitButton } from './SubmitButton.tsx'

/** The suggestion box: words for the organiser, with your name or without it. Nothing goes to Discord. */
export function SuggestionBox({ slug }: { slug: string }) {
  const suggest = useSuggestion(slug)
  const [text, setText] = useState('')
  const [anonymous, setAnonymous] = useState(true)
  const [left, setLeft] = useState<'named' | 'anonymous' | null>(null)

  return (
    <section className="panel" id="suggestions">
      <h2 className="panel-head label">Suggestion box</h2>
      <form
        className="panel-body"
        onSubmit={e => {
          e.preventDefault()
          const body = text.trim()
          if (!body) return
          suggest.mutate(
            { body, anonymous },
            {
              onSuccess: () => {
                setText('')
                setLeft(anonymous ? 'anonymous' : 'named')
              }
            }
          )
        }}
      >
        <p className="muted" style={{ margin: 0 }}>
          Something you loved, or something you’d like to see next? Only the GM reads these.
        </p>
        <label className="field" style={{ flex: 'none' }}>
          <span className="visually-hidden">Your suggestion</span>
          <textarea
            value={text}
            maxLength={2000}
            onChange={e => {
              setText(e.target.value)
              setLeft(null)
            }}
          />
        </label>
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
        {suggest.error ? <p className="notice error">{suggest.error.message}</p> : null}
        {left ? (
          <p className="notice">
            Thanks. It’s in the box{left === 'anonymous' ? ', with no name on it' : ''}.
          </p>
        ) : null}
        <div className="row">
          <SubmitButton variant="primary" disabled={suggest.isPending || !text.trim()}>
            {suggest.isPending ? 'Leaving it…' : 'Leave a suggestion'}
          </SubmitButton>
        </div>
      </form>
    </section>
  )
}
