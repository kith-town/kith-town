import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { linksIn, wikiLinks } from '../../../src/wiki-words.ts'
import { finder, useWiki, type WikiRow } from '../wiki.ts'

interface Wiki {
  slug: string
  pages: WikiRow[]
  find: (title: string) => WikiRow | undefined
  /** Its GM, who may start a page a link leads nowhere to. */
  mayRun: boolean
}

const Context = createContext<Wiki | null>(null)

/** The wiki of the campaign this is part of, where the reader is in it. */
export const useWikiHere = (): Wiki | null => useContext(Context)

/** Where `[[links]]` lead, for what is inside. `asked` is false where nothing in it has one. */
export function WikiLinks({
  slug,
  asked,
  children
}: {
  slug: string
  asked: boolean
  children: ReactNode
}) {
  const wiki = useWiki(slug, asked).data
  const here = useMemo(
    () => wiki && { slug, pages: wiki.pages, find: finder(wiki.pages), mayRun: wiki.mayRun },
    [slug, wiki]
  )
  return <Context value={here ?? null}>{children}</Context>
}

/**
 * One `[[link]]`. A page that isn't there is plain words to a player, as one the GM hid is: neither
 * says that there is anything to find. The GM is offered to write it.
 */
export function WikiLink({ text }: { text: string }) {
  const wiki = useWikiHere()
  const link = linksIn(text)[0]
  if (!link) return text
  const { title, words } = link
  if (!wiki) return words
  const page = wiki.find(title)
  if (page)
    return (
      <Link to="/campaigns/$slug/wiki/$page" params={{ slug: wiki.slug, page: page.slug }}>
        {words}
      </Link>
    )
  if (!wiki.mayRun) return words
  return (
    <Link
      to="/campaigns/$slug/wiki"
      params={{ slug: wiki.slug }}
      search={{ new: title }}
      className="wiki-unwritten"
      title={`Write a page called ${title}`}
    >
      {words}
    </Link>
  )
}

/** Plain writing, a recap, with its links to the wiki. */
export function Linked({ text }: { text: string }) {
  const out: ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(wikiLinks())) {
    out.push(text.slice(last, match.index), <WikiLink key={match.index} text={match[0]} />)
    last = match.index + match[0].length
  }
  return [...out, text.slice(last)]
}
