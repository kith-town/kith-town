import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { ApiError } from '../api.ts'
import { type Line, type LineKind, type Lines, useLineEdits, useLines } from '../lines.ts'
import { SafetyCreditLine } from './SafetyCreditLine.tsx'
import { type Needs, useMissing } from '../missing.tsx'
import { SubmitButton } from './SubmitButton.tsx'
import { Removable } from './Removable.tsx'
import { Failed } from './Notice.tsx'

const KINDS = [
  { kind: 'line', heading: 'Lines', means: 'Never in this campaign.' },
  { kind: 'veil', heading: 'Veils', means: 'Fine, as long as it’s out of view.' }
] as const

/**
 * What stays out of this campaign, or out of view. Everybody in it reads and adds, and nobody sees
 * who did; its GM changes them and takes them off.
 */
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
        <p className="muted small" style={{ margin: 0 }}>
          Based on <SafetyCreditLine id="lines-and-veils" />.
        </p>
      </div>
    </section>
  )
}

function List({ slug, data }: { slug: string; data: Lines }) {
  const { add, change, remove } = useLineEdits(slug)
  const [kind, setKind] = useState<LineKind>('line')
  const [body, setBody] = useState('')
  const needs = useMissing({ 'line-body': !body.trim() && 'Write the subject first.' })
  // Shut until somebody has one to add, so the page stays short.
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  // The form goes, and the keyboard back to its row, once that stands under the heading it is for now.
  const list = useRef<HTMLDivElement>(null)
  const [back, setBack] = useState<Pick<Line, 'id' | 'kind'> | null>(null)
  useEffect(() => {
    if (!back || !data.lines.some(line => line.id === back.id && line.kind === back.kind)) return
    const edit = list.current?.querySelector<HTMLElement>(`[data-line="${back.id}"] st-button`)
    // It takes the focus only once it has drawn itself.
    void Promise.resolve(edit && 'updateComplete' in edit && edit.updateComplete).then(() =>
      edit?.focus()
    )
    setBack(null)
  }, [back, data.lines])
  const failed = add.error ?? remove.error
  return (
    <div className="stack" ref={list}>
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
                    data-line={line.id}
                    className="row"
                    style={{ flexWrap: 'nowrap', justifyContent: 'space-between', minHeight: 28 }}
                  >
                    {data.mayRemove && editing === line.id ? (
                      <EditLine
                        line={line}
                        change={change}
                        onDone={kind => {
                          setEditing(null)
                          setBack({ id: line.id, kind })
                        }}
                      />
                    ) : data.mayRemove ? (
                      <Removable
                        name={line.body}
                        remove={() => {
                          add.reset()
                          return remove.mutateAsync(line.id)
                        }}
                      >
                        <span className="line-body" style={{ flex: 1 }}>
                          {line.body}
                        </span>
                        <Button
                          size="sm"
                          label={`Edit ${line.body}`}
                          onClick={() => {
                            change.reset()
                            setEditing(line.id)
                          }}
                        >
                          Edit
                        </Button>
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
          <Fields
            {...{ body, setBody, kind, setKind, needs }}
            id="line-body"
            label="Add a subject"
          />
          <p className="muted small" style={{ margin: 0 }}>
            Everybody in the campaign can read the list. Your GM is told about a new one, but never
            who added it.
            {data.mayRemove ? '' : ' To change one or take it off, ask your GM.'}
          </p>
          <div className="row">
            <SubmitButton variant="primary" sending={add.isPending}>
              Add {kind}
            </SubmitButton>
            <Button onClick={() => setOpen(false)}>Done</Button>
          </div>
        </form>
      )}
    </div>
  )
}

/** One of them, open for its GM to change its words or which it is. */
function EditLine({
  line,
  change,
  onDone
}: {
  line: Line
  change: ReturnType<typeof useLineEdits>['change']
  /** Closed, and which it is now. */
  onDone: (kind: LineKind) => void
}) {
  const [kind, setKind] = useState(line.kind)
  const [body, setBody] = useState(line.body)
  const id = useId()
  const needs = useMissing({ [id]: !body.trim() && 'Write the subject first.' })
  const field = useRef<HTMLFormElement>(null)
  useEffect(() => field.current?.querySelector('input')?.focus(), [])
  return (
    <form
      ref={field}
      className="stack"
      style={{ flex: 1, minWidth: 0, margin: '8px 0 16px' }}
      aria-label={`Edit ${line.body}`}
      onSubmit={e => {
        e.preventDefault()
        if (change.isPending || !needs.ready()) return
        const now = { id: line.id, kind, body: body.trim() }
        if (now.kind === line.kind && now.body === line.body) return onDone(line.kind)
        change.mutate(now, { onSuccess: () => onDone(kind) })
      }}
    >
      <Fields {...{ id, body, setBody, kind, setKind, needs }} label="Subject" />
      {change.error ? <Failed>{change.error.message}</Failed> : null}
      <div className="row">
        <SubmitButton variant="primary" sending={change.isPending}>
          Save
        </SubmitButton>
        <Button onClick={() => onDone(line.kind)}>Cancel</Button>
      </div>
    </form>
  )
}

/** A subject, and whether it is a line or a veil. */
function Fields({
  id,
  label,
  body,
  setBody,
  kind,
  setKind,
  needs
}: {
  id: string
  label: string
  body: string
  setBody: (body: string) => void
  kind: LineKind
  setKind: (kind: LineKind) => void
  needs: Needs
}) {
  return (
    <>
      <div className="field" style={{ flex: 'none' }}>
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          value={body}
          maxLength={200}
          {...needs.mark(id)}
          onChange={e => setBody(e.target.value)}
        />
        {needs.say(id)}
      </div>
      <fieldset className="row gap-16" style={{ border: 0, margin: 0, padding: 0 }}>
        <legend className="visually-hidden">Line or veil</legend>
        {KINDS.map(one => (
          <label key={one.kind} className="row gap-8">
            <input
              type="radio"
              name={`${id}-kind`}
              checked={kind === one.kind}
              onChange={() => setKind(one.kind)}
            />
            <span>{one.kind === 'line' ? 'Line' : 'Veil'}</span>
          </label>
        ))}
      </fieldset>
    </>
  )
}
