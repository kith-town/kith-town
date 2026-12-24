import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useParams, useSearch } from '@tanstack/react-router'
import {
  ApiError,
  useCampaignPlan,
  useMe,
  usePage,
  useTable,
  useTableEdits,
  type Visibility
} from '../api.ts'
import {
  type PageDraft,
  clearDraft,
  draftKey,
  keepDraft,
  readDraft,
  sameWriting
} from '../drafts.ts'
import { Markdown } from '../markdown.tsx'
import { ToTable } from '../components/To.tsx'
import { useGameApp } from '../pwa.ts'
import { usePageTitle } from '../title.ts'
import { shortDate } from '../format.ts'
import { Button } from '@kithtown/ui/react/button'
import { Confirm } from '@kithtown/ui/react/confirm'
import { SubmitButton } from '../components/SubmitButton.tsx'
import { useMissing } from '../missing.tsx'
import { Segmented } from '@kithtown/ui/react/segmented'
import { SendButton } from '../components/SendButton.tsx'
import { useOpening } from '../opening.ts'
import { SplitBlank, SplitPage } from '../components/SplitPage.tsx'
import { Failed, Unloaded } from '../components/Notice.tsx'

const MODES = [
  { value: 'write', label: 'Write' },
  { value: 'preview', label: 'Preview' }
] as const

/** A campaign's page, under its game's home base. */
export function GameKnowledgePage() {
  const { slug, page } = useParams({ from: '/shell/games/$slug/$page' })
  const search = useSearch({ from: '/shell/games/$slug/$page' })
  return (
    <KnowledgePage
      key={`${slug}/${page}`}
      kind="campaign"
      id={slug}
      slug={page}
      title={search.title}
    />
  )
}

/** A game day's page, under the day. */
export function TableKnowledgePage() {
  const { kind, id, slug } = useParams({ from: '/shell/table/$kind/$id/$slug' })
  const search = useSearch({ from: '/shell/table/$kind/$id/$slug' })
  // Game days are retired: a day's old page link goes to the list of games.
  if (kind !== 'campaign') return <Navigate to="/games" replace />
  return (
    <KnowledgePage key={`${id}/${slug}`} kind={kind} id={id} slug={slug} title={search.title} />
  )
}

/** One knowledge page: read it, or, for organisers, write it. */
function KnowledgePage({
  kind,
  id,
  slug,
  title
}: {
  kind: string
  id: string
  slug: string
  title: string | undefined
}) {
  const search = { title }
  const table = useTable(kind, id)
  const page = usePage(kind, id, slug)
  usePageTitle(page.data?.page.title)
  // A campaign's page is inside its game's app.
  useGameApp(kind === 'campaign' && table.data ? id : undefined)
  const canEdit = table.data?.canEdit === true
  // Only a 404 is a page that does not exist yet. Any other failure must never
  // open an empty editor over a page that is really there.
  const missing = page.error instanceof ApiError && page.error.status === 404
  // A page imported from EmDash is kept in the words table (docs/CMS.md) and
  // can't be edited here yet; a new page, and any written here, is Kith's own.
  const inCms = page.data ? page.data.page.source === 'cms' : false
  const [editing, setEditing] = useState(false)
  const { opener, opened } = useOpening(editing)
  const me = useMe().data
  const draft = draftKey(me?.signedIn ? me.user.id : '', kind, id, slug)
  // Writing left behind, or under way in another tab: offered, never opened unasked.
  const left = readDraft(draft)
  const unsaved = canEdit && !inCms && !!left && !!page.data && !sameWriting(left, page.data.page)

  useEffect(() => {
    if (missing && canEdit && !inCms) setEditing(true)
  }, [missing, canEdit, inCms])

  const back = (
    <ToTable kind={kind} id={id} className="halves-back">
      Back to {table.data?.listing.name ?? 'the campaign'}
    </ToTable>
  )

  // It said why it didn't load, and still does while it is asked again.
  const failed = page.isError || (!page.data && page.errorUpdateCount > 0 && !editing)
  if ((page.isPending && !failed) || table.isPending) return <SplitBlank beside />

  if (editing) {
    return (
      <SplitPage over={back} name={missing ? 'A new page' : 'Edit this page'}>
        <div ref={opened} className="stack halves-main">
          <PageEditor
            // Another account signed in from another tab starts afresh, on its own draft.
            key={draft}
            kind={kind}
            id={id}
            slug={slug}
            draft={draft}
            initial={{
              title: page.data?.page.title ?? search.title ?? '',
              body: page.data?.page.body ?? '',
              visibility: page.data?.page.visibility ?? 'members',
              updatedAt: page.data?.page.updatedAt ?? null
            }}
            done={() => setEditing(false)}
            isNew={missing}
          />
        </div>
      </SplitPage>
    )
  }

  const refused = page.error instanceof ApiError && page.error.status < 500
  if (failed || !page.data) {
    return (
      <SplitPage
        over={back}
        name={refused ? 'You can’t open this page' : 'Kith.town couldn’t load this page'}
      >
        <div className="stack halves-main">
          <Unloaded what="This page" query={page} />
        </div>
      </SplitPage>
    )
  }

  const data = page.data.page
  return (
    <SplitPage
      over={back}
      name={data.title}
      sideLabel="About this page"
      side={
        <p className="side-line">
          Updated {shortDate(data.updatedAt)}
          {data.updatedBy ? ` by ${data.updatedBy.name}` : ''}
        </p>
      }
      // A page that came from EmDash is edited in its campaign's Settings, once it lands.
      actions={
        canEdit && !inCms ? (
          <Button ref={opener()} onClick={() => setEditing(true)}>
            {unsaved ? 'Continue your draft' : 'Edit'}
          </Button>
        ) : null
      }
    >
      <div className="stack halves-main">
        <article className="panel">
          <div className="panel-body">
            <Markdown source={data.body} />
          </div>
        </article>
      </div>
    </SplitPage>
  )
}

function PageEditor({
  kind,
  id,
  slug,
  draft,
  initial,
  done,
  isNew
}: {
  kind: string
  id: string
  slug: string
  /** Where this browser keeps the unsaved page (`drafts.ts`). */
  draft: string
  initial: PageDraft
  done: () => void
  isNew: boolean
}) {
  const edits = useTableEdits(kind, id)
  const runsCircle = useCampaignPlan(id).data?.runsCircle ?? false
  const navigate = useNavigate()
  // The saved page as it was when this opened; `initial` is what a refetch has brought since.
  const [saved, setSaved] = useState(initial)
  const [left, setLeft] = useState(() => readDraft(draft))
  const from = left ?? saved
  const [title, setTitle] = useState(from.title)
  const [body, setBody] = useState(from.body)
  const [visibility, setVisibility] = useState<Visibility>(from.visibility)
  const [preview, setPreview] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const { updatedAt } = from
  // What this editor last kept: all it may clear, as another tab can keep its own.
  const own = useRef<PageDraft | undefined>(left)
  // A save still under way when its editor was left has landed: what was left is the saved page.
  if (left && sameWriting(left, initial)) {
    setLeft(undefined)
    setSaved(initial)
  }

  useEffect(() => {
    const now = { title, body, visibility, updatedAt }
    if (sameWriting(now, saved)) clearDraft(draft, own.current)
    else {
      keepDraft(draft, now)
      own.current = now
    }
  }, [draft, saved, title, body, visibility, updatedAt])

  const cancel = () => {
    clearDraft(draft, own.current)
    done()
  }
  // The draft goes when the answer comes, even to an editor already left: a promise tells it
  // then, where a callback handed to `mutate` is dropped. One written since is not what was saved.
  const save = () => {
    const page = { title, body, visibility }
    edits.putPage.mutateAsync({ slug, ...page }, { onSuccess: done }).then(
      () => clearDraft(draft, page),
      () => {} // Said below.
    )
  }
  const remove = () =>
    edits.removePage
      .mutateAsync(slug, {
        onSuccess: () =>
          void (kind === 'campaign'
            ? navigate({ to: '/games/$slug', params: { slug: id } })
            : navigate({ to: '/table/$kind/$id', params: { kind, id } }))
      })
      .then(
        () => clearDraft(draft, own.current),
        () => {} // Said below.
      )

  const needs = useMissing({ 'pe-title': !title.trim() && 'Give it a title.' })
  return (
    <form
      className="stack"
      onSubmit={event => {
        event.preventDefault()
        if (needs.ready()) save()
      }}
    >
      {left ? (
        <p className="notice" role="status">
          This is what you were writing before, not saved yet.
        </p>
      ) : null}
      {updatedAt === initial.updatedAt ? null : (
        <p className="notice" role="status">
          The page has changed since you started writing, and saving this replaces it.
        </p>
      )}
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div className="field" style={{ flex: '3 1 320px' }}>
          <label htmlFor="pe-title">Title</label>
          <input
            id="pe-title"
            {...needs.mark('pe-title')}
            maxLength={120}
            value={title}
            readOnly={edits.putPage.isPending}
            onChange={e => setTitle(e.target.value)}
          />
          {needs.say('pe-title')}
        </div>
        <div className="field">
          <label htmlFor="pe-vis">Who can read the page</label>
          <select
            id="pe-vis"
            value={visibility}
            disabled={edits.putPage.isPending}
            onChange={e => setVisibility(e.target.value as Visibility)}
          >
            <option value="members">Only the party</option>
            <option value="public">Anyone</option>
            {/* Only for whoever could read it back: a campaign's GM may not run its circle. */}
            {runsCircle || visibility === 'organisers' ? (
              <option value="organisers">Only whoever runs the circle</option>
            ) : null}
          </select>
        </div>
      </div>
      <Segmented
        label="Write or preview"
        options={MODES}
        value={preview ? 'preview' : 'write'}
        onChange={event =>
          setPreview((event.currentTarget as HTMLElement & { value: string }).value === 'preview')
        }
      />
      {preview ? (
        <div className="panel">
          <div className="panel-body">
            <Markdown source={body} />
          </div>
        </div>
      ) : (
        <div className="field">
          <label htmlFor="pe-body">
            Markdown: # headings, - lists, **bold**, *italic*, [links](https://…)
          </label>
          <textarea
            id="pe-body"
            style={{ minHeight: 360, fontFamily: 'var(--font-mono)' }}
            value={body}
            readOnly={edits.putPage.isPending}
            onChange={e => setBody(e.target.value)}
          />
        </div>
      )}
      {edits.putPage.error ? <Failed>{edits.putPage.error.message}</Failed> : null}
      {edits.removePage.error ? (
        <Failed>The page wasn’t deleted. {edits.removePage.error.message}</Failed>
      ) : null}
      <div className="row">
        <SubmitButton variant="primary" sending={edits.putPage.isPending}>
          Save the page
        </SubmitButton>
        {isNew ? null : (
          <>
            <Button onClick={cancel}>Cancel</Button>
            <SendButton
              variant="danger"
              style={{ marginLeft: 'auto' }}
              sending={edits.removePage.isPending}
              onClick={() => setDeleting(true)}
            >
              Delete the page
            </SendButton>
          </>
        )}
      </div>
      <Confirm
        open={deleting}
        heading={`Delete ${saved.title}?`}
        message="The page and everything written on it go for good."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        danger
        onStConfirm={() => {
          setDeleting(false)
          remove()
        }}
        onStCancel={() => setDeleting(false)}
      />
    </form>
  )
}
