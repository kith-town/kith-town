import { useIsMutating } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { uploadMedia, useGameWords, useGameWordsEdit, type GameWords } from '../api.ts'
import { StillHere } from './StillHere.tsx'
import { SaveRow } from './SaveRow.tsx'
import { useJustNow } from '../said.ts'
import { Markdown } from '../markdown.tsx'
import { useDraftKey, useKeptEdit } from '../kept-edit.ts'
import { Failed, Unloaded } from './Notice.tsx'

/** What a campaign's own page says, for whoever runs it to change. These are the campaign's words, never the site's. */
export function PageWords({ id }: { id: string }) {
  const words = useGameWords(id)
  const kept = useDraftKey('words', id)
  return (
    <>
      <Unloaded what="This campaign’s page" query={words} />
      {/* Keyed by the campaign, so moving to another one starts its form afresh. */}
      {words.data ? <WordsForm key={kept} id={id} kept={kept} words={words.data} /> : null}
    </>
  )
}

type Draft = Record<keyof GameWords, string>
const draftOf = (w: GameWords): Draft => ({
  tagline: w.tagline ?? '',
  system: w.system ?? '',
  pitch: w.pitch ?? '',
  heroUrl: w.heroUrl ?? '',
  logoUrl: w.logoUrl ?? '',
  soundUrl: w.soundUrl ?? ''
})

const LABELS: Record<keyof GameWords, string> = {
  tagline: 'Tagline',
  system: 'Game system, in your words',
  pitch: 'The pitch',
  heroUrl: 'Cover image',
  logoUrl: 'Logo',
  soundUrl: 'Theme music'
}

function WordsForm({ id, kept, words }: { id: string; kept: string; words: GameWords }) {
  const edit = useGameWordsEdit(id)
  // Saved from this form or from one left since: nothing is undone or saved over meanwhile.
  const busy = useIsMutating({ mutationKey: ['game-words', id] }) > 0
  const form = useKeptEdit<Draft>(kept, draftOf(words))
  const { draft, setDraft, base: saved0 } = form
  const [saved, setSaved] = useJustNow()
  const changed = (Object.keys(draft) as (keyof Draft)[]).filter(k => draft[k] !== saved0[k])
  const set = (key: keyof Draft) => (value: string) => {
    setSaved(false)
    setDraft(d => ({ ...d, [key]: value }))
  }
  const save = (event: FormEvent) => {
    event.preventDefault()
    // Only what changed, so a field somebody else just saved isn't written back.
    const patch = Object.fromEntries(changed.map(k => [k, draft[k]])) as Partial<GameWords>
    form.sent(edit.mutateAsync(patch, { onSuccess: () => setSaved(true) }).then(draftOf))
  }

  return (
    <form className="panel" onSubmit={save}>
      <div className="panel-head label">
        <h2>Public page</h2>
      </div>
      <div className="panel-body stack" style={{ gap: 16 }}>
        <StillHere left={form.left} busy={busy} />
        <div className="row">
          <div className="field">
            <label htmlFor="tw-tagline">Tagline</label>
            <input
              id="tw-tagline"
              value={draft.tagline}
              maxLength={140}
              onChange={e => set('tagline')(e.target.value)}
            />
          </div>
          <div className="field" style={{ flex: '0 1 220px' }}>
            <label htmlFor="tw-system">Game system, in your words</label>
            <input
              id="tw-system"
              value={draft.system}
              maxLength={80}
              onChange={e => set('system')(e.target.value)}
            />
          </div>
        </div>
        <div className="pitch-row">
          <div className="field">
            <label htmlFor="tw-pitch">The pitch (Markdown)</label>
            <textarea
              id="tw-pitch"
              value={draft.pitch}
              maxLength={8000}
              rows={10}
              onChange={e => set('pitch')(e.target.value)}
            />
          </div>
          <div className="field pitch-shown">
            <span className="label">Preview</span>
            <div className="pitch-preview">
              {draft.pitch.trim() ? (
                <Markdown source={draft.pitch} />
              ) : (
                <p className="muted">Your pitch shows here.</p>
              )}
            </div>
          </div>
        </div>
        <MediaField
          id={id}
          field="heroUrl"
          label="Cover image"
          accept="image/*"
          value={draft.heroUrl}
          onChange={set('heroUrl')}
        />
        <MediaField
          id={id}
          field="logoUrl"
          label="Logo, beside the name"
          accept="image/*"
          value={draft.logoUrl}
          onChange={set('logoUrl')}
        />
        <MediaField
          id={id}
          field="soundUrl"
          label="Theme music: a file, or a SoundCloud or YouTube link"
          accept="audio/*"
          value={draft.soundUrl}
          onChange={set('soundUrl')}
        />
        <SaveRow
          changed={changed.map(key => LABELS[key])}
          saving={busy}
          saved={saved}
          failed={edit.error?.message}
          onDiscard={() => {
            setDraft(saved0)
            edit.reset()
          }}
        />
      </div>
    </form>
  )
}

/** A file kept on Kith, or a link: type one, or upload a file and its address fills in. */
function MediaField({
  id,
  field,
  label,
  accept,
  value,
  onChange
}: {
  id: string
  field: string
  label: string
  accept: string
  value: string
  onChange: (value: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const image = accept.startsWith('image/') && value.trim()
  return (
    <div className="field">
      <label htmlFor={`tw-${field}`}>{label}</label>
      <div className="row" style={{ alignItems: 'center' }}>
        <input
          id={`tw-${field}`}
          value={value}
          placeholder="https://… or upload a file"
          style={{ flex: '1 1 260px' }}
          onChange={e => onChange(e.target.value)}
        />
        <label className="btn" aria-busy={busy}>
          {busy ? 'Uploading…' : 'Upload'}
          <input
            type="file"
            accept={accept}
            className="visually-hidden"
            disabled={busy}
            onChange={async e => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              setBusy(true)
              setError(null)
              try {
                onChange(await uploadMedia(id, file))
              } catch (err) {
                setError(err instanceof Error ? err.message : 'That upload didn’t work.')
              } finally {
                setBusy(false)
              }
            }}
          />
        </label>
        {value ? (
          <Button
            onClick={() => {
              onChange('')
              // The button goes with it.
              document.getElementById(`tw-${field}`)?.focus()
            }}
          >
            Remove
          </Button>
        ) : null}
      </div>
      {image ? <img className="media-preview" src={value} alt="" /> : null}
      {error ? <Failed>{error}</Failed> : null}
    </div>
  )
}
