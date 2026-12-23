/**
 * The whole command surface. Seven commands, all read-or-initiate. All but one are
 * ephemeral; `/campaign` puts a campaign's card in front of the channel, because
 * that is what it is for (Jrvs, Dec 16: the sites' Kith card, summonable as a
 * Discord message). `/stop-sign` and `/x-card` are one safety tool under both its
 * names (Jrvs, Dec 23), so nobody has to know which the table uses. Administration lives in the dashboard — that is what keeps
 * this list short.
 *
 * Registered globally (phase 14, `scripts/register-commands.ts`): every one of
 * them is about the person asking, not the server, so each works in any server
 * the bot is in and in a DM with it. Registering this set with a bulk
 * overwrite is also what made Hermuz's commands (/task, /meal, …) cease to exist.
 */

const CHAT_INPUT = 1
const STRING = 3
/** Installed to a server (Discord's `GUILD_INSTALL`), never to a person's account. */
const GUILD_INSTALL = 0
/** Used in a server, or in a DM with the bot. */
const IN_SERVER = 0
const IN_BOT_DM = 1
const WHERE = { integration_types: [GUILD_INSTALL], contexts: [IN_SERVER, IN_BOT_DM] } as const

const STOP_OPTIONS = [
  {
    name: 'campaign',
    description: 'Which campaign? Defaults to this channel’s, or your only one.',
    type: STRING,
    required: false,
    autocomplete: true
  }
] as const

export const commands = [
  {
    name: 'upcoming',
    description: 'What’s coming up for you.',
    type: CHAT_INPUT,
    ...WHERE
  },
  {
    name: 'reschedule',
    description: 'Suggest another day for an upcoming session.',
    type: CHAT_INPUT,
    ...WHERE,
    options: [
      {
        name: 'event',
        description: 'Which event?',
        type: STRING,
        required: true,
        autocomplete: true
      }
    ]
  },
  {
    name: 'whos-in',
    description: 'Who’s in, who’s out, and who’s gone quiet.',
    type: CHAT_INPUT,
    ...WHERE,
    options: [
      {
        name: 'event',
        description: 'Which event? Defaults to your next one.',
        type: STRING,
        required: false,
        autocomplete: true
      }
    ]
  },
  {
    name: 'campaign',
    description: "Post one of your campaigns' Kith card here.",
    type: CHAT_INPUT,
    ...WHERE,
    options: [
      {
        name: 'campaign',
        description: 'Which campaign? Defaults to this channel’s, or your only one.',
        type: STRING,
        required: false,
        autocomplete: true
      }
    ]
  },
  {
    name: 'console',
    description: 'A sign-in link for Kith.town.',
    type: CHAT_INPUT,
    ...WHERE
  },
  {
    name: 'stop-sign',
    description: 'Pause the game, no reason needed. Only the GM learns it was you.',
    type: CHAT_INPUT,
    ...WHERE,
    options: STOP_OPTIONS
  },
  {
    name: 'x-card',
    description: 'Pause the game, no reason needed. Only the GM learns it was you.',
    type: CHAT_INPUT,
    ...WHERE,
    options: STOP_OPTIONS
  }
] as const
