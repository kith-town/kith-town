// <CampaignRow>: <st-campaign-row> for React. Props are the element's properties; see ../campaign-row.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../../internal/react'
import type { Wrapper } from '../../internal/react'
import type { CampaignCardData } from '../campaign-card'
import '../campaign-row'

export interface CampaignRowProps {
  readonly campaign?: CampaignCardData | undefined
  readonly href?: string | undefined
  readonly timeZone?: string | undefined
  readonly runningLabel?: string | undefined
  readonly formingLabel?: string | undefined
  readonly breakLabel?: string | undefined
  readonly endedLabel?: string | undefined
  readonly seatLabel?: string | undefined
  readonly seatsLabel?: string | undefined
  readonly fullLabel?: string | undefined
  readonly gmLabel?: string | undefined
  readonly headingLevel?: number | undefined
  readonly onClick?: ((event: MouseEvent) => void) | undefined
}

export const CampaignRow: Wrapper<CampaignRowProps> = wrap<CampaignRowProps>('st-campaign-row', {
  onClick: 'click'
})
