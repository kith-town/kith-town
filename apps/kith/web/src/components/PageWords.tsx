import { useIsMutating } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { uploadMedia, useGameWords, useGameWordsEdit, type GameWords } from '../api.ts'
import { StillHere } from './StillHere.tsx'
import { SubmitButton } from './SubmitButton.tsx'
import { Markdown } from '../markdown.tsx'
import { useDraftKey, useKeptEdit } from '../kept-edit.ts'
import { SendButton } from './SendButton.tsx'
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

function WordsForm({ id, kept, words }: { id: string; kept: string; words: GameWords }) {
  const edit = useGameWordsEdit(id)
  // Saved from this form or from one left since: nothing is undone or saved over meanwhile.
  const busy = useIsMutating({ mutationKey: ['game-words', id] }) > 0
  const form = useKeptEdit<Draft>(kept, draftOf(words))
  const { draft, setDraft, base: saved0 } = form
  const [saved, setSaved] = useState(false)
  const changed = (Object.keys(draft) as (keyof Draft)[]).filter(k => draft[k] !== saved0[k])
  const set = (key: keyof Draft) => (value: string) => {
    setSaved(false)
    setDraft(d => ({ ...d, [key]: value }))
  }
  useEffect(() => {
    if (!saved) return
    const timer = setTimeout(() => setSaved(false), 6_000)
    return () => clearTimeout(timer)
  }, [saved])

  const save = (event: FormEvent) => {
    event.preventDefault()
    // Only what changed, so a field somebody else just saved isn't written back.
    const patch = Object.fromEntries(changed.map(k => [k, draft[k]])) as Partial<GameWords>
    form.sent(edit.mutateAsync(patch, { onSuccess: () => setSaved(true) }).then(draftOf))
  }

  return (
    <form className="panel" onSubmit={save}>
      <div className="panel-head label">
        <h2>What its page says</h2>
        <span role="status">{saved ? 'Saved.' : changed.length ? 'Not saved yet' : ''}</span>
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
            <label htmlFor="tw-system">The game it plays</label>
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
            <span className="label">As its page shows it</span>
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
          label="Its image"
          accept="image/*"
          value={draft.heroUrl}
          onChange={set('heroUrl')}
        />
        <MediaField
          id={id}
          field="logoUrl"
          label="Its crest, beside its name"
          accept="image/*"
          value={draft.logoUrl}
          onChange={set('logoUrl')}
        />
        <MediaField
          id={id}
          field="soundUrl"
          label="What its page plays: a file, or a SoundCloud or YouTube link"
          accept="audio/*"
          value={draft.soundUrl}
          onChange={set('soundUrl')}
        />
        {edit.error ? <Failed>{edit.error.message}</Failed> : null}
        <div className="row">
          <SubmitButton variant="primary" sending={busy} disabled={changed.length === 0}>
            Save
          </SubmitButton>
          {changed.length ? (
            <SendButton onClick={() => setDraft(saved0)} sending={busy}>
              Undo changes
            </SendButton>
          ) : null}
        </div>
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
        <Button disabled={!value} onClick={() => onChange('')}>
          Remove
        </Button>
      </div>
      {image ? <img className="media-preview" src={value} alt="" /> : null}
      {error ? <Failed>{error}</Failed> : null}
    </div>
  )
}
