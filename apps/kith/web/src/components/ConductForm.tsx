import { useState } from 'react'
import type { UseMutationResult } from '@tanstack/react-query'
import { CONDUCT_MAX, useCampaignConduct, useSaveCampaignConduct } from '../conduct.ts'
import { Markdown } from '../markdown.tsx'
import { SaveRow } from './SaveRow.tsx'
import { useJustNow } from '../said.ts'
import { SubmitButton } from './SubmitButton.tsx'
import { SendButton } from './SendButton.tsx'
import { Failed, Unloaded } from './Notice.tsx'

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
  const [kept, setKept] = useJustNow()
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
          <span className="label">Preview</span>
          <div className="pitch-preview prose">
            {text.trim() ? (
              <Markdown source={text} />
            ) : (
              <p className="muted">Your words show here.</p>
            )}
          </div>
        </div>
      </div>
      {onDone ? (
        <>
          {save.error ? <Failed>{save.error.message}</Failed> : null}
          <div className="row">
            {changed ? (
              <SubmitButton variant="primary" sending={save.isPending}>
                Save
              </SubmitButton>
            ) : null}
            <SendButton onClick={onDone} sending={save.isPending}>
              Cancel
            </SendButton>
          </div>
        </>
      ) : (
        <SaveRow
          changed={changed ? ['Code of conduct'] : []}
          saving={save.isPending}
          saved={kept}
          failed={save.error?.message}
          onDiscard={() => setTyped(null)}
        />
      )}
    </form>
  )
}

/** A campaign's own, in its Settings. */
export function CampaignConductForm({ id }: { id: string }) {
  const conduct = useCampaignConduct(id)
  const save = useSaveCampaignConduct(id)
  return (
    <section className="panel">
      <h2 className="panel-head label">Code of conduct for this campaign</h2>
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
        ) : (
          <Unloaded what="This campaign’s code of conduct" query={conduct} />
        )}
      </div>
    </section>
  )
}
