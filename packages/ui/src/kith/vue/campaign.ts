// <Campaign>: <st-campaign> for Vue. Props are the element's properties; listen with `@st-…`.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrapVue } from '../../internal/vue'
import type { VueWrapper } from '../../internal/vue'
import '../campaign'

export type CampaignProps = {
  readonly railLabel?: string | undefined
  readonly halves?: boolean | undefined
}

export const Campaign: VueWrapper<CampaignProps> = wrapVue<CampaignProps>(
  'StCampaign',
  'st-campaign',
  ['railLabel', 'halves']
)
