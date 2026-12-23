/**
 * Bulk-overwrites the application's command set, globally (phase 14): the
 * same seven commands in every server Kith's bot is in, and in a DM with it.
 * PUT replaces the whole set, it does not merge. Run it after any change to
 * src/discord/commands.ts; Discord can take a while to show a global change.
 * The register itself is the kit's (`deployCommandsFromEnv`, as every site's).
 *
 *   DISCORD_APPLICATION_ID=… DISCORD_BOT_TOKEN=… bun run commands:register
 *
 * With DISCORD_GUILD_ID set as well, it also clears that server's own
 * guild-scoped set, which Kith registered before its commands went global, so
 * the server doesn't list every command twice (the kit's `--clear-guild`,
 * added here so bin/deploy keeps doing it).
 *
 * Pass --guild to register to DISCORD_GUILD_ID only (to try a change in one
 * server first), and --clear to remove every command instead.
 */
import { deployCommandsFromEnv } from '@kithtown/bot/deploy-commands'
import { commands } from '../src/discord/commands.ts'

const flags = process.argv.slice(2)
const clearGuild =
  Boolean(process.env.DISCORD_GUILD_ID) &&
  !flags.includes('--guild') &&
  !flags.includes('--clear-guild')
const argv = [...process.argv.slice(0, 2), ...flags, ...(clearGuild ? ['--clear-guild'] : [])]

try {
  await deployCommandsFromEnv(commands, process.env, argv)
} catch (error) {
  console.error((error as Error).message)
  process.exit(1)
}
