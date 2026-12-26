import type { WikiRow } from '../wiki.ts'

/** What each kind is drawn as where a page has no picture. One of the campaign's own is a page. */
const SHAPES: Record<string, string> = {
  character: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M4 21c0-5 3-8 8-8s8 3 8 8',
  // A mask, as somebody the GM plays.
  npc: 'M4 5c5 2 11 2 16 0v7c0 5-4 8-8 9-4-1-8-4-8-9zM7.500 11h3M13.500 11h3M9 16c2 1.500 4 1.500 6 0',
  place:
    'M12 21s7-6.5 7-12a7 7 0 0 0-14 0c0 5.5 7 12 7 12zM12 6.500a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5',
  item: 'm12 3 8 5v8l-8 5-8-5V8zM4 8l8 5 8-5M12 13v8',
  lore: 'M4 5c3-1 6-1 8 1 2-2 5-2 8-1v14c-3-1-6-1-8 1-2-2-5-2-8-1zM12 6v14'
}
const PAGE = 'M6 3h9l4 4v14H6zM9 11h7M9 15h7'
const EYE =
  'M3 3l18 18M10.5 6.200A10 10 0 0 1 12 6c6 0 9 6 9 6a15 15 0 0 1-3 3.700M6.5 7.700A15 15 0 0 0 3 12s3 6 9 6a9 9 0 0 0 4-.9'

const Drawn = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={d} />
  </svg>
)

/** A page's picture, small, or its kind's. */
export function WikiPicture({ page }: { page: Pick<WikiRow, 'pictureUrl' | 'kind'> }) {
  return (
    <span className="wiki-pic">
      {page.pictureUrl ? (
        <img src={page.pictureUrl} alt="" loading="lazy" />
      ) : (
        <Drawn d={SHAPES[page.kind] ?? PAGE} />
      )}
    </span>
  )
}

/** For the GM: players see nothing of it. */
export const HiddenMark = () => (
  <span className="wiki-hidden">
    <Drawn d={EYE} />
    Hidden
  </span>
)

export const HiddenEye = () => <Drawn d={EYE} />
