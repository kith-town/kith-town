// <HearHow>: <st-hear-how> for React. Props are the element's properties; see ../hear-how.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../../internal/react'
import type { Wrapper } from '../../internal/react'
import type { HearingSend } from '../hear-how'
import '../hear-how'

export type { CampaignHearing, HearBy, HearingSend } from '../hear-how'

export interface HearHowProps {
  readonly send?: HearingSend | undefined
  readonly level?: number | undefined
}

export const HearHow: Wrapper<HearHowProps> = wrap<HearHowProps>('st-hear-how')
