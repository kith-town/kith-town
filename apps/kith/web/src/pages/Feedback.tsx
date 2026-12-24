import { useState } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { useFeedback, useMe } from '../api.ts'
import { cameFrom } from '../came-from.ts'
import { Header } from '../components/Header.tsx'
import { SubmitButton } from '../components/SubmitButton.tsx'
import { useMissing } from '../missing.tsx'
import { signInHref } from '../signin.ts'
import { SplitPage } from '../components/SplitPage.tsx'
import { Failed } from '../components/Notice.tsx'

/**
 * `/feedback`: Suggest or report, linked from every page's footer, as on the
 * game sites. Anybody may open it; sending needs a sign-in (the five-a-day
 * limit needs a name), so a signed-out reader is offered one here.
 */
export function Feedback() {
  const me = useMe()
  return (
    <>
      <Header coal />
      <SplitPage
        name="Suggest or report"
        sideLabel="About feedback"
        side={<p className="side-tagline">Got an idea for Kith.town, or found something broken?</p>}
      >
        <div className="stack halves-main" aria-busy={me.isPending}>
          {me.data?.signedIn ? <FeedbackForm /> : null}
          {me.data && !me.data.signedIn ? (
            <>
              <p className="muted">
                Sign in to send it: that keeps it to five notes a day each. Your name is never on
                it.
              </p>
              <div className="row">
                <Button variant="primary" href={signInHref()}>
                  Sign in
                </Button>
              </div>
            </>
          ) : null}
        </div>
      </SplitPage>
    </>
  )
}

/**
 * A note about Kith.town itself (not a game: that is the game's suggestion
 * box), filed within the hour as a public GitHub issue with no name on it. The
 * form says it goes public before anybody types.
 */
function FeedbackForm() {
  const send = useFeedback()
  const [kind, setKind] = useState<'suggestion' | 'report'>('suggestion')
  const [text, setText] = useState('')
  const needs = useMissing({ 'feedback-note': !text.trim() && 'Write your note first.' })
  const [sent, setSent] = useState(false)
  return (
    <section className="panel">
      <h2 className="panel-head label">Your note</h2>
      <form
        className="panel-body"
        onSubmit={e => {
          e.preventDefault()
          const note = text.trim()
          if (!needs.ready()) return
          send.mutate(
            { kind, text: note, page: cameFrom() },
            {
              onSuccess: () => {
                setText('')
                setSent(true)
              }
            }
          )
        }}
      >
        <p className="muted" style={{ margin: 0 }}>
          It becomes a public issue on{' '}
          <a href="https://github.com/kith-town/kith-town/issues?q=label%3Afeedback">
            Kith.town’s GitHub
          </a>{' '}
          within the hour, with no name on it. Don’t put anything private in it.
        </p>
        <div className="row" style={{ gap: 16 }}>
          <label className="row" style={{ gap: 8 }}>
            <input
              type="radio"
              name="feedback-kind"
              checked={kind === 'suggestion'}
              onChange={() => setKind('suggestion')}
            />
            <span>A suggestion</span>
          </label>
          <label className="row" style={{ gap: 8 }}>
            <input
              type="radio"
              name="feedback-kind"
              checked={kind === 'report'}
              onChange={() => setKind('report')}
            />
            <span>Something broken</span>
          </label>
        </div>
        <div className="field" style={{ flex: 'none' }}>
          <label className="visually-hidden" htmlFor="feedback-note">
            Your note
          </label>
          <textarea
            id="feedback-note"
            {...needs.mark('feedback-note')}
            value={text}
            maxLength={2000}
            onChange={e => {
              setText(e.target.value)
              setSent(false)
            }}
          />
          {needs.say('feedback-note')}
        </div>
        {send.error ? <Failed>{send.error.message}</Failed> : null}
        {sent ? <p className="notice">Thanks. It goes up within the hour.</p> : null}
        <div className="row">
          <SubmitButton variant="primary" sending={send.isPending}>
            Send
          </SubmitButton>
        </div>
      </form>
    </section>
  )
}
