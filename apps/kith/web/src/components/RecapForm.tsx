import { useEffect, useState } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { useMe } from '../api.ts'
import { clearText, draftKey, keepText, readText } from '../drafts.ts'
import { useRecap } from '../inbox.ts'
import { SubmitButton } from './SubmitButton.tsx'

const hashOf = (text: string) =>
  [...text].reduce((hash, char) => (hash * 31 + (char.codePointAt(0) ?? 0)) | 0, 7)

/** Where this browser keeps a recap not saved yet: a new one of a session, or a change to one. */
export function useRecapDraft(sessionId: string, written?: { id: number; body: string }): string {
  const me = useMe().data
  // A change is kept for the words it began from: changed since elsewhere, it starts from those.
  const about = written ? `${written.id}-${hashOf(written.body)}` : 'new'
  return draftKey(me?.signedIn ? me.user.id : '', 'recap', sessionId, about)
}

interface Writing {
  sessionId: string
  /** The one being changed. */
  written?: { id: number; body: string }
  /** What was posted there stays as it was. */
  tellsDiscord?: boolean
  onSaved: () => void
  onRefused?: (error: Error) => void
  onClose: () => void
}

/** A recap being written, or one put right. Left unsaved, it is there on coming back. */
export function RecapForm(writing: Writing) {
  // As it was on opening: read again meanwhile, it never takes the words being typed.
  const [written] = useState(writing.written)
  const draft = useRecapDraft(writing.sessionId, written)
  // Somebody else signed in from another tab starts from their own.
  return (
    <Form
      key={draft}
      {...writing}
      {...(written ? { written } : {})}
      draft={draft}
      changed={writing.written?.body !== written?.body}
    />
  )
}

function Form({
  draft,
  sessionId,
  written,
  tellsDiscord = false,
  onSaved,
  onRefused,
  onClose,
  changed
}: Writing & { draft: string; changed: boolean }) {
  const recap = useRecap()
  const before = written?.body ?? ''
  const [body, setBody] = useState(() => readText(draft) ?? before)
  const field = `recap-${sessionId}-${written?.id ?? 'new'}`
  useEffect(() => {
    if (body === before) clearText(draft)
    else keepText(draft, body)
  }, [draft, before, body])
  return (
    <form
      className="panel inbox-form"
      onSubmit={event => {
        event.preventDefault()
        // A promise answers even a form already left, so its draft goes with it.
        recap.mutateAsync({ sessionId, body, ...(written ? { logId: written.id } : {}) }, {}).then(
          () => {
            if (readText(draft) === body) clearText(draft)
            onSaved()
          },
          onRefused ?? (() => {})
        )
      }}
    >
      <div className="field">
        <label htmlFor={field}>What happened</label>
        <textarea
          id={field}
          value={body}
          maxLength={4000}
          readOnly={recap.isPending}
          onChange={event => setBody(event.target.value)}
          required
        />
      </div>
      {written && tellsDiscord ? (
        <p className="muted">If it’s already up in Discord, it stays there as it was.</p>
      ) : null}
      {changed && recap.isIdle ? (
        <p className="notice" role="status">
          This was changed somewhere else while you were writing. Saving puts your words in its
          place.
        </p>
      ) : null}
      {recap.error ? (
        <p className="notice error" role="alert">
          {recap.error.message}
        </p>
      ) : null}
      <div className="row">
        <SubmitButton
          variant="primary"
          disabled={recap.isPending || body.trim() === '' || body === before}
        >
          {written ? 'Save the change' : 'Save the recap'}
        </SubmitButton>
        <Button type="button" disabled={recap.isPending} onClick={onClose}>
          Not now
        </Button>
      </div>
    </form>
  )
}
