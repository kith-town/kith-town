// <Wiki>: <st-wiki> for React. Props are the element's properties; see ../wiki.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../../internal/react'
import type { Wrapper } from '../../internal/react'
import type { WikiDoor, WikiGo, WikiView } from '../wiki'
import '../wiki'

export type { WikiDoor, WikiGo, WikiView } from '../wiki'

export interface WikiProps {
  /** The site's way to Kith.town (`wikiDoor`); the same one while the campaign is the same. */
  readonly door?: WikiDoor | undefined
  /** What is open; none is the whole list. */
  readonly view?: WikiView | undefined
  /** The address of a view on the site. */
  readonly to?: ((view: WikiView) => string) | undefined
  readonly runner?: string | undefined
  /** The site's name for this reader in this campaign, which words not saved yet are kept under. */
  readonly drafts?: string | undefined
  /** A press in the wiki opened a view: put it in the address. */
  readonly onStWikiGo?: ((event: CustomEvent<WikiGo>) => void) | undefined
}

export const Wiki: Wrapper<WikiProps> = wrap<WikiProps>('st-wiki', {
  onStWikiGo: 'st-wiki-go'
})
