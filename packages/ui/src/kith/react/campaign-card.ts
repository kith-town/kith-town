// <CampaignCard>: <st-campaign-card> for React. Props are the element's properties; see ../campaign-card.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../../internal/react'
import type { Wrapper } from '../../internal/react'
import type {
  CampaignCardAnswerDetail,
  CampaignCardData,
  CampaignCardVariant,
  CampaignCardWaiting
} from '../campaign-card'
import '../campaign-card'

export { memberCampaign } from '../campaign-card'
export type {
  CampaignCardAnswer,
  CampaignCardAnswerDetail,
  CampaignCardChannel,
  CampaignCardData,
  CampaignCardRecap,
  CampaignCardSeat,
  CampaignCardStanding,
  CampaignCardTally,
  CampaignCardVariant,
  CampaignCardWaiting,
  MemberTable
} from '../campaign-card'

export interface CampaignCardProps {
  readonly campaign?: CampaignCardData | undefined
  readonly variant?: CampaignCardVariant | undefined
  readonly href?: string | undefined
  readonly target?: string | undefined
  readonly timeZone?: string | undefined
  readonly openLabel?: string | undefined
  readonly runningLabel?: string | undefined
  readonly formingLabel?: string | undefined
  readonly nextLabel?: string | undefined
  readonly seatLabel?: string | undefined
  readonly seatsLabel?: string | undefined
  readonly fullLabel?: string | undefined
  readonly byLabel?: string | undefined
  readonly mineLabel?: string | undefined
  readonly gmLabel?: string | undefined
  readonly playerLabel?: string | undefined
  readonly playersLabel?: string | undefined
  readonly closed?: boolean | undefined
  readonly sessionLabel?: string | undefined
  readonly nothingLabel?: string | undefined
  readonly concludedLabel?: string | undefined
  readonly setUpLabel?: string | undefined
  readonly whoLabel?: string | undefined
  readonly answerLabel?: string | undefined
  readonly inLabel?: string | undefined
  readonly maybeLabel?: string | undefined
  readonly outLabel?: string | undefined
  readonly channelLabel?: string | undefined
  readonly channelOpenLabel?: string | undefined
  readonly channelNameLabel?: string | undefined
  readonly noChannelLabel?: string | undefined
  readonly comingLabel?: string | undefined
  readonly recapLabel?: string | undefined
  readonly kithLabel?: string | undefined
  readonly scheduleLabel?: string | undefined
  readonly expandLabel?: string | undefined
  readonly collapseLabel?: string | undefined
  readonly waiting?: CampaignCardWaiting | undefined
  readonly nowLabel?: string | undefined
  readonly lockedLabel?: string | undefined
  readonly holdLabel?: string | undefined
  readonly holdGmLabel?: string | undefined
  readonly needsLabel?: string | undefined
  readonly countedInLabel?: string | undefined
  readonly calledOffLabel?: string | undefined
  readonly setUpQuietLabel?: string | undefined
  readonly remindersLabel?: string | undefined
  readonly loadingLabel?: string | undefined
  readonly pendingLabel?: string | undefined
  readonly awayLabel?: string | undefined
  readonly unseatedLabel?: string | undefined
  readonly remindersHref?: string | undefined
  /** Member variant: the reader picked an answer; save it and hand back `campaign` with it. */
  readonly onStAnswer?: ((event: CustomEvent<CampaignCardAnswerDetail>) => void) | undefined
  /** Member variant: opened or closed. */
  readonly onStToggle?: ((event: CustomEvent<{ readonly open: boolean }>) => void) | undefined
  readonly onClick?: ((event: MouseEvent) => void) | undefined
}

export const CampaignCard: Wrapper<CampaignCardProps> = wrap<CampaignCardProps>(
  'st-campaign-card',
  {
    onStAnswer: 'st-answer',
    onStToggle: 'st-toggle',
    onClick: 'click'
  }
)
