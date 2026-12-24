import { useEffect, useRef, useState } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { ApiError } from '../api.ts'
import { type Lines, useLineEdits, useLines } from '../lines.ts'
import { SafetyCreditLine } from './SafetyCreditLine.tsx'
import { useMissing } from '../missing.tsx'
import { SubmitButton } from './SubmitButton.tsx'
import { Removable } from './Removable.tsx'
import { Failed } from './Notice.tsx'

const KINDS = [
  { kind: 'line', heading: 'Lines', means: 'Never in this campaign.' },
  { kind: 'veil', heading: 'Veils', means: 'Fine, as long as it’s out of view.' }
] as const

/** What stays out of this campaign, or out of view. Everybody in it reads and adds; nobody sees who did. */
export function LinesAndVeils({ slug }: { slug: string }) {
  const { data, error } = useLines(slug)
  const panel = useRef<HTMLElement>(null)
  // The GM's note links here, and the list is on the page only after the browser has looked for it.
  const loaded = data !== undefined
  useEffect(() => {
    if (loaded && window.location.hash === '#lines') panel.current?.scrollIntoView()
  }, [loaded])
  // Not in the campaign: it has no list for them.
  if (error instanceof ApiError && (error.status === 404 || error.status === 401)) return null
  return (
    <section className="panel" id="lines" ref={panel}>
      <h2 className="panel-head label">Lines and veils</h2>
      <div className="panel-body stack">
        {data ? (
          <List slug={slug} data={data} />
        ) : (
          <p className="muted">{error ? 'Kith.town couldn’t load the list.' : 'Loading…'}</p>
        )}
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          Based on <SafetyCreditLine id="lines-and-veils" />.
        </p>
      </div>
    </section>
  )
}

function List({ slug, data }: { slug: string; data: Lines }) {
  const { add, remove } = useLineEdits(slug)
  const [kind, setKind] = useState<'line' | 'veil'>('line')
  const [body, setBody] = useState('')
  const needs = useMissing({ 'line-body': !body.trim() && 'Write the subject first.' })
  // Shut until somebody has one to add, so the page stays short.
  const [open, setOpen] = useState(false)
  const failed = add.error ?? remove.error
  return (
    <>
      {KINDS.map(({ kind, heading, means }) => {
        const here = data.lines.filter(line => line.kind === kind)
        return (
          <div key={kind}>
            <h3 style={{ margin: 0 }}>{heading}</h3>
            <p className="muted" style={{ margin: 0 }}>
              {means}
            </p>
            {here.length === 0 ? (
              <p style={{ margin: '4px 0 0' }}>None yet.</p>
            ) : (
              <ul style={{ margin: '4px 0 0', padding: 0, listStyle: 'none' }}>
                {here.map(line => (
                  <li
                    key={line.id}
                    className="row"
                    style={{ flexWrap: 'nowrap', justifyContent: 'space-between', minHeight: 28 }}
                  >
                    {data.mayRemove ? (
                      <Removable
                        name={line.body}
                        remove={() => {
                          add.reset()
                          return remove.mutateAsync(line.id)
                        }}
                      >
                        <span className="line-body">{line.body}</span>
                      </Removable>
                    ) : (
                      <span className="line-body">{line.body}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      })}
      {failed ? <Failed>{failed.message}</Failed> : null}
      {!open ? (
        <div className="row">
          <Button
            onClick={() => {
              needs.reset()
              setOpen(true)
            }}
          >
            Add a line or a veil
          </Button>
        </div>
      ) : (
        <form
          className="stack"
          onSubmit={e => {
            e.preventDefault()
            if (add.isPending || !needs.ready()) return
            remove.reset()
            add.mutate({ kind, body: body.trim() }, { onSuccess: () => setBody('') })
          }}
        >
          <div className="field" style={{ flex: 'none' }}>
            <label htmlFor="line-body">Add a subject</label>
            <input
              id="line-body"
              value={body}
              maxLength={200}
              {...needs.mark('line-body')}
              onChange={e => setBody(e.target.value)}
            />
            {needs.say('line-body')}
          </div>
          <fieldset className="row" style={{ gap: 16, border: 0, margin: 0, padding: 0 }}>
            <legend className="visually-hidden">Line or veil</legend>
            {KINDS.map(one => (
              <label key={one.kind} className="row" style={{ gap: 6 }}>
                <input
                  type="radio"
                  name="line-kind"
                  checked={kind === one.kind}
                  onChange={() => setKind(one.kind)}
                />
                <span>{one.kind === 'line' ? 'Line' : 'Veil'}</span>
              </label>
            ))}
          </fieldset>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            Everybody in the campaign can read the list. Your GM is told about a new one, but never
            who added it.
            {data.mayRemove ? '' : ' To take one off, ask your GM.'}
          </p>
          <div className="row">
            <SubmitButton variant="primary" sending={add.isPending}>
              Add {kind}
            </SubmitButton>
            <Button onClick={() => setOpen(false)}>Done</Button>
          </div>
        </form>
      )}
    </>
  )
}
