import { type FormEvent, useEffect, useRef, useState } from 'react'
import { useMissing } from '../missing.tsx'
import { SendButton } from './SendButton.tsx'
import { SubmitButton } from './SubmitButton.tsx'
import { Failed } from './Notice.tsx'

/** Mirrors `SESSION_NOTE_MAX` in src/sessions/note.ts. */
const LONGEST = 300

/** Its GM's word to the party, wherever the session is shown. */
export const SessionNote = ({ note }: { note: string | null | undefined }) =>
  note ? (
    <p className="session-note">
      <span className="muted">Note:</span> {note}
    </p>
  ) : null

/** Its GM writes it, changes it or takes it off, under the button that opened it. */
export function NoteForm({
  note,
  busy,
  refused,
  send,
  close
}: {
  note: string | null
  busy: boolean
  refused: string | null
  send: (note: string) => void
  close: () => void
}) {
  const [text, setText] = useState(note ?? '')
  // Opened below its button, so the keyboard goes to the field.
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => field.current?.focus(), [])
  const needs = useMissing({ 'session-note': !note && !text.trim() && 'Write the note first.' })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (needs.ready()) send(text.trim())
  }
  return (
    <form className="stack gap-8" onSubmit={submit}>
      <div className="field">
        <label htmlFor="session-note">Note for the party</label>
        <textarea
          id="session-note"
          ref={field}
          rows={2}
          maxLength={LONGEST}
          value={text}
          placeholder="Level up before Saturday"
          {...needs.mark('session-note', 'session-note-hint')}
          onChange={e => setText(e.target.value)}
        />
        <p className="hint" id="session-note-hint">
          Everybody in the campaign sees it with this session, and it goes out with the reminder.
          {note ? ' Empty it to take it off.' : ''}
        </p>
        {needs.say('session-note')}
      </div>
      {refused ? <Failed>{refused}</Failed> : null}
      <div className="row">
        <SubmitButton sending={busy}>Save note</SubmitButton>
        <SendButton type="button" sending={busy} onClick={close}>
          Cancel
        </SendButton>
      </div>
    </form>
  )
}
