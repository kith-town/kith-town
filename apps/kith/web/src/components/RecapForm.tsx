import { useEffect, useState } from 'react'
import { useMe } from '../api.ts'
import { clearText, draftKey, hashOf, keepText, readText } from '../drafts.ts'
import { useRecap } from '../inbox.ts'
import { useMissing } from '../missing.tsx'
import { LinkingText } from './LinkingText.tsx'
import { SubmitButton } from './SubmitButton.tsx'
import { SendButton } from './SendButton.tsx'
import { Failed } from './Notice.tsx'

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
  const needs = useMissing({ [field]: !body.trim() && 'Write what happened first.' })
  return (
    <form
      className="panel inbox-form"
      onSubmit={event => {
        event.preventDefault()
        if (!needs.ready()) return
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
        <LinkingText
          id={field}
          value={body}
          maxLength={4000}
          readOnly={recap.isPending}
          onText={setBody}
          {...needs.mark(field)}
        />
        {needs.say(field)}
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
      {recap.error ? <Failed>{recap.error.message}</Failed> : null}
      <div className="row">
        {written && body === before ? null : (
          <SubmitButton variant="primary" sending={recap.isPending}>
            {written ? 'Save the change' : 'Save the recap'}
          </SubmitButton>
        )}
        <SendButton type="button" sending={recap.isPending} onClick={onClose}>
          Cancel
        </SendButton>
      </div>
    </form>
  )
}
