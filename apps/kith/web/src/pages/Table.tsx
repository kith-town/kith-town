import { useState, type FormEvent } from 'react'
import { Navigate, useParams } from '@tanstack/react-router'
import { useTableEdits, type Table as TableData, type Visibility } from '../api.ts'
import { hashOf } from '../drafts.ts'
import { ToPage } from '../components/To.tsx'
import { Button } from '@kithtown/ui/react/button'
import { Removable } from '../components/Removable.tsx'
import { SubmitButton } from '../components/SubmitButton.tsx'
import { useMissing } from '../missing.tsx'
import { throughHandOff } from '../../../src/hand-off-sites.ts'
import { Failed } from '../components/Notice.tsx'

export const VIS_LABEL: Record<Visibility, string> = {
  public: 'Anyone',
  members: 'Only the party',
  organisers: 'Only whoever runs the circle'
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

/** What a link can be, in words. */
const LINK_KIND: Record<string, string> = {
  vtt: 'Virtual tabletop',
  sheet: 'Character sheet',
  rules: 'Rules',
  doc: 'Document',
  discord: 'Discord',
  other: 'Other'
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
  const words = (
    <>
      <span className="label" style={{ width: 120 }}>
        {LINK_KIND[link.kind] ?? link.kind}
      </span>
      <a
        href={throughHandOff(link.url)}
        target="_blank"
        rel="noopener noreferrer"
        style={{ flex: '1 1 120px' }}
      >
        {link.label}
      </a>
      {canEdit ? <span className="pill">{VIS_LABEL[link.visibility]}</span> : null}
    </>
  )
  return (
    <div className="link-row">
      {canEdit && removable ? (
        <Removable name={link.label} remove={() => edits.removeLink.mutateAsync(link.id)}>
          {words}
        </Removable>
      ) : (
        words
      )}
      {edits.removeLink.error ? <Failed>{edits.removeLink.error.message}</Failed> : null}
    </div>
  )
}

export function NewLink({
  kind,
  id,
  runsCircle
}: {
  kind: string
  id: string
  runsCircle: boolean
}) {
  const [open, setOpen] = useState(false)
  const edits = useTableEdits(kind, id)
  const [label, setLabel] = useState('')
  const [url, setUrl] = useState('')
  const [linkKind, setLinkKind] = useState('other')
  const [visibility, setVisibility] = useState<Visibility>('members')
  const needs = useMissing({
    'nl-label': !label.trim() && 'Give it a label.',
    'nl-url': !url.trim() && 'Paste its address.'
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!needs.ready()) return
    edits.addLink.mutate(
      { label, url, kind: linkKind, visibility },
      {
        onSuccess: () => {
          setLabel('')
          setUrl('')
          setOpen(false)
        }
      }
    )
  }
  if (!open)
    return (
      <div className="panel-body row add-row">
        <Button
          onClick={() => {
            needs.reset()
            setOpen(true)
          }}
        >
          Add a link
        </Button>
      </div>
    )
  return (
    <form className="panel-body" onSubmit={submit} style={{ borderTop: '1px solid var(--border)' }}>
      <span className="label">Add a link</span>
      <div className="field">
        <label htmlFor="nl-label">Label</label>
        <input
          id="nl-label"
          {...needs.mark('nl-label')}
          maxLength={80}
          value={label}
          onChange={e => setLabel(e.target.value)}
        />
        {needs.say('nl-label')}
      </div>
      <div className="field">
        <label htmlFor="nl-url">URL (https)</label>
        <input
          id="nl-url"
          type="url"
          value={url}
          {...needs.mark('nl-url')}
          onChange={e => setUrl(e.target.value)}
        />
        {needs.say('nl-url')}
      </div>
      <div className="row">
        <div className="field">
          <label htmlFor="nl-kind">Kind</label>
          <select id="nl-kind" value={linkKind} onChange={e => setLinkKind(e.target.value)}>
            {Object.entries(LINK_KIND).map(([value, words]) => (
              <option key={value} value={value}>
                {words}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="nl-vis">Who can see the link</label>
          <select
            id="nl-vis"
            value={visibility}
            onChange={e => setVisibility(e.target.value as Visibility)}
          >
            <option value="members">{VIS_LABEL.members}</option>
            <option value="public">{VIS_LABEL.public}</option>
            {/* Only for whoever could read it back: a campaign's GM may not run its circle. */}
            {runsCircle ? <option value="organisers">{VIS_LABEL.organisers}</option> : null}
          </select>
        </div>
      </div>
      {edits.addLink.error ? <Failed>{edits.addLink.error.message}</Failed> : null}
      <div className="row">
        <SubmitButton variant="primary" sending={edits.addLink.isPending}>
          Add the link
        </SubmitButton>
        <Button type="button" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

/** A campaign's tabs have these addresses (the server's TAB_NAMES). */
const TABS: ReadonlySet<string> = new Set([
  'overview',
  'party',
  'sessions',
  'safety',
  'surveys',
  'settings'
])

/**
 * A page's address, from its title. Letters it can't hold leave a mark of the whole title
 * instead, so two titles never share one and the same title finds the same draft again.
 */
export function addressOf(title: string): string {
  const plain = title.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  if (!plain) return ''
  const words = (most: number) =>
    plain
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, most)
      .replace(/^-+|-+$/g, '')
  if (TABS.has(words(60))) return `${words(60)}-page`
  if (words(60) && !/[^a-z\P{L}]/u.test(plain)) return words(60)
  return `${words(48) || 'page'}-${(hashOf(title.trim().toLowerCase().normalize('NFC')) >>> 0).toString(36)}`
}

export function NewPage({ kind, id }: { kind: string; id: string }) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const slug = addressOf(title)
  if (!open)
    return (
      <div className="panel-body row add-row">
        <Button onClick={() => setOpen(true)}>Write a page</Button>
      </div>
    )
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
          Start writing
        </ToPage>
      ) : null}
    </div>
  )
}
