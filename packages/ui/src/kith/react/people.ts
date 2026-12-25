// <CampaignPeople>: <st-campaign-people> for React. Props are the element's properties; see ../people.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../../internal/react'
import type { Wrapper } from '../../internal/react'
import type { CampaignPersonShown } from '../people'
import '../people'

export type { CampaignPersonShown } from '../people'

export interface CampaignPeopleProps {
  readonly people?: readonly CampaignPersonShown[] | undefined | undefined
  readonly runsLabel?: string | undefined
  readonly playersLabel?: string | undefined
  readonly emptyLabel?: string | undefined
  readonly noCharacterLabel?: string | undefined
}

export const CampaignPeople: Wrapper<CampaignPeopleProps> =
  wrap<CampaignPeopleProps>('st-campaign-people')
