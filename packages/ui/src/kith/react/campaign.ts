// <Campaign>: <st-campaign> for React. Props are the element's properties; see ../campaign.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../../internal/react'
import type { Wrapper } from '../../internal/react'
import '../campaign'

export interface CampaignProps {
  readonly railLabel?: string | undefined
  readonly halves?: boolean | undefined
}

export const Campaign: Wrapper<CampaignProps> = wrap<CampaignProps>('st-campaign')
