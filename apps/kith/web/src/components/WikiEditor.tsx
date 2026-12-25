import { useEffect, useRef, useState } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { Confirm } from '@kithtown/ui/react/confirm'
import { Segmented } from '@kithtown/ui/react/segmented'
import { KINDS, WIKI_LIMITS, WIKI_PICTURE_TYPES, kindNamed } from '../../../src/wiki-words.ts'
import { useMe } from '../api.ts'
import { clearText, draftKey, keepText, readText } from '../drafts.ts'
import { Markdown } from '../markdown.tsx'
import { useMissing } from '../missing.tsx'
import { keepPicture, useWikiEdits, type From, type WikiPage, type WikiWriting } from '../wiki.ts'
import { LinkingText } from './LinkingText.tsx'
import { Failed } from './Notice.tsx'
import { SendButton } from './SendButton.tsx'
import { SubmitButton } from './SubmitButton.tsx'
import { HiddenEye } from './WikiBits.tsx'
import { useWikiHere } from './WikiLink.tsx'

const WHO = [
  { value: 'all', label: 'Everybody in the campaign' },
  { value: 'gm', label: 'Only the GM' }
] as const
/** In the list of kinds, one that isn't there yet. */
const ANOTHER = '+'

/** What is being written, and the save it began from. */
interface Draft {
  words: WikiWriting
  base: From | null
}

const wordsOf = (page: WikiPage): WikiWriting => ({
  title: page.title,
  kind: page.kind,
  summary: page.summary,
  body: page.body,
  pictureUrl: page.pictureUrl,
  gmNotes: page.gmNotes ?? '',
  hidden: page.hidden
})
/** Whether two say the same: Kith.town trims what it saves. */
const same = (a: WikiWriting, b: WikiWriting) =>
  (Object.keys(b) as (keyof WikiWriting)[]).every(
    key => String(a[key]).trim() === String(b[key]).trim()
  )

/** Where this browser keeps a page not saved yet. */
function useWikiDraft(slug: string, ...which: string[]): string {
  const me = useMe().data
  return draftKey(me?.signedIn ? me.user.id : '', 'wiki', slug, ...which)
}

function readDraft(key: string): Draft | undefined {
  try {
    return JSON.parse(readText(key) ?? '') as Draft
  } catch {
    return undefined
  }
}

/** Whether this browser has a change to the page that isn't saved yet. */
export function useUnsaved(slug: string, page: WikiPage | undefined): boolean {
  const left = readDraft(useWikiDraft(slug, page?.id ?? ''))
  return left !== undefined && page !== undefined && !same(left.words, wordsOf(page))
}

interface Editing {
  slug: string
  /** The page to change, as it is now; none for a new one. */
  page?: WikiPage
  /** What a new one starts as. */
  title?: string
  kind?: string
  mayRun: boolean
  /** Saved at this address, or put away. */
  onDone: (saved?: string) => void
  onDeleted?: () => void
}

/** A page of the wiki being written: a new one, or a change to `page`. */
export function WikiEditor(editing: Editing) {
  const { slug, title } = editing
  // The address of one the GM hid goes to a player's new page of that name: this stays on its own.
  const [first] = useState(editing.page)
  const page = first?.id === editing.page?.id ? editing.page : first
  // One asked for by its name is kept apart from any other new one. No id is a `+`.
  const draft = useWikiDraft(slug, ...(page ? [page.id] : title ? ['+', title] : []))
  // Somebody else signed in from another tab starts from their own.
  return <Form key={draft} {...editing} {...(page ? { page } : {})} draft={draft} />
}

/**
 * Left unsaved, it is there on coming back. Where somebody else saves meanwhile, their words are
 * shown before these can go over them.
 */
function Form({
  slug,
  page,
  title = '',
  kind = 'npc',
  mayRun,
  onDone,
  onDeleted,
  draft
}: Editing & { draft: string }) {
  // The page these words would change, and the save they began from.
  const [saved, setSaved] = useState<WikiWriting>(() =>
    page
      ? wordsOf(page)
      : { title, kind, summary: '', body: '', pictureUrl: null, gmNotes: '', hidden: false }
  )
  const [left, setLeft] = useState(() => readDraft(draft))
  const [words, setWords] = useState(left?.words ?? saved)
  const [base, setBase] = useState<From | null>(left ? left.base : (page ?? null))
  const [theirs, setTheirs] = useState<WikiPage>()
  // The refusal their words stand in for.
  const [answered, setAnswered] = useState<Error | null>(null)
  const [picking, setPicking] = useState(false)
  const [pictureNo, setPictureNo] = useState<string>()
  const [deleting, setDeleting] = useState(false)
  // Left before its kind was named, it still asks for one.
  const [another, setAnother] = useState(() => !words.kind.trim())
  const file = useRef<HTMLInputElement>(null)
  const { add, save, remove } = useWikiEdits(slug)
  const pages = useWikiHere()?.pages ?? []
  const own = [...new Set([...pages.map(one => one.kind), words.kind])].filter(
    one => one && !kindNamed(one)
  )
  const sending = add.isPending || save.isPending || remove.isPending
  const set = (some: Partial<WikiWriting>) => setWords(now => ({ ...now, ...some }))

  // Saved since these words were begun, seen as the page is read again.
  const moved =
    page && base && (page.version !== base.version || page.notesVersion !== base.notesVersion)
  if (moved && !sending) {
    const now = wordsOf(page)
    setBase(page)
    setSaved(now)
    if (same(words, saved)) setWords(now)
    // A save of these very words, still under way when their editor was left, has landed.
    else if (left && same(left.words, now)) setLeft(undefined)
    else {
      // These words were written from what was given then.
      setBase({ ...page, body: base.body })
      setTheirs(page)
      setAnswered(save.error)
    }
  }

  // What this editor last kept: all it may clear, as another tab can keep its own.
  const kept = useRef<string>(left && readText(draft))
  const forget = (text: string | undefined) => {
    if (text !== undefined && readText(draft) === text) clearText(draft)
  }
  useEffect(() => {
    if (same(words, saved)) {
      if (kept.current !== undefined && readText(draft) === kept.current) clearText(draft)
      return
    }
    kept.current = JSON.stringify({
      words,
      base: base && {
        id: base.id,
        version: base.version,
        notesVersion: base.notesVersion,
        body: base.body
      }
    })
    keepText(draft, kept.current)
  }, [draft, words, saved, base])
  const here = useRef(false)
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
    }
  }, [])

  const needs = useMissing({
    'wiki-title': !words.title.trim() && 'Give it a title.',
    'wiki-kind-new': another && !words.kind.trim() && 'Name the kind.'
  })
  // The answer can come to an editor already left: the words go then too, and nobody is moved.
  const send = async () => {
    const { gmNotes: _notes, hidden: _hidden, ...said } = words
    const all = mayRun ? words : said
    const sent = kept.current
    try {
      const to = await (page && base
        ? save.mutateAsync({ page: page.slug, base, ...all })
        : add.mutateAsync(all))
      forget(sent)
      if (here.current) onDone(to.slug)
    } catch {
      // Said below, or by the page as it is now.
    }
  }
  const drop = async (which: { page: string; base: From }) => {
    const sent = kept.current
    try {
      await remove.mutateAsync(which)
      forget(sent)
      if (here.current) onDeleted?.()
    } catch {
      // Said below.
    }
  }
  const pick = async (picture: File | undefined) => {
    if (!picture) return
    setPicking(true)
    setPictureNo(undefined)
    try {
      set({ pictureUrl: await keepPicture(slug, picture) })
    } catch (error) {
      setPictureNo(error instanceof Error ? error.message : 'That picture didn’t save.')
    }
    setPicking(false)
  }

  const refused = page ? save.error : add.error
  const played = page?.played === true
  return (
    <form
      className="panel"
      aria-label={page ? `Edit ${page.title}` : 'New page'}
      onSubmit={event => {
        event.preventDefault()
        if (needs.ready()) void send()
      }}
    >
      <div className="panel-body gap-16">
        {left && !theirs && !same(words, saved) ? (
          <p className="notice" role="status">
            This is what you were writing before, not saved yet.
          </p>
        ) : null}
        {theirs ? (
          <div className="notice stack gap-8" role="alert">
            <p>
              <strong>
                {theirs.changedBy?.name ?? 'Somebody'} saved this page while you were writing.
              </strong>{' '}
              Saving yours now replaces what is here:
            </p>
            <div className="wiki-theirs">
              {theirs.summary ? <p className="muted">{theirs.summary}</p> : null}
              <Markdown source={theirs.body} />
              {theirs.gmNotes ? (
                <>
                  <p>
                    <strong>GM notes</strong>
                  </p>
                  <Markdown source={theirs.gmNotes} />
                </>
              ) : null}
            </div>
          </div>
        ) : null}
        {played ? null : (
          <div className="row">
            <div className="field wiki-title-field">
              <label htmlFor="wiki-title">Title</label>
              <input
                id="wiki-title"
                {...needs.mark('wiki-title')}
                maxLength={WIKI_LIMITS.title}
                value={words.title}
                readOnly={sending}
                onChange={event => set({ title: event.target.value })}
              />
              {needs.say('wiki-title')}
            </div>
            {page?.player ? null : (
              <div className="field">
                <label htmlFor="wiki-kind">Kind</label>
                <select
                  id="wiki-kind"
                  value={another ? ANOTHER : words.kind}
                  disabled={sending}
                  onChange={event => {
                    const kind = event.target.value
                    setAnother(kind === ANOTHER)
                    set({ kind: kind === ANOTHER ? '' : kind })
                  }}
                >
                  {KINDS.map(one => (
                    <option key={one.id} value={one.id}>
                      {one.one}
                    </option>
                  ))}
                  {own
                    .filter(one => !another || one !== words.kind)
                    .map(one => (
                      <option key={one} value={one}>
                        {one}
                      </option>
                    ))}
                  {mayRun ? <option value={ANOTHER}>Another kind…</option> : null}
                </select>
              </div>
            )}
          </div>
        )}
        {another ? (
          <div className="field">
            <label htmlFor="wiki-kind-new">What this kind is called</label>
            <input
              id="wiki-kind-new"
              {...needs.mark('wiki-kind-new')}
              maxLength={WIKI_LIMITS.kind}
              placeholder="Factions"
              value={words.kind}
              readOnly={sending}
              onChange={event => set({ kind: event.target.value })}
            />
            {needs.say('wiki-kind-new')}
          </div>
        ) : null}
        <div className="field">
          <label htmlFor="wiki-summary">In one line</label>
          <input
            id="wiki-summary"
            maxLength={WIKI_LIMITS.summary}
            value={words.summary}
            readOnly={sending}
            onChange={event => set({ summary: event.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="wiki-body">What everybody knows</label>
          <LinkingText
            id="wiki-body"
            className="wiki-body"
            aria-describedby="wiki-marks"
            maxLength={WIKI_LIMITS.body}
            value={words.body}
            self={page?.slug}
            secret={words.hidden}
            readOnly={sending}
            onText={body => set({ body })}
          />
          <p id="wiki-marks" className="muted small">
            [[ links a page. **bold**, *italic*, # heading, - list.
          </p>
        </div>
        {mayRun ? (
          <div className="field wiki-gm">
            <label htmlFor="wiki-notes" className="wiki-hidden">
              <HiddenEye />
              GM notes
            </label>
            <LinkingText
              id="wiki-notes"
              maxLength={WIKI_LIMITS.gmNotes}
              value={words.gmNotes}
              self={page?.slug}
              secret
              readOnly={sending}
              onText={gmNotes => set({ gmNotes })}
            />
          </div>
        ) : null}
        <div className="row wiki-last">
          {mayRun && !played ? (
            <Segmented
              label="Who can see it"
              options={WHO}
              value={words.hidden ? 'gm' : 'all'}
              onChange={event =>
                set({
                  hidden: (event.currentTarget as HTMLElement & { value: string }).value === 'gm'
                })
              }
            />
          ) : null}
          <div className="row wiki-picture-field">
            {words.pictureUrl ? <img src={words.pictureUrl} alt="" /> : null}
            <Button busy={picking} onClick={() => file.current?.click()}>
              {words.pictureUrl ? 'Change picture' : 'Add a picture'}
            </Button>
            {words.pictureUrl ? (
              <Button onClick={() => set({ pictureUrl: null })}>Remove picture</Button>
            ) : null}
            <input
              ref={file}
              type="file"
              hidden
              aria-label="Picture"
              accept={WIKI_PICTURE_TYPES.join()}
              onChange={event => {
                void pick(event.target.files?.[0])
                event.target.value = ''
              }}
            />
          </div>
        </div>
        {pictureNo ? <Failed>{pictureNo}</Failed> : null}
        {refused && refused !== answered ? <Failed>{refused.message}</Failed> : null}
        {remove.error ? <Failed>The page wasn’t deleted. {remove.error.message}</Failed> : null}
        <div className="row">
          <SubmitButton
            variant="primary"
            sending={add.isPending || save.isPending}
            disabled={picking}
          >
            {theirs ? 'Save mine instead' : 'Save'}
          </SubmitButton>
          <Button
            onClick={() => {
              forget(kept.current)
              onDone()
            }}
          >
            Cancel
          </Button>
          {page && mayRun && !played ? (
            <SendButton
              variant="danger"
              className="wiki-delete"
              sending={remove.isPending}
              onClick={() => setDeleting(true)}
            >
              Delete the page
            </SendButton>
          ) : null}
        </div>
      </div>
      {page ? (
        <Confirm
          open={deleting}
          heading={`Delete ${page.title}?`}
          message="The page and its history go for good."
          confirmLabel="Delete"
          cancelLabel="Cancel"
          danger
          onStConfirm={() => {
            setDeleting(false)
            void drop({ page: page.slug, base: base ?? page })
          }}
          onStCancel={() => setDeleting(false)}
        />
      ) : null}
    </form>
  )
}
