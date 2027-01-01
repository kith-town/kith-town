import { Link, useParams, useSearch } from '@tanstack/react-router'
import { byKind, useWiki } from '../wiki.ts'
import { Counted, SideNav } from './SideNav.tsx'

/** Beside the wiki: its kinds of page, with how many of each. On a phone, one row over the page. */
export function WikiSide({ slug }: { slug: string }) {
  const wiki = useWiki(slug).data
  const { page = '' } = useParams({ strict: false })
  const { kind, hidden } = useSearch({ strict: false }) as { kind?: string; hidden?: true }
  if (!wiki) return <div className="side-room" />
  const open = wiki.pages.find(one => one.slug === page)
  const on = page ? open?.kind : hidden ? 'hidden' : (kind ?? 'all')
  const secret = wiki.pages.filter(one => one.hidden).length
  const to = (which: string, search: { kind?: string; hidden?: true }) => ({
    to: '/campaigns/$slug/wiki' as const,
    params: { slug },
    search,
    resetScroll: false,
    // Which one is open is said here: an address with words to find is still All pages.
    activeOptions: { exact: true, includeSearch: true },
    ...(on === which ? { 'aria-current': 'page' as const } : {})
  })
  return (
    <SideNav label="Wiki">
      <Link {...to('all', {})}>
        <Counted count={wiki.pages.length}>All pages</Counted>
      </Link>
      {byKind(wiki.pages).map(one => (
        <Link key={one.id} {...to(one.id, { kind: one.id })}>
          <Counted count={one.pages.length}>{one.many}</Counted>
        </Link>
      ))}
      {secret ? (
        <>
          <hr />
          <Link {...to('hidden', { hidden: true })}>
            <Counted count={secret}>Hidden from players</Counted>
          </Link>
        </>
      ) : null}
    </SideNav>
  )
}
