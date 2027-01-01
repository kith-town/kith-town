import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { useCampaign } from '../campaign.ts'
import { Failed, Unloaded } from '../components/Notice.tsx'
import { SendButton } from '../components/SendButton.tsx'
import { HiddenEye, HiddenMark, WikiPicture } from '../components/WikiBits.tsx'
import { WikiEditor, useUnsaved } from '../components/WikiEditor.tsx'
import { WikiHistory } from '../components/WikiHistory.tsx'
import { shortDate } from '../format.ts'
import { Markdown } from '../markdown.tsx'
import { useOpening } from '../opening.ts'
import { usePageTitle } from '../title.ts'
import {
  byKind,
  kindOne,
  useWiki,
  useWikiEdits,
  useWikiPage,
  type WikiPage,
  type WikiRow
} from '../wiki.ts'

/** A campaign's Wiki tab: every page by its kind, one kind, what is hidden, or what a search finds. */
export function WikiTab() {
  const { slug, home } = useCampaign()
  const { kind, hidden, q = '', new: starting } = useSearch({ from: '/shell/campaigns/$slug/wiki' })
  const navigate = useNavigate({ from: '/campaigns/$slug/wiki' })
  const all = useWiki(slug)
  const found = useWiki(slug, q !== '', q)
  const wiki = q ? found.data : all.data
  if (!wiki || !all.data) return <Unloaded what="The wiki" query={q ? found : all} />
  if (starting !== undefined)
    return (
      <WikiEditor
        key={starting}
        slug={slug}
        title={starting}
        {...(kind ? { kind } : {})}
        mayRun={wiki.mayRun}
        onDone={page =>
          void (page
            ? navigate({ to: '/campaigns/$slug/wiki/$page', params: { slug, page }, search: {} })
            : navigate({ search: kind ? { kind } : {} }))
        }
      />
    )
  const shown = byKind(
    wiki.pages.filter(page => (!kind || page.kind === kind) && (!hidden || page.hidden))
  )
  return (
    <>
      <div className="wiki-top">
        <Search
          q={q}
          onSearch={words =>
            void navigate({
              search: { ...(words ? { q: words } : {}) },
              replace: true,
              resetScroll: false
            })
          }
        />
        <Link
          to="/campaigns/$slug/wiki"
          params={{ slug }}
          search={{ new: '', ...(kind ? { kind } : {}) }}
          className="btn primary"
        >
          New page
        </Link>
      </div>
      <Unloaded what="The wiki" query={q ? found : all} />
      {q || kind || hidden
        ? null
        : all.data.namesakes.map(one => (
            <p key={one.hidden} className="notice">
              Players have their own page called{' '}
              <Link to="/campaigns/$slug/wiki/$page" params={{ slug, page: one.shown }}>
                {one.title}
              </Link>
              , like{' '}
              <Link to="/campaigns/$slug/wiki/$page" params={{ slug, page: one.hidden }}>
                the one you hid
              </Link>
              . They weren’t told of yours.
            </p>
          ))}
      {shown.map(one => (
        <section key={one.id} className="panel">
          <div className="panel-head label">
            <h2>{one.many}</h2>
          </div>
          <div className="wiki-rows">
            {one.pages.map(page => (
              <Row key={page.slug} slug={slug} page={page} />
            ))}
          </div>
        </section>
      ))}
      {shown.length ? null : (
        <p className="muted">
          {q
            ? `Nothing in the wiki has “${q}” in it.`
            : `Nobody’s added a page${home && all.data.pages.length === 0 ? ` to ${home.listing.name}’s wiki` : ' here'} yet.`}
        </p>
      )}
    </>
  )
}

function Search({ q, onSearch }: { q: string; onSearch: (words: string) => void }) {
  const [words, setWords] = useState(q)
  const [last, setLast] = useState(q)
  // The address moved on by itself: a kind was pressed, or Back.
  if (q !== last) {
    setLast(q)
    if (q !== words.trim()) setWords(q)
  }
  useEffect(() => {
    const now = words.trim()
    if (now === q) return
    const timer = setTimeout(() => onSearch(now), 250)
    return () => clearTimeout(timer)
  }, [words, q, onSearch])
  return (
    <input
      type="search"
      aria-label="Search the wiki"
      placeholder="Search the wiki"
      maxLength={100}
      value={words}
      onChange={event => setWords(event.target.value)}
    />
  )
}

const playedBy = ({ player, noCharacter, characterAway }: WikiRow) =>
  characterAway
    ? `Couldn’t load their character from ${characterAway}`
    : noCharacter
      ? 'No character yet'
      : player
        ? `Played by ${player.name}`
        : ''

/** What a page says of itself in a list: its line, or who plays it. */
function Row({ slug, page }: { slug: string; page: WikiRow }) {
  const line = page.summary || playedBy(page)
  return (
    <Link to="/campaigns/$slug/wiki/$page" params={{ slug, page: page.slug }}>
      <WikiPicture page={page} />
      <span>
        <b>{page.title}</b>
        {line ? <small>{line}</small> : null}
      </span>
      {page.hidden ? <HiddenMark /> : null}
    </Link>
  )
}

/** One page of a campaign's wiki, read or written. */
export function WikiPageTab() {
  const { slug, page } = useParams({ from: '/shell/campaigns/$slug/wiki/$page' })
  return <OnePage key={`${slug}/${page}`} slug={slug} at={page} />
}

function OnePage({ slug, at }: { slug: string; at: string }) {
  const { home } = useCampaign()
  const { history } = useSearch({ from: '/shell/campaigns/$slug/wiki/$page' })
  const navigate = useNavigate()
  const query = useWikiPage(slug, at)
  const page = query.data
  usePageTitle(page && [page.title, home?.listing.name].filter(Boolean).join(', '))
  const [editing, setEditing] = useState(false)
  const { opener, opened } = useOpening(editing)
  const unsaved = useUnsaved(slug, page)
  const { hide } = useWikiEdits(slug)
  if (!page) return <Unloaded what="This page" query={query} />
  if (editing)
    return (
      <div ref={opened}>
        <WikiEditor
          slug={slug}
          page={page}
          mayRun={page.mayRun}
          onDone={saved => {
            setEditing(false)
            // A hidden page moves over for a player's of the same name.
            if (saved && saved !== at)
              void navigate({ to: '/campaigns/$slug/wiki/$page', params: { slug, page: saved } })
          }}
          onDeleted={() => void navigate({ to: '/campaigns/$slug/wiki', params: { slug } })}
        />
      </div>
    )
  return (
    <>
      <div className="row wiki-acts">
        {page.mayWrite ? (
          <Button ref={opener()} onClick={() => setEditing(true)}>
            {unsaved ? 'Continue your draft' : 'Edit'}
          </Button>
        ) : null}
        {page.sheetUrl ? (
          <a className="btn" href={page.sheetUrl} target="_blank" rel="noopener noreferrer">
            Open the sheet
          </a>
        ) : null}
        {page.mayRun && !page.played ? (
          <SendButton
            sending={hide.isPending}
            onClick={() => hide.mutate({ page: at, hidden: !page.hidden })}
          >
            {page.hidden ? 'Show to players' : 'Hide from players'}
          </SendButton>
        ) : null}
        {page.changedAt === null ? null : (
          <span className="muted small wiki-changed">
            {page.changedBy ? `${page.changedBy.name} changed this on ` : 'Changed on '}
            {shortDate(page.changedAt)} ·{' '}
            <Link
              to="/campaigns/$slug/wiki/$page"
              params={{ slug, page: at }}
              search={history ? {} : { history: true }}
              resetScroll={false}
            >
              {history ? 'Close the history' : 'History'}
            </Link>
          </span>
        )}
      </div>
      {hide.error ? <Failed>{hide.error.message}</Failed> : null}
      <Unloaded what="This page" query={query} />
      {history ? <WikiHistory slug={slug} page={page} /> : null}
      <Article page={page} />
      {page.gmNotes ? (
        <section className="panel wiki-gm">
          <h2 className="panel-head label wiki-hidden">
            <HiddenEye />
            GM notes
          </h2>
          <div className="panel-body">
            <Markdown source={page.gmNotes} />
          </div>
        </section>
      ) : null}
      <Mentions slug={slug} page={page} />
    </>
  )
}

function Article({ page }: { page: WikiPage }) {
  return (
    <article className="panel wiki-page">
      <div className="wiki-words">
        <h2>{page.title}</h2>
        {playedBy(page) ? <p className="muted small">{playedBy(page)}</p> : null}
        {page.hidden ? <HiddenMark /> : null}
        {page.summary ? <p className="wiki-lead">{page.summary}</p> : null}
        {page.body ? (
          <Markdown source={page.body} />
        ) : page.summary ? null : (
          <p className="muted">Nobody’s written about {page.title} yet.</p>
        )}
      </div>
      {page.pictureUrl ? <img src={page.pictureUrl} alt={page.title} /> : null}
    </article>
  )
}

function Mentions({ slug, page }: { slug: string; page: WikiPage }) {
  if (page.mentions.length === 0) return null
  return (
    <section className="panel">
      <h2 className="panel-head label">Mentioned in</h2>
      <ul className="wiki-mentions">
        {page.mentions.map(one =>
          one.in === 'recap' ? (
            <li key={`${one.sessionId}-${one.quote}`}>
              <Link to="/campaigns/$slug/sessions" params={{ slug }} hash={`past-${one.sessionId}`}>
                {one.title} recap
              </Link>
              <span className="muted">“{one.quote}”</span>
            </li>
          ) : (
            <li key={one.slug}>
              <Link to="/campaigns/$slug/wiki/$page" params={{ slug, page: one.slug }}>
                {one.title}
              </Link>
              {one.hidden ? <HiddenMark /> : <span className="muted">{kindOne(one.kind)}</span>}
            </li>
          )
        )}
      </ul>
    </section>
  )
}
