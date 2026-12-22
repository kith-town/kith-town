// @kithtown/bot: the Discord plumbing every SRD site's bot repeats, on
// @randsum/discord. Sites import Discord from here, never @randsum/discord.
//
// RANDSUM's names are re-exported one by one, never with `export *`, so the
// kit's API changes only by a change here (and its changeset), not whenever
// @randsum/discord ships a new name. Add one here when a site needs it.
export type {
  Awaitable,
  BotEnv,
  BotWorker,
  Choice,
  Command,
  CommandContext,
  CommandOptions,
  CommandUser,
  DispatchOptions,
  FocusedOption,
  GameCommand,
  GameCommandOptions,
  GameInput,
  GameInputSpec,
  GameInputs,
  GameReplyOptions,
  GameRoll,
  RegisterOptions,
  RerollTarget,
  RollContainerOptions,
  RollView,
  SyncCommand,
  VerifyInput,
  ViewFact,
  ViewItem,
  WorkerContext,
  WorkerOptions
} from '@randsum/discord'
export {
  CUSTOM_ID_LIMIT,
  clampContent,
  commandContext,
  commandMap,
  contextFromInteraction,
  createWorker,
  DEFAULT_FOOTER,
  DISCORD_API,
  DiscordApiError,
  decodeReroll,
  defaultErrorMessage,
  dispatchInteraction,
  ERROR_ACCENT,
  encodeReroll,
  errorResponse,
  fallbackErrorResponse,
  GAME_ACCENTS,
  gameCommand,
  gameContainer,
  isRerollId,
  lanesOr,
  measureContainer,
  optionName,
  optionsFromParams,
  optionsFromPayload,
  readCommandOptions,
  registerCommands,
  renderFacts,
  renderLanes,
  renderTrace,
  rollContainer,
  SIGNATURE_HEADER,
  specRange,
  TEXT_DISPLAY_LIMIT,
  TIMESTAMP_HEADER,
  TIMESTAMP_WINDOW_SECONDS,
  verifyDiscordRequest,
  viewComponents,
  withSpecChoices,
  withSpecRange
} from '@randsum/discord'
export type {
  CommandJson,
  CommandListEntry,
  CommandListModuleOptions,
  CommandListOptions,
  CommandOptionJson
} from './command-list'
export { commandList, renderCommandListModule } from './command-list'
export type { CreditOptions } from './credit'
export { JRVS_WORKS, ROLLS_BY_RANDSUM, botFooter, familyCredit, sourceField } from './credit'
export type {
  DeployAuth,
  DeployCommandsOptions,
  DeployCommandsResult
} from './deploy-commands'
export { DeployCommandsError, deployCommands, deployCommandsFromEnv } from './deploy-commands'
export type { CustomIdOptions, CustomIds, Field, ParsedCustomId } from './custom-id'
export {
  CUSTOM_ID_MAX,
  CustomIdError,
  customIds,
  joinFields,
  readFlag,
  readInt,
  splitFields
} from './custom-id'
export type { DiceLimits, DiceProblem, DiceResult, NotationRollOptions } from './dice'
export { DICE_LIMITS, notationProblem, rollDie, rollNotation } from './dice'
export type { GeneratedExport, GeneratedModuleOptions } from './generated'
export { renderGeneratedModule } from './generated'
export type { PicturedComponent, SampleRepliesModuleOptions, SampleReply } from './samples'
export { renderSampleRepliesModule, sampleReply } from './samples'
export type { StopSignNaming, StopSignWords } from './stop-sign'
export { stopResumedContent, stopSignContent, stopSignWords } from './stop-sign'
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
export {
  ALERT_POST_MAX,
  DISCORD_POST_TIMEOUT_MS,
  EVENT_LINE_MAX,
  EVENTS_POST_MAX_CHARS,
  EVENTS_POST_MAX_LINES,
  RELAY_POST_ALERT_PATH,
  RELAY_POST_EVENTS_PATH,
  RELAY_POST_STOP_PATH,
  RELAY_TIMEOUT_MS,
  alertText,
  createRelay,
  discordFailure,
  eventLines,
  isChannelId,
  postToChannel,
  relayAnswer,
  relayClient,
  relayUrl
} from './relay'
export type { DiscordRest, DiscordRestOptions } from './rest'
export { DiscordRestError, discordRest } from './rest'
