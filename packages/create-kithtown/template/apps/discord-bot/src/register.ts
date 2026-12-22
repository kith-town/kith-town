/**
 * `bun --filter discord-bot register`: tells Discord the bot's commands. The bot's
 * deploy runs it. It signs in with the application's OAuth client
 * (DISCORD_CLIENT_ID and DISCORD_CLIENT_SECRET), so there is no bot token;
 * `--guild` with DISCORD_GUILD_ID tries a change on one server.
 */
import { deployCommandsFromEnv } from 'kithtown/bot/deploy-commands'
import { COMMANDS } from './commands'

try {
  // The OAuth client's id is the application's id.
  const { DISCORD_APPLICATION_ID, DISCORD_CLIENT_ID } = process.env
  const env = {
    ...process.env,
    DISCORD_APPLICATION_ID: DISCORD_APPLICATION_ID || DISCORD_CLIENT_ID
  }
  await deployCommandsFromEnv(
    COMMANDS.map(({ data }) => data.toJSON()),
    env
  )
} catch (error) {
  console.error((error as Error).message)
  process.exit(1)
}
