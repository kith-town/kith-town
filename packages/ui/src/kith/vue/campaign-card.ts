// <CampaignCard>: <st-campaign-card> for Vue. Props are the element's properties; listen with `@st-…`.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrapVue } from '../../internal/vue'
import type { VueWrapper } from '../../internal/vue'
import type { CampaignCardData, CampaignCardVariant, CampaignCardWaiting } from '../campaign-card'
import '../campaign-card'

export type CampaignCardProps = {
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
}

export const CampaignCard: VueWrapper<CampaignCardProps> = wrapVue<CampaignCardProps>(
  'StCampaignCard',
  'st-campaign-card',
  [
    'campaign',
    'variant',
    'href',
    'target',
    'timeZone',
    'openLabel',
    'runningLabel',
    'formingLabel',
    'nextLabel',
    'seatLabel',
    'seatsLabel',
    'fullLabel',
    'byLabel',
    'mineLabel',
    'gmLabel',
    'playerLabel',
    'playersLabel',
    'closed',
    'sessionLabel',
    'nothingLabel',
    'concludedLabel',
    'setUpLabel',
    'whoLabel',
    'answerLabel',
    'inLabel',
    'maybeLabel',
    'outLabel',
    'channelLabel',
    'channelOpenLabel',
    'channelNameLabel',
    'noChannelLabel',
    'comingLabel',
    'recapLabel',
    'kithLabel',
    'scheduleLabel',
    'expandLabel',
    'collapseLabel',
    'waiting',
    'nowLabel',
    'lockedLabel',
    'holdLabel',
    'holdGmLabel',
    'needsLabel',
    'countedInLabel',
    'calledOffLabel',
    'setUpQuietLabel',
    'remindersLabel',
    'loadingLabel',
    'pendingLabel',
    'awayLabel',
    'unseatedLabel',
    'remindersHref'
  ]
)
