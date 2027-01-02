/**
 * A game site's side of Kith, the same on every site. A site says what is its own as a
 * {@link CampaignSite} (its campaigns, rooms and channels); this does the rest:
 *
 *   - {@link kithCampaigns}: everything that is done with a site's campaigns, over
 *     {@link KITH_CAMPAIGNS_SQL}'s tables: started, joined, left, renamed, handed over, deleted,
 *     linked, copied, hidden and let go. What it won't do is a {@link CampaignRefusal};
 *   - {@link answerCampaigns}: the same over HTTP, for the site's pages;
 *   - {@link kithEntrypoint}: the site's `KithSite`, the class Kith's binding calls;
 *   - {@link stopsInD1}: the stop sign, on a site with no live rooms, over {@link KITH_STOPS_SQL};
 *     {@link pressStop} and the rest beside it, for a room that keeps its own;
 *   - {@link notAwaySql}: for the site's own reads, which campaigns are on show.
 *
 * Unbound, away or refusing, Kith shows nothing and the site's campaigns play on.
 */
export type { CampaignStop } from './campaign-stop'
export type {
  KithBrought,
  KithCampaigns,
  ToStart,
  WaitUntil
} from './connect'
export { kithCampaigns } from './connect'
export type { KithSideOf } from './read'
export type { SitePlay, ToldKith } from './played'
export type { CampaignRoutes } from './routes'
export { answerCampaigns } from './routes'
export type {
  KithAnswers,
  KithSite,
  KithSiteAnswer,
  KithSiteProps,
  PlayedCharacter,
  SiteAccount
} from './entrypoint'
export { kithEntrypoint } from './entrypoint'
export type { CampaignRefusalCode, CampaignWords } from './refusal'
export { CampaignRefusal } from './refusal'
export type {
  CampaignSite,
  CampaignToKeep,
  HeldCopy,
  KithCaller,
  SiteCampaign,
  SiteChannels,
  SiteInvites,
  SitePerson,
  StopHeard,
  StopRooms,
  StopStore
} from './site'
export type { KithStart } from './starting'
export { KITH_CAMPAIGNS_SQL, notAwaySql } from './tables'
export { KITH_STOPS_SQL, stopsInD1 } from './stop-store'
export type { KithIntent } from './session'
export { KITH_INTENTS, pressKithStop, resumeKithStop } from './session'
export type {
  StopAlert,
  StopPress,
  StopSeen,
  StopState,
  StopTold,
  StopUp,
  StopViewer,
  StoppedAnswer,
  StoppedInput
} from './stop'
export {
  forgetStopPresser,
  hearKithStop,
  liftStop,
  NO_STOP,
  pressStop,
  stopSeen,
  stopTaken,
  tellStop
} from './stop'
export type { KithPersonInput } from './names'
export type { CharactersInput } from './told'
