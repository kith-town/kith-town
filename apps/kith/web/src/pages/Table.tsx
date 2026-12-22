import { useState, type FormEvent } from 'react'
import { Navigate, useParams } from '@tanstack/react-router'
import { useTableEdits, type Table as TableData, type Visibility } from '../api.ts'
import { ToPage } from '../components/To.tsx'
import { Button } from '@kithtown/ui/react/button'
import { SubmitButton } from '../components/SubmitButton.tsx'
import { throughHandOff } from '../../../src/hand-off-sites.ts'

export const VIS_LABEL: Record<Visibility, string> = {
  public: 'Anyone',
  members: 'The people on it',
  organisers: 'Only the circle’s GM'
}

/**
 * `/table/<kind>/<id>`, an old address kept for links already shared. A
 * campaign's page is its game's home base; game days are retired, so a day's
 * old link goes to the list of games.
 */
export function Table() {
  const { kind, id } = useParams({ from: '/shell/table/$kind/$id' })
  if (kind === 'campaign') return <Navigate to="/games/$slug" params={{ slug: id }} replace />
  return <Navigate to="/games" replace />
}

export function LinkRow({
  link,
  canEdit,
  removable = canEdit,
  kind,
  id
}: {
  link: TableData['links'][number]
  canEdit: boolean
  /** False for a link kept in the words table: it can't be removed on the site yet. */
  removable?: boolean
  kind: string
  id: string
}) {
  const edits = useTableEdits(kind, id)
  return (
    <div className="link-row">
      <span className="label" style={{ width: 64 }}>
        {link.kind}
      </span>
      <a
        href={throughHandOff(link.url)}
        target="_blank"
        rel="noopener noreferrer"
        style={{ flex: '1 1 120px' }}
      >
        {link.label}
      </a>
      {canEdit ? (
        <>
          <span className="pill">{VIS_LABEL[link.visibility]}</span>
          {removable ? (
            <Button size="sm" onClick={() => edits.removeLink.mutate(link.id)}>
              Remove
            </Button>
          ) : null}
        </>
      ) : null}
    </div>
  )
}

export function NewLink({ kind, id }: { kind: string; id: string }) {
  const edits = useTableEdits(kind, id)
  const [label, setLabel] = useState('')
  const [url, setUrl] = useState('')
  const [linkKind, setLinkKind] = useState('other')
  const [visibility, setVisibility] = useState<Visibility>('members')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    edits.addLink.mutate(
      { label, url, kind: linkKind, visibility },
      {
        onSuccess: () => {
          setLabel('')
          setUrl('')
        }
      }
    )
  }
  return (
    <form className="panel-body" onSubmit={submit} style={{ borderTop: '1px solid var(--border)' }}>
      <span className="label">Add a link</span>
      <div className="field">
        <label htmlFor="nl-label">Label</label>
        <input
          id="nl-label"
          required
          maxLength={80}
          value={label}
          onChange={e => setLabel(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="nl-url">URL (https)</label>
        <input id="nl-url" type="url" required value={url} onChange={e => setUrl(e.target.value)} />
      </div>
      <div className="row">
        <div className="field">
          <label htmlFor="nl-kind">Kind</label>
          <select id="nl-kind" value={linkKind} onChange={e => setLinkKind(e.target.value)}>
            <option value="vtt">VTT</option>
            <option value="sheet">Character sheet</option>
            <option value="rules">Rules</option>
            <option value="doc">Doc</option>
            <option value="discord">Discord</option>
            <option value="other">Other</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="nl-vis">Who sees it</label>
          <select
            id="nl-vis"
            value={visibility}
            onChange={e => setVisibility(e.target.value as Visibility)}
          >
            <option value="members">The people on it</option>
            <option value="public">Anyone</option>
            <option value="organisers">Only the circle’s GM</option>
          </select>
        </div>
      </div>
      {edits.addLink.error ? <p className="notice error">{edits.addLink.error.message}</p> : null}
      <SubmitButton variant="primary" disabled={edits.addLink.isPending}>
        Add the link
      </SubmitButton>
    </form>
  )
}

export function NewPage({ kind, id }: { kind: string; id: string }) {
  const [title, setTitle] = useState('')
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '')
  return (
    <div
      className="panel-body row"
      style={{ borderTop: '1px solid var(--border)', alignItems: 'flex-end' }}
    >
      <div className="field">
        <label htmlFor="np-title">New page title</label>
        <input
          id="np-title"
          value={title}
          onChange={e => setTitle(e.target.value)}
          placeholder="House rules"
        />
      </div>
      {slug ? (
        <ToPage kind={kind} id={id} slug={slug} title={title} className="btn primary">
          Write it
        </ToPage>
      ) : null}
    </div>
  )
}
