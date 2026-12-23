import { useState } from 'react'
import type { UseMutationResult } from '@tanstack/react-query'
import { CONDUCT_MAX, useCampaignConduct, useSaveCampaignConduct } from '../conduct.ts'
import { Markdown } from '../markdown.tsx'
import { SubmitButton } from './SubmitButton.tsx'
import { SendButton } from './SendButton.tsx'

/** Writes one code of conduct, in Markdown, beside how it will read. Saving it empty takes it away. */
export function ConductForm({
  id,
  label,
  saved,
  save,
  onDone
}: {
  id: string
  label: string
  /** As it is kept now; empty for none. */
  saved: string
  save: Pick<UseMutationResult<unknown, Error, string>, 'mutate' | 'isPending' | 'error'>
  /** Where the form is opened to write, and shut after: called on both ways out. */
  onDone?: () => void
}) {
  // Null until somebody types, so what another GM saves meanwhile shows here.
  const [typed, setTyped] = useState<string | null>(null)
  const text = typed ?? saved
  const [kept, setKept] = useState(false)
  const changed = text.trim() !== saved.trim()
  return (
    <form
      className="stack"
      onSubmit={e => {
        e.preventDefault()
        if (!changed || save.isPending) return
        save.mutate(text.trim(), {
          onSuccess: () => {
            setTyped(null)
            setKept(true)
            onDone?.()
          }
        })
      }}
    >
      <div className="pitch-row">
        <div className="field">
          <label htmlFor={id}>{label} (Markdown)</label>
          <textarea
            id={id}
            value={text}
            maxLength={CONDUCT_MAX}
            rows={10}
            // Nothing typed while it is on its way could be lost.
            readOnly={save.isPending}
            onChange={e => {
              setKept(false)
              setTyped(e.target.value)
            }}
          />
        </div>
        <div className="field pitch-shown">
          <span className="label">As people read it</span>
          <div className="pitch-preview prose">
            {text.trim() ? (
              <Markdown source={text} />
            ) : (
              <p className="muted">Your words show here.</p>
            )}
          </div>
        </div>
      </div>
      {save.error ? (
        <p className="notice error" role="alert">
          {save.error.message}
        </p>
      ) : null}
      <div className="row">
        <SubmitButton variant="primary" sending={save.isPending} disabled={!changed}>
          Save
        </SubmitButton>
        {onDone ? (
          <SendButton onClick={onDone} sending={save.isPending}>
            Cancel
          </SendButton>
        ) : changed ? (
          <SendButton onClick={() => setTyped(null)} sending={save.isPending}>
            Undo changes
          </SendButton>
        ) : null}
        <span role="status">{kept && !changed ? 'Saved.' : ''}</span>
      </div>
    </form>
  )
}

/** A campaign's own, on its Page tab. */
export function CampaignConductForm({ id }: { id: string }) {
  const conduct = useCampaignConduct(id)
  const save = useSaveCampaignConduct(id)
  return (
    <section className="panel">
      <h2 className="panel-head label">Its own code of conduct</h2>
      <div className="panel-body stack">
        <p className="muted">
          Only for this campaign. Its page shows this first, then{' '}
          <a href="/coc">the one each GM keeps</a> for every campaign they run.
        </p>
        {conduct.data ? (
          <ConductForm
            id="campaign-conduct"
            label="For this campaign"
            saved={conduct.data.campaign ?? ''}
            save={save}
          />
        ) : conduct.isError ? (
          <p className="notice error">{conduct.error.message}</p>
        ) : null}
      </div>
    </section>
  )
}
