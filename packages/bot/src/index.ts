// @kithtown/bot: the Discord plumbing every SRD site's bot repeats, on
// @randsum/discord. Sites import Discord from here, never @randsum/discord.
//
// RANDSUM's names are re-exported one by one, never with `export *`, so the
// kit's API changes only by a change here (and its changeset), not whenever
// @randsum/discord ships a new name. Add one here when a site needs it.
export type { Choice, Command, RollView, VerifyInput } from '@randsum/discord'
export {
  clampContent,
  createWorker,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  verifyDiscordRequest,
  viewComponents
} from '@randsum/discord'
export type {
  CommandJson,
  CommandListEntry,
  CommandListModuleOptions,
  CommandListOptions,
  CommandOptionJson
} from './command-list'
export { commandList, renderCommandListModule } from './command-list'
export { botFooter, sourceField } from './credit'
export type { DeployCommandsResult } from './deploy-commands'
export { deployCommandsFromEnv } from './deploy-commands'
export type { CustomIdOptions, CustomIds, Field, ParsedCustomId } from './custom-id'
export { CUSTOM_ID_MAX, customIds, readInt } from './custom-id'
export type { DiceLimits, DiceProblem, DiceResult, NotationRollOptions } from './dice'
export { rollNotation } from './dice'
export type { StopSignNaming, StopSignWords } from './stop-sign'
export type { FoundTerm, Term, TermFinderOptions } from './terms'
export { createTermFinder } from './terms'
export type {
  PostAlertRequest,
  PostEventsRequest,
  PostStopRequest,
  PostToChannelOptions,
  RelayBinding,
  RelayClient,
  RelayClientOptions,
  RelayDesign,
  RelayMessage,
  RelayOptions,
  RelayPostResult,
  RelayRoute
} from './relay'
export type { DiscordRest, DiscordRestOptions } from './rest'
