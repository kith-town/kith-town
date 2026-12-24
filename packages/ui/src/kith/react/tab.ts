// <KithTab>: <st-kith-tab> for React. Props are the element's properties; see ../tab.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../../internal/react'
import type { Wrapper } from '../../internal/react'
import type { KithSideReader } from '../side'
import '../tab'

export interface KithTabProps {
  /** The campaign's Kith.town side; the same one while the campaign is the same. */
  readonly reader?: KithSideReader | undefined
  readonly runs?: boolean | undefined
  readonly runner?: string | undefined
  readonly setupLabel?: string | undefined
  readonly awayLabel?: string | undefined
  readonly unseatedLabel?: string | undefined
  readonly playsOnLabel?: string | undefined
  readonly shownLabel?: string | undefined
  readonly hiddenLabel?: string | undefined
  readonly againLabel?: string | undefined
}

export const KithTab: Wrapper<KithTabProps> = wrap<KithTabProps>('st-kith-tab')
