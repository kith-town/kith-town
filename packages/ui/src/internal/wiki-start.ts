// A page of <st-wiki> (../kith/wiki.ts) begun from something the site has.
import { WIKI_LIMITS } from '@kithtown/core/kith'
import type { WikiView } from '@kithtown/core/kith'
import { keepDraft, readDraft } from './drafts'
import { NO_WORDS, draftOf } from './wiki-door'
import type { WikiDraft } from './wiki-door'

/** Something of the site's a page can begin as. */
export interface WikiStart {
  readonly title: string
  /** `npc`, `place`, `item`, `lore`. */
  readonly kind: string
  /** What the campaign may read of it. */
  readonly about?: string
  /** What only its GM may. */
  readonly gmNotes?: string
  /** What the words came from, for the line that says so: "your NPC". */
  readonly from: string
}

/**
 * Begins a page from what the site has, for the GM to look over before it is saved: hidden from
 * players until they say otherwise. Answers the view to open, with the same `drafts` as the element.
 */
export function startWikiPage(
  drafts: string,
  { title, kind, about = '', gmNotes = '', from }: WikiStart
): WikiView {
  // As an address carries it.
  const named = title.trim().slice(0, WIKI_LIMITS.title)
  const said = about.trim()
  const short = said.length <= WIKI_LIMITS.summary && !said.includes('\n')
  const words = {
    ...NO_WORDS,
    title: named,
    kind,
    summary: short ? said : '',
    body: short ? '' : said,
    gmNotes: gmNotes.trim(),
    hidden: true
  }
  const key = draftOf(drafts, undefined, named)
  // One begun before and written in since is still there; one only filled in is filled in again.
  if (!readDraft<WikiDraft>(key)?.touched)
    keepDraft(key, named, { words, base: null, filled: from } satisfies WikiDraft)
  return { new: named }
}
